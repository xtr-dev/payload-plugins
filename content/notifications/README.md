# Payload Notifications

<p align="center">
  <img src="https://raw.githubusercontent.com/xtr-dev/payload-notifications/main/.github/assets/logo.svg" width="96" height="96" alt="">
</p>
<p align="center">
  <a href="https://www.npmjs.com/package/@xtr-dev/payload-notifications"><img src="https://img.shields.io/npm/v/@xtr-dev/payload-notifications" alt="npm version"></a>
  <a href="https://github.com/xtr-dev/payload-notifications/actions/workflows/ci.yml"><img src="https://github.com/xtr-dev/payload-notifications/actions/workflows/ci.yml/badge.svg?branch=main" alt="CI status"></a>
  <a href="https://payloadcms.com"><img src="https://img.shields.io/npm/dependency-version/@xtr-dev/payload-notifications/peer/payload" alt="Payload peer dependency range"></a>
  <a href="https://github.com/xtr-dev/payload-notifications/blob/main/LICENSE"><img src="https://img.shields.io/npm/l/@xtr-dev/payload-notifications" alt="License"></a>
  <a href="https://plugins.xtr.dev/notifications/"><img src="https://img.shields.io/badge/docs-plugins.xtr.dev-informational" alt="Documentation"></a>
</p>

A [Payload](https://payloadcms.com) 3 plugin with the data model and API for an in-app notification inbox. Your server code creates notifications for one user or for everyone, and each signed-in user reads their own through Payload's REST, GraphQL or Local API.

<p align="center"><img src="https://raw.githubusercontent.com/xtr-dev/payload-notifications/main/.github/assets/screenshots/admin-notifications-list.png" width="820" alt="The Notifications collection in the Payload admin panel, listing one broadcast to everyone and three notifications for a single recipient, with audience, recipient and read state columns."></p>

Recipients are always documents of the auth collection with the slug `users`. The slug is not configurable, so users of any other auth collection (say `customers`) cannot receive notifications.

The plugin adds:

- A `notifications` collection. A notification is either personal (it has a `recipient`) or a **broadcast** (no recipient, visible to every user). The `audience` field says which: `'user'` or `'broadcast'`. The access rules show each user their own personal notifications and the broadcasts.
- Read state per user. `isRead` on a broadcast is the requesting user's own state, not one flag shared by everyone. `POST` and `DELETE /api/notifications/:id/read` [mark a notification read or unread](#marking-read-and-unread).
- Optional web push delivery to browsers, described in [WEBPUSH.md](https://github.com/xtr-dev/payload-notifications/blob/main/WEBPUSH.md).
- **Channels**: categories such as "orders" or "marketing" that each user can opt out of. An opt-out stops web push for that channel and gives you a query clause ([`subscribedChannelsWhere`](#server-helpers)) that leaves the channel out. It hides nothing from the inbox unless you apply that clause.

It does not include an inbox UI, an unread-count endpoint, realtime delivery or email. You render the inbox yourself and poll for new notifications. [Showing an inbox](#showing-an-inbox) has a page and the queries.

```typescript
// payload.config.ts
import { notificationsPlugin } from '@xtr-dev/payload-notifications'

// Inside buildConfig({ ... }):
plugins: [notificationsPlugin({ channels: [{ id: 'orders', name: 'Order updates' }] })]

// Server code. `user` is a document of `users`. `textMessage` is a 10-line function from the
// quick start that turns a string into the rich text value of `message`.
await payload.create({
  collection: 'notifications',
  data: { title: 'Order shipped', message: textMessage('On its way.'), recipient: user.id, channel: 'orders' },
})
// No recipient makes it a broadcast.
await payload.create({
  collection: 'notifications',
  data: { title: 'Maintenance tonight', message: textMessage('Back at 23:00.') },
})

// The inbox of `user`: their personal notifications and every broadcast, each with their own `isRead`.
const { docs } = await payload.find({
  collection: 'notifications',
  overrideAccess: false, // apply the access rules of `user`
  user,
  where: { or: [{ recipient: { equals: user.id } }, { audience: { equals: 'broadcast' } }] },
})
```

The `where` is there for admins. An admin (by default a `users` document with `role: 'admin'`) may read every user's personal notifications, so without it an admin's inbox contains everyone's. For other users the result is the same with or without it.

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
- [License](#license)

## Requirements

| | |
|---|---|
| Payload | `^3.37.0` (peer dependency). The test suite runs on 3.94.2. No older version in the range has been tried |
| React | `^18.2.0 \|\| ^19.0.0` (peer dependency). Only the web push React hook uses it |
| Node.js | `^22.23.5 \|\| ^24.22.3 \|\| >=26.13.1`. The package is ESM only |
| Database | MongoDB, Postgres and SQLite adapters. CI runs on SQLite. The access rules, the quick start and the [unread query](#unread-notifications-and-the-unread-count) were also run on Postgres 16 and MongoDB 7 |
| `users` collection | Your own auth collection with that slug, or the one Payload adds when you define no auth collection at all |
| Admins | The plugin lets admins read and manage every user's notification data, so it must know who they are: a `role` field on `users` with the value `'admin'`, or your own rule in the [`isAdmin` option](#using-a-different-admin-rule) |

The plugin adds no admin panel components, so `payload generate:importmap` is not needed. It needs no environment variables unless you enable web push.

## Quick start

1. Install the package.

   ```bash
   pnpm add @xtr-dev/payload-notifications
   ```

2. Add the plugin to your Payload config and decide who is an admin. An admin can read, create, update and delete all notification data of every user, through the API and the admin panel. By default that is a `users` document whose `role` is exactly `'admin'`. The plugin does not add the field, so the config below does, and it lets only admins set it. If your project already has roles of its own, leave the field out and set the [`isAdmin` option](#using-a-different-admin-rule) instead.

   ```typescript
   import type { FieldAccess } from 'payload'

   import { notificationsPlugin } from '@xtr-dev/payload-notifications'
   import { buildConfig } from 'payload'

   // Field access for `role`. `req.user?.role` gives no type error before `generate:types` has run (step 4).
   const adminOnly: FieldAccess = ({ req }) => req.user?.role === 'admin'

   export default buildConfig({
     collections: [
       {
         slug: 'users',
         auth: true,
         fields: [
           {
             name: 'role',
             type: 'select',
             options: ['admin', 'member'],
             defaultValue: 'member',
             required: true,
             access: { create: adminOnly, update: adminOnly },
           },
         ],
       },
     ],
     plugins: [
       notificationsPlugin({
         // `id` is stored on notifications. `name` is the label in the admin panel
         // and in the response of GET /api/channel-subscriptions/me.
         channels: [{ id: 'orders', name: 'Order updates' }, { id: 'marketing', name: 'Marketing' }],
       }),
     ],
     // db, editor, secret, ...
   })
   ```

3. Make someone an admin.

   - **New project:** register the first user with `POST /api/users/first-register` and a body of `{ "email": "...", "password": "...", "role": "admin" }`. Payload creates the first user without applying access control, which is why `role` is accepted although nobody is signed in. The endpoint answers 403 once a user exists.
   - **Existing project:** the `adminOnly` field access stops everyone from setting `role` through the API until there is an admin. The Local API skips access control, so save this as `scripts/make-admin.ts` and run it once with `pnpm payload run scripts/make-admin.ts`. Change the config import if your project has no `@payload-config` alias.

     ```typescript
     import config from '@payload-config'
     import { getPayload } from 'payload'

     const payload = await getPayload({ config })
     await payload.update({
       collection: 'users',
       where: { email: { equals: 'you@example.com' } },
       data: { role: 'admin' },
     })
     process.exit(0)
     ```

4. Update the database. The plugin adds four collections: `notifications`, `notification-reads` (who has read which broadcast), `channel-subscriptions` (channel opt-outs) and `push-subscriptions` (browsers registered for web push, empty unless you enable it).

   In development the Postgres and SQLite adapters apply schema changes when the app starts (unless you set the adapter's `push: false` option), and MongoDB never needs a migration. For production on Postgres or SQLite, create a migration and run it on deploy. Then regenerate the types.

   ```bash
   pnpm payload migrate:create add_notifications
   pnpm payload migrate
   pnpm payload generate:types
   ```

5. Create a notification and read it as its recipient. Save this as `scripts/notify.ts`, and change the config import if your project has no `@payload-config` alias.

   ```typescript
   import config from '@payload-config'
   import { getPayload } from 'payload'

   // `message` is rich text, and the package ships no helper to build it. This function returns
   // the smallest Lexical editor state: one paragraph of plain text. Copy it into your project.
   // A project with another editor passes that editor's value (see "Sending notifications").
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
   // Any user will do as the recipient. This picks the most recently created one.
   const { docs: [user] } = await payload.find({ collection: 'users', limit: 1 })
   if (!user) throw new Error('Create a user first (step 3).')

   await payload.create({
     collection: 'notifications',
     data: {
       title: 'Order shipped',
       message: textMessage('Your order is on its way.'),
       recipient: user.id,
       channel: 'orders', // optional
     },
   })

   // overrideAccess: false applies the access rules of `user`, as a REST request by that user would.
   const inbox = await payload.find({
     collection: 'notifications',
     overrideAccess: false,
     user,
     where: { or: [{ recipient: { equals: user.id } }, { audience: { equals: 'broadcast' } }] },
     sort: '-createdAt',
   })
   console.log(inbox.docs.map(({ title, audience, isRead }) => ({ title, audience, isRead })))
   process.exit(0)
   ```

   `pnpm payload run scripts/notify.ts` prints:

   ```
   [ { title: 'Order shipped', audience: 'user', isRead: false } ]
   ```

   `audience` is `'user'` because the notification has a recipient. `isRead` is the read state of the user who asks.

6. The same inbox over REST, with your app running. Sign in as the user the script picked and send the token from the response:

   ```bash
   curl -X POST http://localhost:3000/api/users/login \
     -H 'Content-Type: application/json' -d '{"email":"you@example.com","password":"..."}'
   curl http://localhost:3000/api/notifications -H 'Authorization: JWT <token>'
   ```

   The recipient and every admin get the notification. Any other user gets an empty `docs` list. A request without a session gets 403, which is Payload's answer for a collection the caller may not read.

## Access

An **admin** may read, create, update and delete all notification data. By default an admin is a document of the `users` collection with `role === 'admin'`. The same check is used in all four collections.

A signed-in user of another auth collection is not a recipient and, by default, not an admin. Their requests to the four collections and to the plugin's [read](#marking-read-and-unread) and [subscription](#subscription-endpoints) endpoints get 403, also when their id equals the id of a `users` document. The plugin tells the auth collections apart by the `collection` property of the user. Payload sets it on the user of a request and, in the tested version 3.94.2, on the auth documents that `find`, `findByID`, `create` and `login` return. Server code that passes its own `user` object to the Local API can leave the property out for a `users` document. A document of another auth collection passed without it, such as a hand-built `{ id }`, is treated as the `users` document with the same id and gets that user's notifications.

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
| update | all fields | `isRead`, `readAt` (when it was read) and the [recipient-editable fields](#recipient-editable-fields), only on notifications whose `recipient` is them. For broadcasts they use the [read endpoints](#marking-read-and-unread) |

Users cannot delete or dismiss notifications. To let them hide a personal one, add an `archived` checkbox as shown under [Recipient-editable fields](#recipient-editable-fields). That does not work for broadcasts, which a non-admin cannot update.

In `notification-reads` and `channel-subscriptions` a user sees and manages only their own rows. `push-subscriptions` is admin-only unless web push is enabled, and then works the same way. [Collections](#collections) lists the rules.

The four collections appear in the admin panel, ungrouped, and a non-admin who can open the panel sees the documents these rules allow. Set `admin.group` or `admin.hidden` through [`collectionOverrides`](#customizing-collections) to group or hide them.

### Using a different admin rule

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

To change a single operation instead, replace that `access` function through [`collectionOverrides`](#customizing-collections). Field-level access on `notifications` is applied after your override and still follows `isAdmin`. If you widen `access.update` alone, the extra users can send an update, but their changes to fields such as `title` are dropped and the response is still a success.

## Sending notifications

Create notifications from server code with the Local API, which skips access control by default. Admins can also create them through REST, GraphQL or the admin panel.

<p align="center"><img src="https://raw.githubusercontent.com/xtr-dev/payload-notifications/main/.github/assets/screenshots/admin-compose-notification.png" width="820" alt="The admin panel form for a new notification, with a title, a two-paragraph message, customer@example.com as recipient and the Order Updates channel; the Audience field is left empty."></p>

Who can see a notification depends on its `audience`:

| `data` on create | Result |
|---|---|
| `recipient` set | `audience: 'user'`. Visible to the recipient and admins |
| no `recipient` | `audience: 'broadcast'`. Visible to every user of `users`, including users created later |
| no `recipient`, `audience: 'user'` | Visible to admins only. An `audience` you pass is kept, so the missing recipient does not make this a broadcast |
| `recipient` set, `audience: 'broadcast'` | Rejected with a `ValidationError` (HTTP 400): "A broadcast cannot have a recipient." |

The audience is set from the recipient only on create, and only when you leave it out. It does not change when the recipient is removed later.

- **Several users, but not all.** There is no audience for a list or a segment. Create one personal notification per user.
- **New users and old broadcasts.** A user who signs up today sees every broadcast ever sent, and all of them count as unread. The [unread query](#unread-notifications-and-the-unread-count) shows how to leave out broadcasts from before the user existed. Delete broadcasts you no longer want anyone to see.
- **`message`** is a rich text field that uses the `editor` of your Payload config. A string is rejected with a `ValidationError`.
  - With Lexical, build the value with a function like `textMessage` from the [quick start](#quick-start). The generated `Notification` type requires `version` on every node and `direction`, `format`, `indent` and `version` on the root.
  - With another editor, pass that editor's value (for Slate an array of nodes such as `[{ children: [{ text: 'On its way.' }] }]`) and render it with that editor's tools instead of the Lexical `RichText` component that the page under [Showing an inbox](#a-page) uses.
- **`channel`** is optional. A value that is not a configured channel id is rejected with a `ValidationError`.
- **Links.** The collection has no link or URL field. Add one through [`collectionOverrides`](#customizing-collections).

### From a collection hook

This `afterChange` hook of an `orders` collection notifies the user in the order's `customer` field, a relationship to `users`, when an order is created.

```typescript
import type { CollectionAfterChangeHook } from 'payload'

const notifyCustomer: CollectionAfterChangeHook = async ({ doc, operation, req }) => {
  if (operation !== 'create') return
  await req.payload.create({
    collection: 'notifications',
    data: {
      title: 'Order received',
      message: textMessage(`We have your order ${doc.id}.`),
      // `doc.customer` is the user document when the request asked for depth 1 or more, as REST does by default.
      recipient: typeof doc.customer === 'object' ? doc.customer.id : doc.customer,
      channel: 'orders',
    },
    req, // write the notification in the transaction of the order's create
  })
}
```

With `req`, the notification rolls back with the order where the database has transactions: when a later hook throws, neither is stored. This was run on SQLite with `transactionOptions`. On SQLite without it there are no transactions, and both the order and the notification stay. If [web push](#web-push) is enabled with `autoPush`, the push for the notification has already been sent by then and is not taken back.

## Showing an inbox

### A page

This Next.js server component authenticates the request, lists one page of the user's notifications and renders each `message`. `RichText` comes from `@payloadcms/richtext-lexical`, which a project with the Lexical editor already has. On a broadcast, `notification.isRead` is the signed-in user's own read state.

```tsx
// app/(frontend)/notifications/page.tsx
import config from '@payload-config'
import { RichText } from '@payloadcms/richtext-lexical/react'
import { headers } from 'next/headers'
import { getPayload } from 'payload'

export default async function NotificationsPage({ searchParams }: { searchParams: Promise<{ page?: string }> }) {
  const payload = await getPayload({ config })
  // Reads the session cookie (or an Authorization header) of the incoming request.
  const { user } = await payload.auth({ headers: await headers() })
  if (!user) return <p>Sign in to see your notifications.</p>

  const { docs, hasNextPage, page } = await payload.find({
    collection: 'notifications',
    overrideAccess: false,
    user,
    // For admins: leaves out other users' personal notifications.
    where: { or: [{ recipient: { equals: user.id } }, { audience: { equals: 'broadcast' } }] },
    sort: '-createdAt',
    depth: 0, // `recipient` as an id, not the whole user document
    limit: 20, // Payload returns 10 per page by default
    page: Number((await searchParams).page) || 1,
  })

  return (
    <>
      <ul>
        {docs.map((notification) => (
          <li key={notification.id}>
            <strong>{notification.title}</strong> {notification.isRead ? '' : '(unread)'}
            <RichText data={notification.message} />
          </li>
        ))}
      </ul>
      {hasNextPage && <a href={`?page=${(page ?? 1) + 1}`}>Older</a>}
    </>
  )
}
```

The page does not leave out channels the user opted out of. [Channel subscriptions](#channel-subscriptions) has the clause for that.

From the browser, `GET /api/notifications?sort=-createdAt&depth=0&limit=20&page=2` with the user's session returns the same kind of list, with `totalDocs`, `totalPages` and `hasNextPage` next to `docs`. For an admin's inbox, add the `where` as a query string: `&where[or][0][recipient][equals]=<user id>&where[or][1][audience][equals]=broadcast`. The collection is also in Payload's GraphQL schema (`Notifications`, `updateNotification` and so on). The plugin's own endpoints, for read state and subscriptions, are REST only.

The per-user `isRead` and `readAt` on broadcasts apply to REST, GraphQL and any Local API call that passes `user` or `req`. A Local API call without a user returns the values stored on the notification itself, which the [read endpoints](#marking-read-and-unread) do not change for a broadcast. The plugin makes one extra query for each `find` or `findByID` that returns at least one broadcast.

There is no realtime delivery. Poll the list or the unread count.

### Marking read and unread

| Request | Effect |
|---|---|
| `POST /api/notifications/:id/read` | Marks the notification read for the signed-in user |
| `DELETE /api/notifications/:id/read` | Marks it unread |

Both respond with `{ id, isRead, readAt }` and work for personal notifications and broadcasts. A repeated request returns the same `isRead`. A repeated `POST` keeps the first `readAt` on a broadcast and sets a new one on a personal notification. In the browser:

```typescript
// `credentials: 'include'` sends the session cookie that Payload set when the user logged in.
const response = await fetch(`/api/notifications/${notification.id}/read`, { method: 'POST', credentials: 'include' })
const { isRead, readAt } = await response.json()
```

| Status | When |
|---|---|
| 401 | Not signed in |
| 404 | The id does not exist, or the user cannot see that notification. For a non-admin this includes every personal notification of another user |
| 403 | An admin tries this on another user's personal notification: admins can see it, but only the recipient changes its read state. Also any signed-in user who is not a `users` document |

For a personal notification the endpoints set `isRead` and `readAt` on the notification. For a broadcast they create or delete the user's **read receipt**, a row in `notification-reads` that says one user has read one broadcast, so other users are unaffected. There is no endpoint that marks everything read.

A recipient can also `PATCH` `isRead` on their own personal notification. Any write that sets `isRead` keeps `readAt` in step: it is set to the current time when the notification becomes read, unless the same write supplies one, and cleared when it becomes unread. A `PATCH` on a broadcast by a non-admin is refused with 403.

### Unread notifications and the unread count

`where: { isRead: { equals: false } }` is not enough. The filter runs in the database against the stored flag, which says nothing about one user's state on a broadcast. Unread for a user means their unread personal notifications plus the broadcasts they have no read receipt for. The plugin has no function for this, so copy this one:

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

const { totalDocs: unreadCount } = await payload.count({
  collection: 'notifications',
  overrideAccess: false,
  user,
  where: await unreadWhere(payload, user),
})
```

Pass the same `where` to `payload.find` to list the unread notifications. The query loads one read receipt, and sends one id, for every broadcast the user has read. [Deleting old broadcasts](#deleting-old-notifications) deletes their read receipts and keeps that number down.

To give the browser a badge count, run the same count in a handler in the `endpoints` array of your Payload config: answer 401 when `req.user` is missing, call `unreadWhere(req.payload, req.user)`, and pass `req` in place of `user` to `req.payload.count`.

## Channel subscriptions

A channel is one entry of the `channels` option: `{ id, name, description? }`. Each user can opt out of a channel and back in. A user with no stored choice for a channel is subscribed to it. A notification without a channel is never filtered out by an opt-out.

An opt-out has two effects:

- Automatic web push (`webPush.autoPush`, see [Web push](#web-push)) sends nothing to a recipient who opted out of the notification's channel. If you set `webPush.findSubscriptions`, the plugin pushes to the subscriptions your function returns and does not check opt-outs.
- [`subscribedChannelsWhere`](#server-helpers) returns a `where` clause that leaves out the user's opted-out channels, for personal notifications and broadcasts.

An opt-out is a preference, not access control. The notification is still stored, an inbox query without the clause still returns it, and it shows up again when the user subscribes. To apply opt-outs to an inbox or to the unread count, combine the clauses:

```typescript
import { subscribedChannelsWhere } from '@xtr-dev/payload-notifications'

// `inboxOrUnreadWhere` is the `where` of your inbox query, or the result of `unreadWhere` above.
where: { and: [inboxOrUnreadWhere, await subscribedChannelsWhere({ payload, user })] }
```

If you deliver by other means, such as email or web push you send yourself, call [`isSubscribedToChannel`](#server-helpers) before sending.

### Subscription endpoints

All three need a signed-in user of `users` (401 without a session, 403 for a user of another auth collection) and act only on that user.

| Request | Response |
|---|---|
| `GET /api/channel-subscriptions/me` | `{ channels: [{ id, name, description?, subscribed }] }` with every configured channel |
| `POST /api/channel-subscriptions/me/:channel` | Subscribes. `{ channel, subscribed: true }` |
| `DELETE /api/channel-subscriptions/me/:channel` | Opts out. `{ channel, subscribed: false }` |

A channel id that is not configured gets 404. Admins manage other users' rows through the collection's standard API or the admin panel.

### Server helpers

All are exported from `@xtr-dev/payload-notifications`. Every helper takes one object, `{ payload, user, req? }` plus the extra arguments in the table, where `user` is a user document or an id: `await unsubscribeFromChannel({ payload, user, channel: 'marketing' })`. Pass `req` inside a hook or endpoint so the queries join the request's transaction.

The helpers do not check access. Call them from server code only, and never with a user id taken from the request body, or one user can change another's subscriptions.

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

Web push shows a system notification in the user's browser, even when your site is not open. It is off until you set `webPush.enabled: true` and supply VAPID keys, the key pair that identifies your server to the browsers' push services. [WEBPUSH.md](https://github.com/xtr-dev/payload-notifications/blob/main/WEBPUSH.md) has the setup steps, every option, the endpoints and the browser and server exports. What to know before you start:

- With `webPush` left out or `enabled: false`, there are no push endpoints, nothing is sent, and `push-subscriptions` is admin-only.
- `autoPush: true` pushes each newly created personal notification to the browsers of its `recipient`. Broadcasts are not pushed unless you supply your own subscription lookup (`webPush.findSubscriptions`).
- A failed push never fails the create. The notification is stored and the failure is logged through `payload.logger`.
- The `web-push` package is a dependency of this one, so there is nothing else to install.

## Customizing collections

`collectionOverrides` takes one function per collection (`notifications`, `notificationReads`, `channelSubscriptions`, `pushSubscriptions`). Each receives the generated `CollectionConfig` and returns the one to register. Spread the config and its `hooks`: the per-user read state, the `audience` rule and automatic web push are hooks on `notifications`, and an override that replaces `hooks` removes them. Keep the slugs, because hooks, endpoints and helpers refer to the four collections by name.

Example: add a hook that emails the recipient of a new personal notification.

```typescript
notificationsPlugin({
  channels: [{ id: 'orders', name: 'Order updates' }],
  collectionOverrides: {
    notifications: (config) => ({
      ...config,
      hooks: {
        ...config.hooks,
        afterChange: [...(config.hooks?.afterChange ?? []), emailRecipient],
      },
    }),
  },
})
```

`emailRecipient` is a hook you write. Return early unless `operation` is `'create'` and `doc.recipient` is set (a broadcast has none), check [`isSubscribedToChannel`](#server-helpers) when `doc.channel` is set, and catch the error of `req.payload.sendEmail`, because an error thrown from the hook makes the create fail.

### Recipient-editable fields

A recipient can update only `isRead` and `readAt` on their own personal notification. Every other field is admin-only for updates, including fields you add. List the fields recipients may change in `recipientEditableFields`:

```typescript
notificationsPlugin({
  channels: [{ id: 'orders', name: 'Order updates' }],
  collectionOverrides: {
    notifications: (config) => ({
      ...config,
      fields: [...config.fields, { name: 'archived', type: 'checkbox' }],
    }),
  },
  recipientEditableFields: ['archived'],
})
```

A recipient can then `PATCH /api/notifications/:id` with `{ "archived": true }`, and your inbox query can add `{ archived: { not_equals: true } }`.

- Use dots for nested fields, such as `'preferences.pinned'`. A path covers everything below it. `recipient` and `audience` cannot be listed, and a path that matches no field throws when the config is built.
- The rule is field-level `access.update`. As with any Payload field access, a change to a field the user may not update is dropped without an error and the rest of the update goes through. A listed field that has an `access.update` of its own keeps it.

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

| Collection | Fields | Access for a non-admin user |
|---|---|---|
| `notifications` | `title` (text, required), `message` (richText, required), `recipient` (relationship to `users`), `audience` (`user` or `broadcast`), `channel` (select of the channel ids), `isRead` (checkbox, default `false`), `readAt` (date) | See [Access](#access) |
| `notification-reads` | `notification`, `user`, `readAt`. Unique per notification and user | Read and delete their own receipts, and create one for themselves for a broadcast they can see. The [read endpoints](#marking-read-and-unread) do this for you |
| `channel-subscriptions` | `user`, `channel`, `subscribed`. Unique per user and channel. A row exists only once the user has made a choice | Read, create, update and delete their own rows. A row they write always gets them as its `user` |
| `push-subscriptions` | See [WEBPUSH.md](https://github.com/xtr-dev/payload-notifications/blob/main/WEBPUSH.md) | None without `webPush.enabled`. With it, create subscriptions and read, update and delete their own |

`push-subscriptions` is registered even without `webPush`, so the database schema and generated types do not depend on VAPID keys.

### Deleting users and notifications

Deleting a user through Payload also deletes their personal notifications, read receipts, channel subscriptions and push subscriptions. Deleting a notification through Payload also deletes its read receipts. Both happen in the delete's transaction where the database has transactions, so a delete by id that fails there deletes nothing. MongoDB has transactions only as a replica set, and SQLite only when the adapter is given `transactionOptions`.

A user row deleted directly in the database leaves that data behind. Postgres and SQLite then set `recipient` to null, and such a notification stays `audience: 'user'` and visible to admins only.

If you rely on the `users` collection Payload adds when you define no auth collection, the plugin attaches this clean-up of a deleted user's data when Payload starts and not in the config. Production is unaffected. A dev server that hot-reloads a changed config loses the clean-up when Payload is bundled in development (`withPayload(nextConfig, { devBundleServerPackages: true })`). With the default setting it survived reloads on Payload 3.94.2 and Next.js 16. Once it is lost, and until you restart the dev server, deleting a user leaves their notification data in place. On SQLite the delete then fails for a user who has read receipts or channel subscriptions, and a user with only personal notifications is deleted while those notifications stay, without a recipient and visible to admins only.

#### Deleting old notifications

Notifications are kept until you delete them. This removes everything older than 90 days, for example from a scheduled job:

```typescript
const cutoff = new Date(Date.now() - 90 * 24 * 60 * 60 * 1000).toISOString()
const { errors } = await payload.delete({ collection: 'notifications', where: { createdAt: { less_than: cutoff } } })
// A bulk delete does not throw for a document it could not delete. It lists it in `errors`.
if (errors.length > 0) payload.logger.error({ errors, msg: 'Some notifications were not deleted' })
```

### Exports

`@xtr-dev/payload-notifications` exports `notificationsPlugin` (also the default export), the [server helpers](#server-helpers) with `UnknownChannelError`, and `CHANNEL_SUBSCRIPTIONS_SLUG`, the string `'channel-subscriptions'`. Its types are `NotificationsPluginOptions`, `NotificationChannel` (one entry of `channels`), `NotificationAudience` (`'user' | 'broadcast'`), `ChannelSubscriptionState` (a channel with `subscribed`, as the helpers return it), `ChannelSubscriptionUser` (a user document or id, as the helpers accept it), `WebPushConfig` and `PushNotificationContent` (what `webPush.transformNotification` returns).

The `/client`, `/rsc` and `/sw.js` entry points are for web push and are listed in [WEBPUSH.md](https://github.com/xtr-dev/payload-notifications/blob/main/WEBPUSH.md#exports).

## Limits and caveats

- **No tenant scoping.** A broadcast is visible to every user of `users`.
- **No retention.** See [Deleting old notifications](#deleting-old-notifications).
- **A direct database delete of a user skips the clean-up.** See [Deleting users and notifications](#deleting-users-and-notifications).
- **`title` and `message` are not localized fields**, and channel names are plain strings.
- **Channels are stored values.** On Postgres each channel select is an enum, so adding or removing a channel needs a migration. Removing a channel does not delete the notifications and subscriptions that use it.
- **Filtering on `isRead` in a query** uses the stored flag, see [Unread notifications](#unread-notifications-and-the-unread-count).

## Upgrading

This is a 0.x package: a minor version can contain breaking changes. Read [UPGRADING.md](https://github.com/xtr-dev/payload-notifications/blob/main/UPGRADING.md) before you update. It is also in the npm package.

**Possible data exposure after upgrading to 0.2.0 or 0.3.0.** If you ran the `audience` backfill their README gave (`UPDATE notifications SET audience = 'broadcast' WHERE recipient_id IS NULL ...`), every notification without a recipient became readable by all users, including the personal notifications of deleted users. [The 0.2.0 notes](https://github.com/xtr-dev/payload-notifications/blob/main/UPGRADING.md#020) say how to review them.

## Development

`pnpm install`, then `pnpm dev` for the dev app on SQLite, `pnpm test:int` for the vitest suites and `pnpm lint`. See [dev/README.md](https://github.com/xtr-dev/payload-notifications/blob/main/dev/README.md). Issues and source: <https://github.com/xtr-dev/payload-notifications>. Changes per release: [CHANGELOG.md](https://github.com/xtr-dev/payload-notifications/blob/main/CHANGELOG.md).

## License

MIT
