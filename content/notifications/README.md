# @xtr-dev/payload-notifications

[![npm version](https://badge.fury.io/js/@xtr-dev%2Fpayload-notifications.svg)](https://www.npmjs.com/package/@xtr-dev/payload-notifications)

The data model and API for an in-app notification inbox in a [Payload](https://payloadcms.com) 3 project. Your server code creates notifications for one user or for everyone, and each signed-in user reads their own through Payload's REST, GraphQL or Local API.

The plugin adds:

- a `notifications` collection with access rules that show each user their own notifications and the broadcasts;
- read state per user, including for broadcasts, with endpoints to mark a notification read or unread;
- channels (categories such as "orders" or "marketing") that each user can opt out of;
- optional web push delivery to browsers, described in [WEBPUSH.md](./WEBPUSH.md).

It does not include an inbox UI, an unread-count endpoint, realtime delivery or email. You render the inbox yourself and poll for new notifications. [Showing an inbox](#showing-an-inbox) has the queries.

```typescript
// payload.config.ts
plugins: [notificationsPlugin({ channels: [{ id: 'orders', name: 'Order updates' }] })]

// Anywhere on the server
await payload.create({
  collection: 'notifications',
  data: { title: 'Order shipped', message, recipient: user.id, channel: 'orders' },
})

// The inbox of one user
const { docs } = await payload.find({ collection: 'notifications', overrideAccess: false, user })
```

This is a 0.x package: a minor version can contain breaking changes. Read the [upgrade notes](#upgrade-notes) before updating.

## Contents

- [Requirements](#requirements)
- [Quick start](#quick-start)
- [Access](#access)
- [Sending notifications](#sending-notifications)
- [Showing an inbox](#showing-an-inbox)
- [Channel subscriptions](#channel-subscriptions)
- [Web push](#web-push)
- [Customizing collections](#customizing-collections)
- [Reference](#reference)
- [Limits and caveats](#limits-and-caveats)
- [Upgrade notes](#upgrade-notes)
- [Development](#development)

## Requirements

| | |
|---|---|
| Payload | `^3.37.0` (peer dependency). The test suite runs on 3.94.2 |
| React | `^18.2.0 \|\| ^19.0.0` (peer dependency). Only the `usePushNotifications` hook in `/client` uses it |
| Node.js | `^18.20.2 \|\| >=20.9.0`. The package is ESM only |
| Database | MongoDB, Postgres and SQLite adapters. CI runs on SQLite. The quick start and the unread query in this README were also run on Postgres 16 and MongoDB 7 |
| Your config | An auth collection with the slug `users`, and a `role` field on it if anyone should be an admin. See [Access](#access) |

The plugin adds no admin panel components, so `payload generate:importmap` is not needed. It needs no environment variables unless you enable web push.

## Quick start

1. Install the package.

   ```bash
   pnpm add @xtr-dev/payload-notifications
   ```

2. Add the plugin to your Payload config, and give `users` a `role` field. The plugin does not add this field. It treats a user whose `role` is exactly `'admin'` as an admin of all notification data, so only admins may be allowed to set it.

   ```typescript
   import type { FieldAccess } from 'payload'

   import { notificationsPlugin } from '@xtr-dev/payload-notifications'
   import { buildConfig } from 'payload'

   const isAdmin: FieldAccess = ({ req }) => req.user?.role === 'admin'

   export default buildConfig({
     collections: [
       {
         slug: 'users',
         auth: true,
         fields: [
           {
             name: 'role',
             type: 'select',
             access: { create: isAdmin, update: isAdmin },
             defaultValue: 'member',
             options: ['admin', 'member'],
             required: true,
           },
         ],
       },
     ],
     plugins: [
       notificationsPlugin({
         channels: [
           { id: 'orders', name: 'Order updates' },
           { id: 'marketing', name: 'Marketing' },
         ],
       }),
     ],
     // db, editor, secret, ...
   })
   ```

   On a new project, register the first user as an admin with `POST /api/users/first-register` and a body of `{ "email": "...", "password": "...", "role": "admin" }`.

3. Update the database and the generated types. The plugin adds four collections. On Postgres and SQLite, create and run a migration. MongoDB needs no migration. In development the Postgres and SQLite adapters apply schema changes on start unless you set `push: false`.

   ```bash
   pnpm payload migrate:create add_notifications
   pnpm payload migrate
   pnpm payload generate:types
   ```

4. Create a notification and read it as its recipient. Save this as `scripts/notify.ts`, and change the config import if your project has no `@payload-config` alias.

   ```typescript
   import config from '@payload-config'
   import { getPayload } from 'payload'

   const payload = await getPayload({ config })
   // Any existing user will do as the recipient.
   const { docs: [user] } = await payload.find({ collection: 'users', limit: 1 })

   await payload.create({
     collection: 'notifications',
     data: {
       title: 'Order shipped',
       message: {
         root: {
           type: 'root',
           children: [
             {
               type: 'paragraph',
               version: 1,
               children: [{ type: 'text', text: 'Your order is on its way.', version: 1 }],
             },
           ],
           direction: null,
           format: '',
           indent: 0,
           version: 1,
         },
       },
       recipient: user.id,
       channel: 'orders',
     },
   })

   // overrideAccess: false applies the access rules of `user`, as a REST request by that user would.
   const inbox = await payload.find({
     collection: 'notifications',
     overrideAccess: false,
     user,
     sort: '-createdAt',
   })
   console.log(inbox.docs.map(({ title, audience, isRead }) => ({ title, audience, isRead })))
   process.exit(0)
   ```

   ```bash
   pnpm payload run scripts/notify.ts
   ```

   ```
   [ { title: 'Order shipped', audience: 'user', isRead: false } ]
   ```

5. The same inbox over REST: sign in as the recipient and request `GET /api/notifications`. Any other user gets an empty list, and a request without a session gets 403.

## Access

A user document with `role === 'admin'` is an **admin**. The check is that exact comparison, in all four collections. The plugin does not add the `role` field and has no option to change the check.

| If your project has | What happens |
|---|---|
| No collection with the slug `users` | The config fails to build with `Field Recipient has invalid relationship 'users'`. The plugin's relationships to `users` are fixed |
| `users` without a `role` field, or with a `roles` array | Nobody is an admin. Server code using the Local API still works, because the Local API skips access control by default. Nobody can create or delete notifications through REST, GraphQL or the admin panel |
| A `role` field that users can change on their own document | Any user can make themselves an admin of all notifications. Payload lets a signed-in user update user documents by default, so restrict the field as in the [quick start](#quick-start) |

Default access to `notifications`:

| Operation | Admin | Other signed-in users |
|---|---|---|
| read | all | notifications whose `recipient` is them, and broadcasts |
| create, delete | yes | no |
| update | all fields | `isRead`, `readAt` and the [recipient-editable fields](#recipient-editable-fields) of notifications whose `recipient` is them |

Requests without a signed-in user are refused. Users cannot delete or dismiss their own notifications. To let them hide one, add an `archived` checkbox and list it in [`recipientEditableFields`](#recipient-editable-fields).

A notification with `audience: 'user'` and no recipient is visible only to admins. An empty recipient is never treated as a broadcast. Such rows arise when a user row is deleted directly in a Postgres or SQLite database, which sets `recipient` to null, and when you create a notification that way on purpose.

The other three collections let a signed-in user see and manage only the rows that belong to them. [Collections](#collections) lists the rules.

In the admin panel the four collections appear ungrouped and none is hidden. A non-admin who can open the panel sees the documents the tables above allow.

### Using a different admin rule

Replace `access` on each collection through [`collectionOverrides`](#customizing-collections):

```typescript
import type { Access } from 'payload'

const isStaff: Access = ({ req }) => Boolean(req.user?.roles?.includes('staff'))

notificationsPlugin({
  channels: [{ id: 'orders', name: 'Order updates' }],
  collectionOverrides: {
    notifications: (config) => ({
      ...config,
      access: { ...config.access, create: isStaff, delete: isStaff },
    }),
  },
})
```

Two rules stay tied to `role === 'admin'` whatever you override:

- On `notifications`, field-level update access is applied after your override. A user who is not `role === 'admin'` can update only `isRead`, `readAt` and the `recipientEditableFields`; changes to other fields are dropped without an error.
- On `notification-reads`, `channel-subscriptions` and `push-subscriptions`, a hook sets the `user` of a row written by a non-admin to that user.

## Sending notifications

Create notifications from server code with the Local API, which skips access control by default. Admins can also create them through REST, GraphQL or the admin panel.

Who can see a notification depends on its **audience**:

| `data` on create | Stored `audience` | Visible to |
|---|---|---|
| `recipient` set | `user` | the recipient and admins |
| no `recipient` | `broadcast` | every signed-in user, including users created later |
| no `recipient`, `audience: 'user'` | `user` | admins only |
| `recipient` set, `audience: 'broadcast'` | rejected | Throws a `ValidationError` (HTTP 400): "A broadcast cannot have a recipient." |

The audience is set from the recipient only on create, and only when you leave it out. It does not change when the recipient is removed.

A broadcast:

```typescript
await payload.create({
  collection: 'notifications',
  data: { title: 'Maintenance tonight', message, channel: 'orders' },
})
```

`message` is a rich text field that uses the `editor` of your Payload config. With Lexical it takes an editor state like the one in the [quick start](#quick-start). The generated `Notification` type requires `version` on every node and `direction`, `format`, `indent` and `version` on the root.

`channel` is optional and must be one of the configured channel ids. A notification without a channel is not assigned one.

## Showing an inbox

### Listing

```typescript
const { docs } = await payload.find({
  collection: 'notifications',
  overrideAccess: false,
  user,
  sort: '-createdAt',
})
```

From the browser, `GET /api/notifications?sort=-createdAt&depth=0` with the user's session returns the same list.

On a broadcast, `isRead` and `readAt` in the result are the requesting user's own read state, not the values stored on the shared row. This applies to REST, GraphQL and any Local API call that passes `user`. A Local API call without `user` returns the stored values. It costs one extra query per `find` or `findByID` that returns at least one broadcast.

There is no realtime channel. Poll the list or the unread count.

### Marking read and unread

| Request | Effect |
|---|---|
| `POST /api/notifications/:id/read` | Marks the notification read for the signed-in user |
| `DELETE /api/notifications/:id/read` | Marks it unread |

Both respond with `{ id, isRead, readAt }` and work for personal notifications and broadcasts. Repeating a request is harmless.

| Status | When |
|---|---|
| 401 | Not signed in |
| 404 | The id does not exist, or the user cannot see that notification |
| 403 | A personal notification of another user. This includes admins: only the recipient changes the read state |

For a personal notification the endpoints set `isRead` and `readAt` on the notification. For a broadcast they create or delete the user's **read receipt**, a row in `notification-reads` that says one user has read one broadcast, so other users are unaffected. There is no endpoint that marks everything read.

A recipient can also `PATCH` `isRead` on their own personal notification, but that does not set `readAt`, and a `PATCH` on a broadcast by a non-admin is refused with 403. Use the endpoints.

### Unread notifications and the unread count

`where: { isRead: { equals: false } }` is not enough: the filter runs in the database against the stored flag, which says nothing about one user's state on a broadcast. Unread for a user means their unread personal notifications plus the broadcasts they have no read receipt for:

```typescript
import type { Payload, Where } from 'payload'

async function unreadWhere(payload: Payload, user: { id: number | string }): Promise<Where> {
  const { docs: receipts } = await payload.find({
    collection: 'notification-reads',
    depth: 0,
    pagination: false,
    where: { user: { equals: user.id } },
  })
  const readBroadcasts = receipts.map((receipt) => receipt.notification)

  return {
    or: [
      { and: [{ recipient: { equals: user.id } }, { isRead: { equals: false } }] },
      {
        and: [
          { audience: { equals: 'broadcast' } },
          ...(readBroadcasts.length > 0 ? [{ id: { not_in: readBroadcasts } }] : []),
        ],
      },
    ],
  }
}

const where = await unreadWhere(payload, user)

const { totalDocs: unreadCount } = await payload.count({
  collection: 'notifications',
  overrideAccess: false,
  user,
  where,
})

const { docs: unread } = await payload.find({
  collection: 'notifications',
  overrideAccess: false,
  user,
  where,
  sort: '-createdAt',
})
```

The query lists the ids of every broadcast the user has read, so it grows with that number. Deleting old broadcasts deletes their read receipts.

To give the browser a badge count, put the function behind an endpoint in your Payload config:

```typescript
endpoints: [
  {
    path: '/unread-notifications',
    method: 'get',
    handler: async (req) => {
      if (!req.user) return Response.json({ error: 'Authentication required' }, { status: 401 })
      const { totalDocs } = await req.payload.count({
        collection: 'notifications',
        overrideAccess: false,
        req,
        where: await unreadWhere(req.payload, req.user),
      })
      return Response.json({ unread: totalDocs })
    },
  },
],
```

`GET /api/unread-notifications` then responds with `{ "unread": 3 }`.

To leave out channels the user opted out of, combine the clause with [`subscribedChannelsWhere`](#server-helpers): `{ and: [where, await subscribedChannelsWhere({ payload, user })] }`.

## Channel subscriptions

A **channel** is a category of notification, defined in the `channels` option. Each user can opt out of a channel and back in. A user with no stored choice for a channel is subscribed to it. A notification without a channel is never filtered out by an opt-out.

An opt-out has two effects:

- With web push, the default delivery sends nothing to a recipient who opted out of the notification's channel. This is separate from the `channels` of a push subscription, which select channels per browser. See [WEBPUSH.md](./WEBPUSH.md#automatic-pushes).
- `subscribedChannelsWhere` returns a `where` clause that leaves out the user's opted-out channels, for personal notifications and broadcasts.

An opt-out is a preference, not access control. The notification is still stored, the user can still read it by querying without the clause, and it shows up again when they subscribe.

If you deliver through other means, such as email or a custom `webPush.findSubscriptions`, call `isSubscribedToChannel` yourself before sending.

### Subscription endpoints

All three need a signed-in user (401 otherwise) and act only on that user.

| Request | Response |
|---|---|
| `GET /api/channel-subscriptions/me` | `{ channels: [{ id, name, description?, subscribed }] }` with every configured channel |
| `POST /api/channel-subscriptions/me/:channel` | Subscribes. `{ channel, subscribed: true }` |
| `DELETE /api/channel-subscriptions/me/:channel` | Opts out. `{ channel, subscribed: false }` |

A channel id that is not configured gets 404. Admins manage other users' rows through the collection's standard API or the admin panel.

### Server helpers

All are exported from `@xtr-dev/payload-notifications`. They do not check access, so call them from server code only.

```typescript
await unsubscribeFromChannel({ payload, user, channel: 'marketing' })
await isSubscribedToChannel({ payload, user, channel: 'marketing' }) // false

const { docs } = await payload.find({
  collection: 'notifications',
  overrideAccess: false,
  user,
  where: await subscribedChannelsWhere({ payload, user }),
  sort: '-createdAt',
})
```

Every helper takes `{ payload, user, req? }`. `user` is a user document or an id. Pass `req` inside a hook or endpoint so the queries join the request's transaction.

| Function | Extra arguments | Returns | Throws |
|---|---|---|---|
| `subscribeToChannel` | `channel` | `Promise<{ id, name, description?, subscribed: true }>` | `UnknownChannelError` if `channel` is not configured |
| `unsubscribeFromChannel` | `channel` | The same with `subscribed: false` | `UnknownChannelError` |
| `setChannelSubscription` | `channel`, `subscribed` | The same with the given `subscribed` | `UnknownChannelError` |
| `isSubscribedToChannel` | `channel` | `Promise<boolean>`. `true` unless the user opted out, also for a channel that is not configured | |
| `listChannelSubscriptions` | | `Promise<{ id, name, description?, subscribed }[]>`, in the order of the `channels` option | |
| `getUnsubscribedChannels` | | `Promise<string[]>`, the ids the user opted out of | |
| `subscribedChannelsWhere` | | `Promise<Where>` for `notifications`. `{}` when the user has no opt-outs | |

## Web push

Web push shows a system notification in the user's browser, also when your site is not open. It is off unless you set `webPush`:

```typescript
notificationsPlugin({
  channels: [{ id: 'orders', name: 'Order updates' }],
  webPush: {
    enabled: true,
    autoPush: true,
    vapidPublicKey: process.env.VAPID_PUBLIC_KEY!,
    vapidPrivateKey: process.env.VAPID_PRIVATE_KEY!,
    vapidSubject: 'mailto:you@example.com',
  },
})
```

VAPID keys are the key pair that identifies your server to the browser's push service. `enabled` registers the subscribe endpoints and allows sending. `autoPush` pushes each newly created notification to the browsers of its `recipient`. A broadcast is not pushed unless you supply `findSubscriptions`. You also serve the bundled service worker and ask the user for permission in the browser. [WEBPUSH.md](./WEBPUSH.md) covers each step and every option.

## Customizing collections

`collectionOverrides` takes one function per collection (`notifications`, `notificationReads`, `channelSubscriptions`, `pushSubscriptions`). Each receives the generated `CollectionConfig` and returns the one to register. Spread the config and its hooks so the plugin's own hooks stay in place. Keep the slugs: hooks, endpoints and helpers refer to the four collections by name.

Example: send an email when a personal notification is created, unless the recipient opted out of its channel.

```typescript
import { isSubscribedToChannel, notificationsPlugin } from '@xtr-dev/payload-notifications'

notificationsPlugin({
  channels: [{ id: 'orders', name: 'Order updates' }],
  collectionOverrides: {
    notifications: (config) => ({
      ...config,
      hooks: {
        ...config.hooks,
        afterChange: [
          ...(config.hooks?.afterChange ?? []),
          async ({ doc, operation, req }) => {
            if (operation !== 'create' || !doc.recipient) return
            const id = typeof doc.recipient === 'object' ? doc.recipient.id : doc.recipient
            const { channel } = doc
            if (channel && !(await isSubscribedToChannel({ channel, payload: req.payload, req, user: id }))) return
            const user = await req.payload.findByID({ collection: 'users', id, req })
            // An error thrown from this hook makes the create fail, so a failed email is logged instead.
            await sendEmail({ to: user.email, subject: doc.title }).catch((err) => req.payload.logger.error(err))
          },
        ],
      },
    }),
  },
})
```

The hook skips broadcasts, which have no recipient.

### Recipient-editable fields

A recipient can update only `isRead` and `readAt` on their own notification. Every other field is admin-only for updates, including fields you add through `collectionOverrides.notifications`. List the fields recipients may change in `recipientEditableFields`:

```typescript
notificationsPlugin({
  channels: [{ id: 'orders', name: 'Order updates' }],
  collectionOverrides: {
    notifications: (config) => ({
      ...config,
      fields: [
        ...config.fields,
        { name: 'archived', type: 'checkbox' },
        { name: 'priority', type: 'text' }, // not listed below: admin-only
        {
          name: 'preferences',
          type: 'group',
          fields: [
            { name: 'pinned', type: 'checkbox' },
            { name: 'internalNote', type: 'text' }, // admin-only
          ],
        },
      ],
    }),
  },
  recipientEditableFields: ['archived', 'preferences.pinned'],
})
```

- Use dots for nested fields (groups, named tabs, arrays, blocks). A path covers everything below it, so `'preferences'` opens the whole group. Listing a field inside an array or blocks field also lets recipients add and remove its rows.
- The rule is field-level `access.update`, so it applies to REST, GraphQL and the Local API with `overrideAccess: false`. As with any Payload field access, a change to a field the user may not update is dropped without an error, and the rest of the update goes through.
- A field that is not listed is admin-only. If it has an `access.update` of its own, an admin must pass that rule too.
- A listed field keeps the definition you gave it. Without an `access.update` of its own, the recipient can update it. With one, only that rule applies.
- `recipient` and `audience` cannot be listed, and a path that matches no field throws when the config is built.
- Recipients still reach only their own personal notifications. This option does not widen which documents they can update.

## Reference

### Plugin options

`notificationsPlugin(options?)`. Called without an argument it configures one channel with the id `default`.

| Option | Type | Default | Description |
|---|---|---|---|
| `channels` | `{ id: string; name: string; description?: string }[]` | required when you pass options | The channels. `id` is the stored value and `name` the label in the admin panel. An empty array throws `No channels defined for notifications plugin` |
| `webPush` | `WebPushConfig` | none | Enables [web push](#web-push). Options are in [WEBPUSH.md](./WEBPUSH.md#2-plugin-configuration) |
| `collectionOverrides` | `{ notifications?, notificationReads?, channelSubscriptions?, pushSubscriptions? }`, each `(config: CollectionConfig) => CollectionConfig` | none | See [Customizing collections](#customizing-collections) |
| `recipientEditableFields` | `string[]` | `[]` | See [Recipient-editable fields](#recipient-editable-fields) |

### Collections

All four have timestamps. The generated types are `Notification`, `NotificationRead`, `ChannelSubscription` and `PushSubscription`.

**`notifications`**

| Field | Type | Notes |
|---|---|---|
| `title` | text, required | |
| `message` | richText, required | |
| `recipient` | relationship to `users` | |
| `audience` | select: `user`, `broadcast` | See [Sending notifications](#sending-notifications) |
| `channel` | select of the channel ids | |
| `isRead` | checkbox, default `false` | Per user on broadcasts, see [Listing](#listing) |
| `readAt` | date | |

**`notification-reads`** holds the read receipts: `notification`, `user`, `readAt`, unique per notification and user. A user can read and delete their own receipts, and create one for themselves for a broadcast they can see. Only admins can update one. The [read endpoints](#marking-read-and-unread) manage these rows for you.

**`channel-subscriptions`** holds one row per user and channel the user has made a choice for: `user`, `channel`, `subscribed`, unique per user and channel. A user can read, create, update and delete their own rows. A row written by a non-admin always gets that user as its `user`.

**`push-subscriptions`** holds the browsers that receive web push. It is registered even without `webPush`, so the database schema and generated types do not depend on VAPID keys. Without `webPush.enabled` it stays empty and only admins can access it. With it, a user can create subscriptions and read, update and delete their own.

Deleting a user through Payload also deletes their personal notifications, read receipts, channel subscriptions and push subscriptions, in the same transaction. Deleting a notification deletes its read receipts.

### Exports

| Path | Exports |
|---|---|
| `@xtr-dev/payload-notifications` | `notificationsPlugin` (also the default export), the [server helpers](#server-helpers), `UnknownChannelError`, `CHANNEL_SUBSCRIPTIONS_SLUG`, and the types `NotificationsPluginOptions`, `NotificationChannel`, `NotificationAudience`, `ChannelSubscriptionState`, `ChannelSubscriptionUser`, `PushNotificationContent`, `WebPushConfig` |
| `@xtr-dev/payload-notifications/client` | Browser code for web push: `ClientPushManager`, `usePushNotifications`, `serviceWorkerCode`, type `PushSubscriptionData` |
| `@xtr-dev/payload-notifications/rsc` | Server code for web push: `WebPushManager` for sending pushes yourself. `createPushSubscriptionsCollection` and `createPushNotificationEndpoints` are what the plugin itself registers, so you do not call them when you use `notificationsPlugin`. Types `WebPushConfig`, `PushSubscription`, `NotificationsPluginOptions` |
| `@xtr-dev/payload-notifications/sw.js` | The service worker file, ready to serve |

## Limits and caveats

- **One auth collection.** Recipients are always documents in `users`. The access rules compare `req.user.id` and `req.user.role` without checking which collection the signed-in user comes from. If you have a second auth collection, a user in it with the same id as a `users` document, or with `role: 'admin'`, is treated as that user or as an admin. Override `access` if that applies to you.
- **Define `users` yourself.** The clean-up on user deletion is attached to the `users` collection in your `collections` array. It is not attached to the `users` collection Payload adds when you define no auth collection, and it does not run when a user row is deleted directly in the database.
- **No tenant scoping.** A broadcast is visible to every signed-in user.
- **No retention.** Notifications are kept until you delete them.
- **`title` and `message` are not localized fields**, and channel names are plain strings.
- **Channels are stored values.** On Postgres each channel select is an enum, so adding or removing a channel needs a migration. Removing a channel does not delete the notifications and subscriptions that use it.
- **Filtering on `isRead` in a query** uses the stored flag, see [Unread notifications](#unread-notifications-and-the-unread-count).
- **Web push logs to the console.** With `autoPush`, each created notification logs its push title and body through `console.log`.

## Upgrade notes

### 0.3.0

- **Breaking: fields added through `collectionOverrides.notifications` are admin-only for updates.** In 0.2.x a recipient could update any such field on their own notification unless it had its own `access.update`. From 0.3.0 recipients can update only `isRead`, `readAt` and the paths in `recipientEditableFields`, and other changes they send are dropped. To keep a field editable by recipients, list it: `recipientEditableFields: ['archived']`. A field with its own `access.update` that non-admins should pass must be listed too. No schema change.
- **Schema:** there is a new `channel-subscriptions` collection. On Postgres and SQLite, create and run a migration, then run `payload generate:types`. No data needs backfilling, because a user without rows is subscribed to every channel.
- **Push:** a recipient who opts out of a channel gets no default pushes for it. Nobody is opted out until an opt-out is stored.

### 0.2.0

- **Schema:** `notifications` gains an `audience` column and there is a new `notification-reads` collection. On Postgres and SQLite, create and run a migration (`payload migrate:create`, then `payload migrate`). Run `payload generate:types`.
- **Stricter access:** non-admin users can no longer create notifications, read other users' notifications, or update broadcasts. Mark notifications read with `POST /api/notifications/:id/read`. To keep the 0.1 behaviour, override `access` through `collectionOverrides.notifications`.
- **Notifications targeted through `findSubscriptions`** without a recipient are created as broadcasts, which every signed-in user can read. Pass `audience: 'user'` to make them admin-only.
- **Push:** default pushes link to `webPush.notificationUrl` (default `/`) and set no icon, badge or actions. See [WEBPUSH.md](./WEBPUSH.md#icon-and-badge).
- **Backfill `audience` on existing rows.** Rows created before 0.2.0 have no `audience`. A row with a recipient stays visible to that recipient. A row without a recipient is visible only to admins until it is marked as a broadcast.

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

  If you already ran the backfill from an earlier version of these notes, which marked every row without a recipient as a broadcast, review the broadcasts created before your upgrade and set `audience = 'user'` on the ones that were not meant for everyone.

### 0.1.0

- `push-subscriptions` is always registered. On Postgres and SQLite, if you never enabled web push, migrate to create its tables. It is admin-only while web push is disabled.
- Non-admin users may only update `isRead` and `readAt` of their own notifications.

## Development

```bash
pnpm install
pnpm dev        # Next.js and Payload dev app on SQLite, see dev/README.md
pnpm test:int   # vitest: dev/int.spec.ts and src/**/*.spec.ts
pnpm lint
```

Issues and source: <https://github.com/xtr-dev/payload-notifications>. Changes per release: [CHANGELOG.md](https://github.com/xtr-dev/payload-notifications/blob/main/CHANGELOG.md).

## License

MIT
