# Reference

## Plugin options

`notificationsPlugin()` without an argument configures one channel with the id `default`. An options object must contain `channels`: `notificationsPlugin({})` throws a `TypeError` when the config is built.

| Option | Type | Default | Description |
|---|---|---|---|
| `channels` | `{ id: string; name: string; description?: string }[]` | required in an options object | The channels. `id` is the stored value and `name` the label in the admin panel. An empty array throws `No channels defined for notifications plugin` |
| `isAdmin` | `({ req }) => boolean \| Promise<boolean>` | a `users` document with `role === 'admin'` | Who may manage all notification data. See [Using a different admin rule](https://github.com/xtr-dev/payload-notifications/blob/main/docs/access.md#using-a-different-admin-rule) |
| `webPush` | `WebPushConfig` | none | See [Web push](https://github.com/xtr-dev/payload-notifications/blob/main/WEBPUSH.md). Options are in [WEBPUSH.md](https://github.com/xtr-dev/payload-notifications/blob/main/WEBPUSH.md#2-plugin-configuration) |
| `collectionOverrides` | `{ notifications?, notificationReads?, channelSubscriptions?, pushSubscriptions? }`, each `(config: CollectionConfig) => CollectionConfig` | none | See [Customizing collections](https://github.com/xtr-dev/payload-notifications/blob/main/docs/customizing-collections.md#customizing-collections) |
| `recipientEditableFields` | `string[]` | `[]` | See [Recipient-editable fields](https://github.com/xtr-dev/payload-notifications/blob/main/docs/customizing-collections.md#recipient-editable-fields) |

## Collections

All four have timestamps. The generated types are `Notification`, `NotificationRead`, `ChannelSubscription` and `PushSubscription`.

| Collection | Fields | Access for a non-admin user |
|---|---|---|
| `notifications` | `title` (text, required), `message` (richText, required), `recipient` (relationship to `users`), `audience` (`user` or `broadcast`), `channel` (select of the channel ids), `isRead` (checkbox, default `false`), `readAt` (date) | See [Access](https://github.com/xtr-dev/payload-notifications/blob/main/docs/access.md#access) |
| `notification-reads` | `notification`, `user`, `readAt`. Unique per notification and user | Read and delete their own receipts, and create one for themselves for a broadcast they can see. The [read endpoints](https://github.com/xtr-dev/payload-notifications/blob/main/docs/inbox.md#marking-read-and-unread) do this for you |
| `channel-subscriptions` | `user`, `channel`, `subscribed`. Unique per user and channel. A row exists only once the user has made a choice | Read, create, update and delete their own rows. A row they write always gets them as its `user` |
| `push-subscriptions` | See [WEBPUSH.md](https://github.com/xtr-dev/payload-notifications/blob/main/WEBPUSH.md) | None without `webPush.enabled`. With it, create subscriptions and read, update and delete their own |

`push-subscriptions` is registered even without `webPush`, so the database schema and generated types do not depend on VAPID keys.

## Deleting users and notifications

Deleting a user through Payload also deletes their personal notifications, read receipts, channel subscriptions and push subscriptions. Deleting a notification through Payload also deletes its read receipts. Both happen in the delete's transaction where the database has transactions, so a delete by id that fails there deletes nothing. MongoDB has transactions only as a replica set, and SQLite only when the adapter is given `transactionOptions`.

A user row deleted directly in the database leaves that data behind. Postgres and SQLite then set `recipient` to null, and such a notification stays `audience: 'user'` and visible to admins only.

If you rely on the `users` collection Payload adds when you define no auth collection, the plugin attaches this clean-up of a deleted user's data when Payload starts and not in the config. Production is unaffected.

A dev server that hot-reloads a changed config loses the clean-up when Payload is bundled in development (`withPayload(nextConfig, { devBundleServerPackages: true })`). With the default setting it survived reloads on Payload 3.94.2 and Next.js 16. Once it is lost, and until you restart the dev server, deleting a user leaves their notification data in place.

On SQLite the delete then fails for a user who has read receipts or channel subscriptions, and a user with only personal notifications is deleted while those notifications stay, without a recipient and visible to admins only.

### Deleting old notifications

Notifications are kept until you delete them. This removes everything older than 90 days, for example from a scheduled job:

```typescript
const cutoff = new Date(Date.now() - 90 * 24 * 60 * 60 * 1000).toISOString()
const { errors } = await payload.delete({ collection: 'notifications', where: { createdAt: { less_than: cutoff } } })
// A bulk delete does not throw for a document it could not delete. It lists it in `errors`.
if (errors.length > 0) payload.logger.error({ errors, msg: 'Some notifications were not deleted' })
```

## Exports

`@xtr-dev/payload-notifications` exports `notificationsPlugin` (also the default export), the [server helpers](https://github.com/xtr-dev/payload-notifications/blob/main/docs/channels.md#server-helpers) with `UnknownChannelError`, and `CHANNEL_SUBSCRIPTIONS_SLUG`, the string `'channel-subscriptions'`.

The main entry also exports these types: `NotificationsPluginOptions`, `NotificationChannel` (one entry of `channels`), `NotificationAudience` (`'user' | 'broadcast'`), `ChannelSubscriptionState` (a channel with `subscribed`, as the helpers return it), `ChannelSubscriptionUser` (a user document or id, as the helpers accept it), `WebPushConfig` and `PushNotificationContent` (what `webPush.transformNotification` returns).

The `/client`, `/rsc` and `/sw.js` entry points are for web push and are listed in [WEBPUSH.md](https://github.com/xtr-dev/payload-notifications/blob/main/WEBPUSH.md#exports).

## Limits and caveats

- There is no tenant scoping. A broadcast is visible to every user of `users`.
- There is no retention period. Notifications stay until you delete them, as in [Deleting old notifications](#deleting-old-notifications).
- A direct database delete of a user skips the clean-up. See [Deleting users and notifications](#deleting-users-and-notifications).
- `title` and `message` are not localized fields, and channel names are plain strings.
- Channels are stored values. On Postgres each channel select is an enum, so adding or removing a channel needs a migration. Removing a channel does not delete the notifications and subscriptions that use it.
- Filtering on `isRead` in a query uses the stored flag, see [Unread notifications](https://github.com/xtr-dev/payload-notifications/blob/main/docs/inbox.md#unread-notifications-and-the-unread-count).
