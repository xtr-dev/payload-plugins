# Access

An **admin** may read, create, update and delete all notification data. By default an admin is a document of the `users` collection with `role === 'admin'`. The same check is used in all four collections.

A signed-in user of another auth collection is not a recipient and, by default, not an admin. Their requests to the four collections and to the plugin's [read](https://github.com/xtr-dev/payload-notifications/blob/main/docs/inbox.md#marking-read-and-unread) and [subscription](https://github.com/xtr-dev/payload-notifications/blob/main/docs/channels.md#subscription-endpoints) endpoints get 403, also when their id equals the id of a `users` document. The plugin tells the auth collections apart by the `collection` property of the user. Payload sets it on the user of a request and, in the tested version 3.94.2, on the auth documents that `find`, `findByID`, `create` and `login` return. Server code that passes its own `user` object to the Local API can leave the property out for a `users` document. A document of another auth collection passed without it, such as a hand-built `{ id }`, is treated as the `users` document with the same id and gets that user's notifications.

| If your project has | What happens |
|---|---|
| No collection with the slug `users`, but another auth collection | The config fails to build with `Field Recipient has invalid relationship 'users'` |
| `users` without a `role` field, or with a `roles` array | Nobody is an admin until you set [`isAdmin`](#using-a-different-admin-rule). Server code using the Local API still works, because the Local API skips access control by default |
| A `role` field that users can change on their own document | Any user can make themselves an admin of all notifications. Payload lets a signed-in user update user documents by default, so restrict the field as in the [quick start](https://github.com/xtr-dev/payload-notifications/blob/main/docs/getting-started.md#quick-start) |

Default access to `notifications`:

| Operation | Admin | Other users of `users` |
|---|---|---|
| read | all | notifications whose `recipient` is them, and broadcasts |
| create, delete | yes | no |
| update | all fields | `isRead`, `readAt` (when it was read) and the [recipient-editable fields](https://github.com/xtr-dev/payload-notifications/blob/main/docs/customizing-collections.md#recipient-editable-fields), only on notifications whose `recipient` is them. For broadcasts they use the [read endpoints](https://github.com/xtr-dev/payload-notifications/blob/main/docs/inbox.md#marking-read-and-unread) |

Users cannot delete or dismiss notifications. To let them hide a personal one, add an `archived` checkbox as shown under [Recipient-editable fields](https://github.com/xtr-dev/payload-notifications/blob/main/docs/customizing-collections.md#recipient-editable-fields). That does not work for broadcasts, which a non-admin cannot update.

In `notification-reads` and `channel-subscriptions` a user sees and manages only their own rows. `push-subscriptions` is admin-only unless web push is enabled, and then works the same way. [Collections](https://github.com/xtr-dev/payload-notifications/blob/main/docs/reference.md#collections) lists the rules.

The four collections appear in the admin panel, ungrouped, and a non-admin who can open the panel sees the documents these rules allow. Set `admin.group` or `admin.hidden` through [`collectionOverrides`](https://github.com/xtr-dev/payload-notifications/blob/main/docs/customizing-collections.md#customizing-collections) to group or hide them.

## Using a different admin rule

Set `isAdmin`. It replaces the default check in every place the plugin asks whether someone is an admin, and `role === 'admin'` then has no meaning to the plugin.

```typescript
notificationsPlugin({
  channels: [{ id: 'orders', name: 'Order updates' }],
  // Here `users` has a `roles` array field instead of `role`.
  isAdmin: ({ req }) => req.user?.collection === 'users' && Boolean(req.user.roles?.includes('staff')),
})
```

- The function receives `{ req }` and returns a boolean or a promise of one. It is called only when `req.user` is set, and for users of every auth collection, so check `req.user.collection` as above unless admins of another collection should qualify.
- An admin from another auth collection (`isAdmin: ({ req }) => req.user?.collection === 'admins'`) can manage all notification data but has no inbox. The read endpoints and the subscription endpoints answer 403 for them.

To change a single operation instead, replace that `access` function through [`collectionOverrides`](https://github.com/xtr-dev/payload-notifications/blob/main/docs/customizing-collections.md#customizing-collections). Field-level access on `notifications` is applied after your override and still follows `isAdmin`. If you widen `access.update` alone, the extra users can send an update, but their changes to fields such as `title` are dropped and the response is still a success.
