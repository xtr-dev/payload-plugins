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
- Read state per user. `isRead` on a broadcast is the requesting user's own state, not one flag shared by everyone. `POST` and `DELETE /api/notifications/:id/read` [mark a notification read or unread](https://github.com/xtr-dev/payload-notifications/blob/main/docs/inbox.md#marking-read-and-unread).
- Optional web push delivery to browsers, described in [WEBPUSH.md](https://github.com/xtr-dev/payload-notifications/blob/main/WEBPUSH.md).
- **Channels**: categories such as "orders" or "marketing" that each user can opt out of. An opt-out stops web push for that channel and gives you a query clause ([`subscribedChannelsWhere`](https://github.com/xtr-dev/payload-notifications/blob/main/docs/channels.md#server-helpers)) that leaves the channel out. It hides nothing from the inbox unless you apply that clause.

It does not include an inbox UI, an unread-count endpoint, realtime delivery or email. You render the inbox yourself and poll for new notifications. [Showing an inbox](https://github.com/xtr-dev/payload-notifications/blob/main/docs/inbox.md) has a page and the queries.

## Install

```bash
pnpm add @xtr-dev/payload-notifications
```

## Usage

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

The plugin adds four collections (`notifications`, `notification-reads`, `channel-subscriptions` and `push-subscriptions`) and the read and subscription endpoints. Run a migration on Postgres or SQLite and regenerate your types afterwards. The [quick start](https://github.com/xtr-dev/payload-notifications/blob/main/docs/getting-started.md) goes through it step by step: making someone an admin, the migration, a script that creates and reads a notification, and the same inbox over REST.

## Live demo

[Kiln](https://kiln.xtr.dev/) is a demo site for a made-up ceramics studio, built on Payload with this plugin and five other xtr-dev plugins. A signed-in member has a notification inbox in My studio and a bell with the unread count in the site header, and can switch off two of the four channels (Class reminders and Studio news) in their settings.

[/login](https://kiln.xtr.dev/login) has a demo account picker. [/showcase#notifications](https://kiln.xtr.dev/showcase#notifications) shows how it is wired, and the plugin is configured in [`src/plugins/notifications.ts`](https://github.com/xtr-dev/payload-showcase/blob/main/src/plugins/notifications.ts).

## Documentation

The full manual is at <https://plugins.xtr.dev/notifications/>. The pages are also in this repository:

- [Quick start](https://github.com/xtr-dev/payload-notifications/blob/main/docs/getting-started.md): install, admin role, migration and a first notification.
- [Access](https://github.com/xtr-dev/payload-notifications/blob/main/docs/access.md): who sees and changes what, and the `isAdmin` option.
- [Sending notifications](https://github.com/xtr-dev/payload-notifications/blob/main/docs/sending-notifications.md): personal and broadcast notifications, the `message` value, and sending from a collection hook.
- [Showing an inbox](https://github.com/xtr-dev/payload-notifications/blob/main/docs/inbox.md): an inbox page, the read endpoints, and the unread count.
- [Channel subscriptions](https://github.com/xtr-dev/payload-notifications/blob/main/docs/channels.md): opt-outs, their endpoints and the server helpers.
- [Web push](https://github.com/xtr-dev/payload-notifications/blob/main/WEBPUSH.md): setup, options, endpoints and browser exports.
- [Customizing collections](https://github.com/xtr-dev/payload-notifications/blob/main/docs/customizing-collections.md): `collectionOverrides` and recipient-editable fields.
- [Reference](https://github.com/xtr-dev/payload-notifications/blob/main/docs/reference.md): plugin options, collections, deleting data, exports, and limits.

## Works with

- [`@xtr-dev/payload-automation`](https://plugins.xtr.dev/automation/): a workflow creates or reads notifications with its create-document and read-document steps. In [Kiln](https://kiln.xtr.dev/showcase#automation) a workflow sends a member a notification when their booking is paid ([`src/seed/automation.ts`](https://github.com/xtr-dev/payload-showcase/blob/main/src/seed/automation.ts)).

All xtr-dev plugins are listed on [plugins.xtr.dev](https://plugins.xtr.dev/).

## Requirements

| | |
|---|---|
| Payload | `^3.37.0` (peer dependency). The test suite runs on 3.94.2. No older version in the range has been tried |
| React | `^18.2.0 \|\| ^19.0.0` (peer dependency). Only the web push React hook uses it |
| Node.js | `^22.23.5 \|\| ^24.22.3 \|\| >=26.13.1`. The package is ESM only |
| Database | MongoDB, Postgres and SQLite adapters. CI runs the tests on SQLite, and the upgrade from the last published version on all three. The access rules, the quick start and the [unread query](https://github.com/xtr-dev/payload-notifications/blob/main/docs/inbox.md#unread-notifications-and-the-unread-count) were also run on Postgres 16 and MongoDB 7 |
| `users` collection | Your own auth collection with that slug, or the one Payload adds when you define no auth collection at all |
| Admins | The plugin lets admins read and manage every user's notification data, so it must know who they are: a `role` field on `users` with the value `'admin'`, or your own rule in the [`isAdmin` option](https://github.com/xtr-dev/payload-notifications/blob/main/docs/access.md#using-a-different-admin-rule) |

The plugin adds no admin panel components, so `payload generate:importmap` is not needed. It needs no environment variables unless you enable web push.

## Upgrading

This is a 0.x package: a minor version can contain breaking changes. Read [UPGRADING.md](https://github.com/xtr-dev/payload-notifications/blob/main/UPGRADING.md) before you update. It is also in the npm package.

**Possible data exposure after upgrading to 0.2.0 or 0.3.0.** If you ran the `audience` backfill their README gave (`UPDATE notifications SET audience = 'broadcast' WHERE recipient_id IS NULL ...`), every notification without a recipient became readable by all users, including the personal notifications of deleted users. [The 0.2.0 notes](https://github.com/xtr-dev/payload-notifications/blob/main/UPGRADING.md#020) say how to review them.

## Development

Run `pnpm install` first. Then `pnpm dev` starts the dev app on SQLite, `pnpm test:int` runs the vitest suites and `pnpm lint` runs the linter. [dev/README.md](https://github.com/xtr-dev/payload-notifications/blob/main/dev/README.md) has the details. The source and the issue tracker are at <https://github.com/xtr-dev/payload-notifications>, and [CHANGELOG.md](https://github.com/xtr-dev/payload-notifications/blob/main/CHANGELOG.md) lists the changes per release.

## License

MIT
