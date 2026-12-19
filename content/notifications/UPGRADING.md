# Upgrading @xtr-dev/payload-notifications

What to do when you update the package, newest version first. This is a 0.x package, so a minor version can contain breaking changes. The full list of changes per release is in [CHANGELOG.md](https://github.com/xtr-dev/payload-notifications/blob/main/CHANGELOG.md).

On Postgres and SQLite, a release marked **Schema** needs a migration: `payload migrate:create`, then `payload migrate`. MongoDB needs none.

## 0.6.0

No schema change.

- **Breaking: Node.js 18 and 20 are no longer supported.** `engines.node` was `^18.20.2 || >=20.9.0` and is now `^22.23.5 || ^24.22.3 || >=26.13.1`: Node.js 22 from 22.23.5, Node.js 24 from 24.22.3, or 26.13.1 and newer. It is the range Payload 3.94.2 declares, the version the plugin's tests run on. This affects you if your project runs on Node.js 18 or 20, or on an older release of 22 or 24 (`node --version` shows it).
  - What you see: on a Node.js outside the range, npm prints `npm warn EBADENGINE Unsupported engine` for the package and installs it anyway, and pnpm installs it without a message. With `engine-strict` set, both refuse to install: npm with `EBADENGINE`, pnpm with `ERR_PNPM_UNSUPPORTED_ENGINE`. No code was changed for this, so nothing new fails at run time.
  - What to do: move the project to a Node.js release in the range. If you cannot yet, stay on 0.5.1, the last version that declares the old range.
  - Why: the plugin is developed and tested against Payload 3.94.2, which needs this range itself, and no CI job runs the plugin on Node.js 18 or 20. The old range promised versions that nothing checked.
  - For an older Payload this is stricter than Payload's own requirement. The plugin still accepts `payload` `^3.37.0`, and Payload up to 3.90 declares `^18.20.2 || >=20.9.0` (3.91: `>=20.18.1`; 3.92 and 3.93: `^22.23.4 || >=24.22.1`). A project on such a Payload and on Node.js 20 satisfies Payload but not this package, and gets the engines message above from the plugin alone.

## 0.5.0

No schema change.

- **Breaking: `createPushSubscriptionsCollection` and `createPushNotificationEndpoints` are no longer exported from `@xtr-dev/payload-notifications/rsc`.** `notificationsPlugin` registers the `push-subscriptions` collection, and the `/api/push-notifications/*` endpoints when `webPush.enabled` is set, as it did before. If you import either function, remove the import and the call. To change the collection, use [`collectionOverrides.pushSubscriptions`](https://github.com/xtr-dev/payload-notifications/blob/main/docs/customizing-collections.md#customizing-collections). `WebPushManager` and the types stay in `/rsc`.

## 0.4.1

No schema change.

- **Deleting a broadcast that has read receipts works on SQLite and Postgres.** Up to 0.4.0 the delete failed there with a NOT NULL error on `notification_reads.notification_id`: by id it threw, and a bulk delete listed the broadcast in `errors` on SQLite and failed as a whole on Postgres. A `beforeDelete` hook of the plugin now deletes the receipts before the notification, in the same transaction. The hook runs after any `beforeDelete` hooks you add through `collectionOverrides.notifications`.

  If you delete the receipts yourself first, as the README of 0.4.0 told you to, you can remove that step. Leaving it in does no harm. MongoDB was not affected.
- **A user or notification is not deleted when its clean-up fails.** If the plugin cannot delete one of the documents that go with it, for example because a `beforeDelete` hook of yours on `notification-reads` throws, the delete now fails with an error that names the collection. Before, the plugin ignored the failure, which on MongoDB left that document behind.

## 0.4.0

No schema change.

- **Users of other auth collections are refused.** Before 0.4.0, the access rules compared only the id and `role` of the signed-in user. A user of a second auth collection could read broadcasts, was treated as the `users` document with the same id, and was an admin with `role: 'admin'`.

  Such a user now gets 403 from the four collections and the plugin's endpoints. If your admins live in another auth collection, set [`isAdmin`](https://github.com/xtr-dev/payload-notifications/blob/main/docs/access.md#using-a-different-admin-rule), for example `isAdmin: ({ req }) => req.user?.collection === 'admins'`.
- **New option `isAdmin`.** If you worked around the fixed `role === 'admin'` check with `collectionOverrides`, you can replace the overrides with it. Without the option nothing changes for `users` documents.
- **`readAt` follows `isRead`** on every write that sets `isRead`, not only through the read endpoints.
- **Web push with channels on Postgres and MongoDB.** The default delivery (automatic pushes and `WebPushManager.sendToRecipient`) of a push with a `channel` failed on Postgres, and on MongoDB skipped browsers that subscribed without choosing channels. From 0.4.0 the plugin delivers both. A recipient with more than 10 active push subscriptions gets the push on all of them, where earlier versions stopped at 10.
- **Push logging.** The automatic push no longer writes to the console. It logs through `payload.logger`: progress at `debug`, failed sends at `warn`, and never the title or body.
- **Clean-up with Payload's default `users` collection.** The plugin wraps `onInit` to attach the user-delete clean-up there. Your own `onInit` runs first.

## 0.3.0

- **Breaking: fields added through `collectionOverrides.notifications` are admin-only for updates.** In 0.2.x a recipient could update any such field on their own notification unless it had its own `access.update`. From 0.3.0 recipients can update only `isRead`, `readAt` and the paths in `recipientEditableFields`, and other changes they send are dropped. To keep a field editable by recipients, list it: `recipientEditableFields: ['archived']`. A field with its own `access.update` that non-admins should pass must be listed too. No schema change.
- **Schema:** there is a new `channel-subscriptions` collection. On Postgres and SQLite, create and run a migration, then run `payload generate:types`. No data needs backfilling, because a user without rows is subscribed to every channel.
- **Push:** a recipient who opts out of a channel gets no default pushes for it. Nobody is opted out until an opt-out is stored.

## 0.2.0

- **Schema:** `notifications` gains an `audience` column and there is a new `notification-reads` collection. On Postgres and SQLite, create and run a migration (`payload migrate:create`, then `payload migrate`). Run `payload generate:types`.
- **Stricter access:** non-admin users can no longer create notifications, read other users' notifications, or update broadcasts. Mark notifications read with `POST /api/notifications/:id/read`. To keep the 0.1 behaviour, override `access` through `collectionOverrides.notifications`.
- **Notifications targeted through `findSubscriptions`** without a recipient are created as broadcasts, which every signed-in user can read. Pass `audience: 'user'` to make them admin-only.
- **Push:** default pushes link to `webPush.notificationUrl` (default `/`) and set no icon, badge or actions. See [WEBPUSH.md](https://github.com/xtr-dev/payload-notifications/blob/main/WEBPUSH.md#icon-and-badge).
- **Backfill `audience` on existing rows.** Rows created before 0.2.0 have no `audience`. A row with a recipient stays visible to that recipient. A row without a recipient is visible only to admins until you mark it as a broadcast.

  Do not mark every row without a recipient as a broadcast. A broadcast is readable by every signed-in user, and rows without a recipient are not all broadcasts:

  - On Postgres and SQLite, deleting a user set `recipient` to null on that user's personal notifications.
  - Notifications delivered through a custom `findSubscriptions` or a custom recipient field were created without a `recipient`.

  Keep those rows private by default and promote only the ones you have checked:

  ```sql
  -- 1. Personal notifications.
  UPDATE notifications SET audience = 'user' WHERE recipient_id IS NOT NULL AND audience IS NULL;

  -- 2. List the rows without a recipient and decide which ones were meant for everyone.
  SELECT id, title, created_at FROM notifications
  WHERE recipient_id IS NULL AND audience IS NULL ORDER BY created_at;

  -- 3. Keep all of them admin-only.
  UPDATE notifications SET audience = 'user' WHERE recipient_id IS NULL AND audience IS NULL;

  -- 4. Make the ones you confirmed in step 2 broadcasts.
  UPDATE notifications SET audience = 'broadcast' WHERE id IN (/* ids from step 2 */);
  ```

  On MongoDB:

  ```js
  db.notifications.updateMany({ recipient: { $ne: null }, audience: null }, { $set: { audience: 'user' } })
  db.notifications.find({ recipient: null, audience: null }, { title: 1, createdAt: 1 })
  db.notifications.updateMany({ recipient: null, audience: null }, { $set: { audience: 'user' } })
  db.notifications.updateMany({ _id: { $in: [/* ids you confirmed */] } }, { $set: { audience: 'broadcast' } })
  ```

  **If you ran the old backfill.** The README of versions 0.2.0 to 0.3.0 gave this statement:

  ```sql
  UPDATE notifications SET audience = 'broadcast' WHERE recipient_id IS NULL AND audience IS NULL;
  ```

  It turned every row without a recipient into a broadcast, including the personal notifications of deleted users. Review the broadcasts created before your upgrade to 0.2.0 and set `audience = 'user'` on the ones that were not meant for everyone.

## 0.1.0 (from 0.0.x)

- `push-subscriptions` is always registered. On Postgres and SQLite, if you never enabled web push, migrate to create its tables. It is admin-only while web push is disabled.
- Non-admin users may only update `isRead` and `readAt` of their own notifications.
