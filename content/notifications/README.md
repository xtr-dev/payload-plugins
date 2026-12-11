# @xtr-dev/payload-notifications

[![npm version](https://badge.fury.io/js/@xtr-dev%2Fpayload-notifications.svg)](https://www.npmjs.com/package/@xtr-dev/payload-notifications)

The data model and API for an in-app notification inbox in a [Payload](https://payloadcms.com) 3 project. Your server code creates notifications for one user or for everyone, and each signed-in user reads their own through Payload's REST, GraphQL or Local API.

Recipients are always documents of the auth collection with the slug `users`. The slug is not configurable, so users of any other auth collection (say `customers`) cannot receive notifications.

The plugin adds:

- a `notifications` collection with access rules that show each user their own notifications and the broadcasts;
- read state per user, including for broadcasts, with endpoints to mark a notification read or unread;
- channels (categories such as "orders" or "marketing") that each user can opt out of;
- optional web push delivery to browsers, described in [WEBPUSH.md](https://github.com/xtr-dev/payload-notifications/blob/main/WEBPUSH.md).

It does not include an inbox UI, an unread-count endpoint, realtime delivery or email. You render the inbox yourself and poll for new notifications. [Showing an inbox](#showing-an-inbox) has a page and the queries.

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
- [Upgrading](#upgrading)
- [Development](#development)

## Requirements

| | |
|---|---|
| Payload | `^3.37.0` (peer dependency). The test suite runs on 3.94.2 only, so older versions in the range are untested |
| React | `^18.2.0 \|\| ^19.0.0` (peer dependency). Only the `usePushNotifications` hook in `/client` uses it |
| Node.js | `^18.20.2 \|\| >=20.9.0`. The package is ESM only |
| Database | MongoDB, Postgres and SQLite adapters. CI runs on SQLite. The access rules, the quick start and the unread query were also run on Postgres 16 and MongoDB 7. |
| Your config | An auth collection with the slug `users`. All recipients live there. If you define no auth collection at all, Payload adds a `users` collection and the plugin uses that |
| Admins | Either a `role` field on `users` whose value `'admin'` marks an admin, or your own rule in the [`isAdmin` option](#using-a-different-admin-rule) |

The plugin adds no admin panel components, so `payload generate:importmap` is not needed. It needs no environment variables unless you enable web push.

## Quick start

1. Install the package.

   ```bash
   pnpm add @xtr-dev/payload-notifications
   ```

2. Add the plugin to your Payload config, and give `users` a `role` field. The plugin does not add this field. By default it treats a `users` document whose `role` is exactly `'admin'` as an admin of all notification data, so admins must be the only ones able to set it.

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

3. Make someone an admin.

   - **New project:** register the first user with `POST /api/users/first-register` and a body of `{ "email": "...", "password": "...", "role": "admin" }`. Payload creates the first user without applying access control, which is why `role` is accepted although nobody is signed in. The endpoint answers 403 once a user exists.
   - **Existing project:** the field access above stops everyone from setting `role` through the API until there is an admin. Set it from server code, where the Local API skips access control: `await payload.update({ collection: 'users', id, data: { role: 'admin' } })`.

4. Update the database. The plugin adds four collections.

   - **In development,** the Postgres and SQLite adapters apply schema changes when the app starts (unless you set `push: false`), so there is nothing to run.
   - **For production** on Postgres or SQLite, create a migration and run it on deploy:

     ```bash
     pnpm payload migrate:create add_notifications
     pnpm payload migrate
     ```

   - MongoDB needs no migration in either case.

   Then regenerate the types: `pnpm payload generate:types`.

5. Create a notification and read it as its recipient. Save this as `scripts/notify.ts`, and change the config import if your project has no `@payload-config` alias.

   ```typescript
   import config from '@payload-config'
   import { getPayload } from 'payload'

   // `message` is rich text. This builds the smallest Lexical editor state: one paragraph of plain text.
   const textMessage = (text: string) => ({
     root: {
       type: 'root',
       children: [{ type: 'paragraph', version: 1, children: [{ type: 'text', text, version: 1 }] }],
       direction: null,
       format: '' as const,
       indent: 0,
       version: 1,
     },
   })

   const payload = await getPayload({ config })
   // Any existing user will do as the recipient.
   const { docs: [user] } = await payload.find({ collection: 'users', limit: 1 })
   if (!user) throw new Error('Create a user first (step 3).')

   await payload.create({
     collection: 'notifications',
     data: {
       title: 'Order shipped',
       message: textMessage('Your order is on its way.'),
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

6. The same inbox over REST: sign in as the recipient and request `GET /api/notifications`. Any other user gets an empty list. A request without a session gets 403, which is Payload's answer for a collection the caller may not read.

## Access

An **admin** may read, create, update and delete all notification data. By default an admin is a document of the `users` collection with `role === 'admin'`. The same check is used in all four collections.

A signed-in user of any other auth collection is not a recipient and, by default, not an admin. Their requests to the four collections and to the plugin's endpoints get 403, also when their id equals the id of a `users` document. Server code that passes a `user` to the Local API should pass a document that has its `collection` property, as returned by `payload.auth` and `payload.login`. A user document without that property is taken to be a `users` document.

| If your project has | What happens |
|---|---|
| No collection with the slug `users`, but another auth collection | The config fails to build with `Field Recipient has invalid relationship 'users'` |
| `users` without a `role` field, or with a `roles` array | Nobody is an admin until you set [`isAdmin`](#using-a-different-admin-rule). Server code using the Local API still works, because the Local API skips access control by default |
| A `role` field that users can change on their own document | Any user can make themselves an admin of all notifications. Payload lets a signed-in user update user documents by default, so restrict the field as in the [quick start](#quick-start) |

Default access to `notifications`:

| Operation | Admin | Other users of `users` |
|---|---|---|
| read | all | notifications whose `recipient` is them, and broadcasts |
| create, delete | yes | no |
| update | all fields | `isRead`, `readAt` and the [recipient-editable fields](#recipient-editable-fields) of notifications whose `recipient` is them |

Users cannot delete or dismiss their own notifications. To let them hide one, add an `archived` checkbox and list it in [`recipientEditableFields`](#recipient-editable-fields).

A notification with `audience: 'user'` and no recipient is visible only to admins. An empty recipient is never treated as a broadcast. You get such a row by creating one on purpose, or by deleting a user row directly in a Postgres or SQLite database, which sets `recipient` to null.

In the three other collections (`notification-reads`, `channel-subscriptions` and `push-subscriptions`) a user sees and manages only their own rows. [Collections](#collections) lists the rules.

The four collections appear in the admin panel, ungrouped. A non-admin who can open the panel sees the documents the tables above allow. To group or hide a collection, set `admin.group` or `admin.hidden` through [`collectionOverrides`](#customizing-collections).

### Using a different admin rule

Set `isAdmin`. It replaces the default check everywhere the plugin asks whether someone is an admin: the access rules of all four collections, the field-level update rule on `notifications`, and the hooks that make a non-admin the owner of the rows they write.

```typescript
notificationsPlugin({
  channels: [{ id: 'orders', name: 'Order updates' }],
  isAdmin: ({ req }) => req.user?.collection === 'users' && Boolean(req.user.roles?.includes('staff')),
})
```

- The function receives `{ req }` and returns a boolean or a promise of one, so it can query the database.
- It is called only when `req.user` is set, and for users of every auth collection. Check `req.user.collection`, as above, unless admins of another collection should qualify.
- An admin from another auth collection (`isAdmin: ({ req }) => req.user?.collection === 'admins'`) can manage all notification data but has no inbox: the [read endpoints](#marking-read-and-unread) and the [subscription endpoints](#subscription-endpoints) answer 403 for them.
- With `isAdmin` set, `role === 'admin'` has no meaning to the plugin.

To change a single operation instead, replace that `access` function through [`collectionOverrides`](#customizing-collections). Updates need care: field-level access on `notifications` is applied after your override and follows `isAdmin`. An override of `access.update` alone lets more people send an update, but their changes to fields such as `title` are still dropped.

## Sending notifications

Create notifications from server code with the Local API, which skips access control by default. Admins can also create them through REST, GraphQL or the admin panel.

Who can see a notification depends on its **audience**:

| `data` on create | Result |
|---|---|
| `recipient` set | `audience: 'user'`. Visible to the recipient and admins |
| no `recipient` | `audience: 'broadcast'`. Visible to every user of `users`, including users created later |
| no `recipient`, `audience: 'user'` | Visible to admins only |
| `recipient` set, `audience: 'broadcast'` | Rejected with a `ValidationError` (HTTP 400): "A broadcast cannot have a recipient." |

The audience is set from the recipient only on create, and only when you leave it out. It does not change when the recipient is removed.

A broadcast:

```typescript
await payload.create({
  collection: 'notifications',
  data: { title: 'Maintenance tonight', message: textMessage('Back at 23:00.'), channel: 'orders' },
})
```

- **Several users, but not all.** There is no audience for a list or a segment. Create one personal notification per user.
- **New users and old broadcasts.** A user who signs up today sees every broadcast ever sent, and all of them count as unread. The [unread query](#unread-notifications-and-the-unread-count) shows how to leave out broadcasts from before the user existed. Delete broadcasts you no longer want anyone to see.
- **`message`** is a rich text field that uses the `editor` of your Payload config. There is no plain-text shortcut: a string is rejected with a `ValidationError`. With Lexical, build the editor state with a helper like `textMessage` from the [quick start](#quick-start). The generated `Notification` type requires `version` on every node, and `direction`, `format`, `indent` and `version` on the root.
- **`channel`** is optional and must be one of the configured channel ids.
- **Links.** The collection has no link or URL field. Add one through [`collectionOverrides`](#customizing-collections).

## Showing an inbox

### A page

A Next.js server component that authenticates the request, lists the user's notifications and renders each `message`. `RichText` comes from `@payloadcms/richtext-lexical`, which a project with the Lexical editor already has.

```tsx
// app/(frontend)/notifications/page.tsx
import config from '@payload-config'
import { RichText } from '@payloadcms/richtext-lexical/react'
import { headers } from 'next/headers'
import { getPayload } from 'payload'

export default async function NotificationsPage() {
  const payload = await getPayload({ config })
  // Reads the session cookie (or an Authorization header) of the incoming request.
  const { user } = await payload.auth({ headers: await headers() })
  if (!user) return <p>Sign in to see your notifications.</p>

  const { docs } = await payload.find({
    collection: 'notifications',
    overrideAccess: false,
    user,
    sort: '-createdAt',
    depth: 0,
  })

  return (
    <ul>
      {docs.map((notification) => (
        <li key={notification.id}>
          <strong>{notification.title}</strong> {notification.isRead ? '' : '(unread)'}
          <RichText data={notification.message} />
        </li>
      ))}
    </ul>
  )
}
```

`depth: 0` returns `recipient` as an id instead of the whole user document.

From the browser, `GET /api/notifications?sort=-createdAt&depth=0` with the user's session returns the same list. The collection is also in Payload's GraphQL schema (`Notifications`, `updateNotification` and so on). The plugin's own endpoints, for read state and subscriptions, are REST only.

On a broadcast, `isRead` and `readAt` in the result are the requesting user's own read state, not the values stored on the shared row. This applies to REST, GraphQL and any Local API call that passes `user` or `req`. A Local API call without a user returns the stored values. The plugin makes one extra query for each `find` or `findByID` that returns at least one broadcast.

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
| 404 | The id does not exist, or the user cannot see that notification. For a non-admin this includes every personal notification of another user |
| 403 | An admin tries this on another user's personal notification: admins can see it, but only the recipient changes its read state. Also any signed-in user who is not a `users` document |

For a personal notification the endpoints set `isRead` and `readAt` on the notification. For a broadcast they create or delete the user's **read receipt**, a row in `notification-reads` that says one user has read one broadcast, so other users are unaffected. There is no endpoint that marks everything read.

A recipient can also `PATCH` `isRead` on their own personal notification. Any write that sets `isRead` keeps `readAt` in step: it is set to the current time when the notification becomes read, unless the same write supplies one, and cleared when it becomes unread. A `PATCH` on a broadcast by a non-admin is refused with 403, so use the endpoints for broadcasts.

### Unread notifications and the unread count

`where: { isRead: { equals: false } }` is not enough: the filter runs in the database against the stored flag, which says nothing about one user's state on a broadcast. Unread for a user means their unread personal notifications plus the broadcasts they have no read receipt for. The plugin does not export this query, because the last part depends on choices that are yours, such as the `createdAt` line below.

```typescript
import type { Payload, Where } from 'payload'

async function unreadWhere(payload: Payload, user: { createdAt: string; id: number | string }): Promise<Where> {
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
          // Optional: skip broadcasts sent before this user existed.
          { createdAt: { greater_than_equal: user.createdAt } },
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
```

Pass the same `where` to `payload.find` to list the unread notifications. The query lists the ids of every broadcast the user has read, so it grows with that number. Deleting old broadcasts deletes their read receipts.

To give the browser a badge count, put the function behind an endpoint in your Payload config. Passing `req` with `overrideAccess: false` applies the access rules of `req.user`.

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

- With web push, the default delivery sends nothing to a recipient who opted out of the notification's channel.
- `subscribedChannelsWhere` returns a `where` clause that leaves out the user's opted-out channels, for personal notifications and broadcasts.

An opt-out is a preference, not access control. The notification is still stored, the user can still read it by querying without the clause, and it shows up again when they subscribe.

Two related things are easy to confuse with it:

- The **`channels` of a push subscription** are the channel ids one browser asked for when it subscribed to web push. A subscription without channels receives every channel, and one with channels only those. The user's opt-out comes first. See [Subscribing in the browser](https://github.com/xtr-dev/payload-notifications/blob/main/WEBPUSH.md#4-subscribing-in-the-browser).
- **`webPush.findSubscriptions`** is a function you can supply that returns the push subscriptions a notification is pushed to, in place of the default lookup by `recipient`. Opt-outs are not applied to its result. See [Automatic pushes](https://github.com/xtr-dev/payload-notifications/blob/main/WEBPUSH.md#automatic-pushes).

If you deliver through `findSubscriptions` or through other means such as email, call `isSubscribedToChannel` yourself before sending.

### Subscription endpoints

All three need a signed-in user of `users` (401 without a session, 403 for a user of another auth collection) and act only on that user.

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
| `isSubscribedToChannel` | `channel` | `Promise<boolean>`. `true` unless the user opted out, including for a channel that is not configured | |
| `listChannelSubscriptions` | | `Promise<{ id, name, description?, subscribed }[]>`, in the order of the `channels` option | |
| `getUnsubscribedChannels` | | `Promise<string[]>`, the ids the user opted out of | |
| `subscribedChannelsWhere` | | `Promise<Where>` for `notifications`. `{}` when the user has no opt-outs | |

## Web push

Web push shows a system notification in the user's browser, even when your site is not open. It is off until `webPush.enabled` is `true`:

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

- **`enabled`** registers the subscribe endpoints and allows sending. With `webPush` left out or `enabled: false`, there are no push endpoints, nothing is sent, and `push-subscriptions` is admin-only.
- **`autoPush`** pushes each newly created notification to the browsers of its `recipient`. It does nothing without `enabled`. With `enabled` alone you send pushes yourself through `WebPushManager`.
- **VAPID keys** are the key pair that identifies your server to the browser's push service. Generate them with `npx web-push generate-vapid-keys`.
- **Nothing to install.** The `web-push` package is a dependency of this one.
- **A failed push never fails the create.** The notification is stored and the failure is logged through `payload.logger`. Log lines carry ids and status codes, never the title or body.
- **Broadcasts are not pushed** unless you supply `findSubscriptions`.

You also serve the bundled service worker and ask the user for permission in the browser. [WEBPUSH.md](https://github.com/xtr-dev/payload-notifications/blob/main/WEBPUSH.md) covers each step and every option.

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
- A listed field is left exactly as you defined it. If you gave it an `access.update`, that rule decides. If you did not, the recipient can update it.
- `recipient` and `audience` cannot be listed, and a path that matches no field throws when the config is built.
- Recipients still reach only their own personal notifications. This option does not widen which documents they can update.

## Reference

### Plugin options

`notificationsPlugin()` without an argument configures one channel with the id `default`. An options object must contain `channels`: `notificationsPlugin({})` throws a `TypeError` when the config is built.

| Option | Type | Default | Description |
|---|---|---|---|
| `channels` | `{ id: string; name: string; description?: string }[]` | required in an options object | The channels. `id` is the stored value and `name` the label in the admin panel. An empty array throws `No channels defined for notifications plugin` |
| `isAdmin` | `({ req }) => boolean \| Promise<boolean>` | a `users` document with `role === 'admin'` | Who may manage all notification data. See [Using a different admin rule](#using-a-different-admin-rule) |
| `webPush` | `WebPushConfig` | none | See [Web push](#web-push). Options are in [WEBPUSH.md](https://github.com/xtr-dev/payload-notifications/blob/main/WEBPUSH.md#2-plugin-configuration) |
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
| `isRead` | checkbox, default `false` | Per user on broadcasts, see [A page](#a-page) |
| `readAt` | date | Follows `isRead` |

**`notification-reads`** holds the read receipts: `notification`, `user`, `readAt`, unique per notification and user. A user can read and delete their own receipts, and create one for themselves for a broadcast they can see. Only admins can update one. The [read endpoints](#marking-read-and-unread) manage these rows for you.

**`channel-subscriptions`** holds one row per user and channel the user has made a choice for: `user`, `channel`, `subscribed`, unique per user and channel. A user can read, create, update and delete their own rows. A row written by a non-admin always gets that user as its `user`.

**`push-subscriptions`** holds the browsers that receive web push. It is registered even without `webPush`, so the database schema and generated types do not depend on VAPID keys. Without `webPush.enabled` it stays empty and only admins can access it. With it, a user can create subscriptions and read, update and delete their own.

Deleting a user through Payload also deletes their personal notifications, read receipts, channel subscriptions and push subscriptions. This happens in the delete's transaction where the database has transactions. MongoDB has them only as a replica set. Deleting a notification deletes its read receipts.

### Exports

| Path | Exports |
|---|---|
| `@xtr-dev/payload-notifications` | `notificationsPlugin` (also the default export), the [server helpers](#server-helpers) and `UnknownChannelError`. `CHANNEL_SUBSCRIPTIONS_SLUG` is the string `'channel-subscriptions'`, for querying that collection. Types: `NotificationsPluginOptions`, `NotificationChannel` (one entry of `channels`), `NotificationAudience` (`'user' \| 'broadcast'`), `ChannelSubscriptionState` (a channel with `subscribed`, as the helpers return it), `ChannelSubscriptionUser` (a user document or id, as the helpers accept it), `WebPushConfig`, `PushNotificationContent` (what `webPush.transformNotification` returns) |
| `@xtr-dev/payload-notifications/client` | Browser code for web push: `ClientPushManager`, `usePushNotifications`, `serviceWorkerCode`, type `PushSubscriptionData` |
| `@xtr-dev/payload-notifications/rsc` | Server-only code for web push: `WebPushManager` for sending pushes yourself. `createPushSubscriptionsCollection` and `createPushNotificationEndpoints` are what the plugin itself registers, so you do not call them when you use `notificationsPlugin`. Types `WebPushConfig`, `NotificationsPluginOptions`, and `PushSubscription`, which is the browser's `{ endpoint, keys }` object and not the generated collection type of the same name |
| `@xtr-dev/payload-notifications/sw.js` | The service worker file, ready to serve |

## Limits and caveats

- **One recipient collection.** Recipients are always documents in `users`, see [Access](#access).
- **Clean-up needs a delete through Payload.** A user's notification data is not removed when the user row is deleted directly in the database. If you rely on the `users` collection Payload adds when you define no auth collection, the clean-up is attached when Payload starts, and a dev server that reloads a changed config loses it until it is restarted.
- **No tenant scoping.** A broadcast is visible to every user of `users`.
- **No retention.** Notifications are kept until you delete them.
- **`title` and `message` are not localized fields**, and channel names are plain strings.
- **Channels are stored values.** On Postgres each channel select is an enum, so adding or removing a channel needs a migration. Removing a channel does not delete the notifications and subscriptions that use it.
- **Filtering on `isRead` in a query** uses the stored flag, see [Unread notifications](#unread-notifications-and-the-unread-count).

## Upgrading

This is a 0.x package: a minor version can contain breaking changes. Read [UPGRADING.md](https://github.com/xtr-dev/payload-notifications/blob/main/UPGRADING.md) before you update. It is also in the npm package.

If you upgraded to 0.2.0 or 0.3.0 and ran the `audience` backfill their README gave (`UPDATE notifications SET audience = 'broadcast' WHERE recipient_id IS NULL ...`), every notification without a recipient became readable by all users, including the personal notifications of deleted users. [The 0.2.0 notes](https://github.com/xtr-dev/payload-notifications/blob/main/UPGRADING.md#020) say how to review them.

## Development

```bash
pnpm install
pnpm dev        # Next.js and Payload dev app on SQLite, see dev/README.md
pnpm test:int   # vitest: dev/*int.spec.ts and src/**/*.spec.ts
pnpm lint
```

Issues and source: <https://github.com/xtr-dev/payload-notifications>. Changes per release: [CHANGELOG.md](https://github.com/xtr-dev/payload-notifications/blob/main/CHANGELOG.md).

## License

MIT
