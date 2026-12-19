# Quick start

1. Install the package.

   ```bash
   pnpm add @xtr-dev/payload-notifications
   ```

2. Add the plugin to your Payload config and decide who is an admin. An admin can read, create, update and delete all notification data of every user, through the API and the admin panel.

   By default an admin is a `users` document whose `role` is exactly `'admin'`. The plugin does not add the `role` field, so the config below adds it, and it lets only admins set it. It also gives `users` access rules of its own: without them, Payload lets every signed-in user read, update and delete every user. If your project already has roles of its own, leave the field out and set the [`isAdmin` option](https://github.com/xtr-dev/payload-notifications/blob/main/docs/access.md#using-a-different-admin-rule) instead.

   ```typescript
   import type { Access, FieldAccess } from 'payload'

   import { notificationsPlugin } from '@xtr-dev/payload-notifications'
   import { buildConfig } from 'payload'

   // `req.user?.role` gives no type error before `generate:types` has run (step 4).
   const adminOnly: Access = ({ req }) => req.user?.role === 'admin'
   // Field access for `role`.
   const adminOnlyField: FieldAccess = ({ req }) => req.user?.role === 'admin'
   // An admin reaches every user. Any other signed-in user reaches only their own document.
   const selfOrAdmin: Access = ({ req }) =>
     req.user?.role === 'admin' || (req.user ? { id: { equals: req.user.id } } : false)

   export default buildConfig({
     collections: [
       {
         slug: 'users',
         auth: true,
         access: { create: adminOnly, read: selfOrAdmin, update: selfOrAdmin, delete: selfOrAdmin },
         fields: [
           {
             name: 'role',
             type: 'select',
             options: ['admin', 'member'],
             defaultValue: 'member',
             required: true,
             access: { create: adminOnlyField, update: adminOnlyField },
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

   With these rules, the `users` collection allows this through the REST API, GraphQL and the admin panel:

   | | Admin | Member | Visitor (not signed in) |
   |---|---|---|---|
   | Create a user | Yes | No | No |
   | Read, update or delete a user | Every user | Only themselves | No |
   | Set `role` | Yes | No | No |

   If people sign up themselves, set `create: () => true` instead. The field access still keeps them from choosing their own `role`.

3. Make someone an admin.

   - In a new project, register the first user with `POST /api/users/first-register` and a body of `{ "email": "...", "password": "...", "role": "admin" }`. Payload creates the first user without applying access control, which is why `role` is accepted although nobody is signed in. The endpoint answers 403 once a user exists.
   - In an existing project, the `adminOnlyField` access stops everyone from setting `role` through the API until there is an admin. The Local API skips access control, so save this as `scripts/make-admin.ts` and run it once with `pnpm payload run scripts/make-admin.ts`. Change the config import if your project has no `@payload-config` alias.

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

6. Read the same inbox over REST while your app is running. Sign in as the user the script picked and send the token from the response:

   ```bash
   curl -X POST http://localhost:3000/api/users/login \
     -H 'Content-Type: application/json' -d '{"email":"you@example.com","password":"..."}'
   curl http://localhost:3000/api/notifications -H 'Authorization: JWT <token>'
   ```

   The recipient and every admin get the notification. Any other user gets an empty `docs` list. A request without a session gets 403, which is Payload's answer for a collection the caller may not read.
