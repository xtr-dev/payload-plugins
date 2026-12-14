# Sending notifications

Create notifications from server code with the Local API, which skips access control by default. Admins can also create them through REST, GraphQL or the admin panel.

<p align="center"><img src="https://raw.githubusercontent.com/xtr-dev/payload-notifications/main/.github/assets/screenshots/admin-compose-notification.png" width="820" alt="The admin panel form for a new notification, with a title, a two-paragraph message, customer@example.com as recipient and the Order Updates channel; the Audience field is left empty."></p>

Who can see a notification depends on its `audience`:

| `data` on create | Result |
|---|---|
| `recipient` set | `audience: 'user'`. Visible to the recipient and admins |
| no `recipient` | `audience: 'broadcast'`. Visible to every user of `users`, including users created later |
| no `recipient`, `audience: 'user'` | Visible to admins only. An `audience` you pass is kept, so the missing recipient does not make this a broadcast |
| `recipient` set, `audience: 'broadcast'` | Rejected with a `ValidationError` (HTTP 400): "A broadcast cannot have a recipient." |

The plugin derives `audience` from the recipient only on create, and only when you leave `audience` out. It does not change when the recipient is removed later.

- **Several users, but not all.** There is no audience for a list or a segment. Create one personal notification per user.
- **New users and old broadcasts.** A user who signs up today sees every broadcast ever sent, and all of them count as unread. The [unread query](https://github.com/xtr-dev/payload-notifications/blob/main/docs/inbox.md#unread-notifications-and-the-unread-count) shows how to leave out broadcasts from before the user existed. Delete broadcasts you no longer want anyone to see.
- **`message`** is a rich text field that uses the `editor` of your Payload config. A string is rejected with a `ValidationError`.
  - With Lexical, build the value with a function like `textMessage` from the [quick start](https://github.com/xtr-dev/payload-notifications/blob/main/docs/getting-started.md#quick-start). The generated `Notification` type requires `version` on every node and `direction`, `format`, `indent` and `version` on the root.
  - With another editor, pass that editor's value (for Slate an array of nodes such as `[{ children: [{ text: 'On its way.' }] }]`) and render it with that editor's tools instead of the Lexical `RichText` component that the page under [Showing an inbox](https://github.com/xtr-dev/payload-notifications/blob/main/docs/inbox.md#a-page) uses.
- **`channel`** is optional. A value that is not a configured channel id is rejected with a `ValidationError`.
- **Links.** The collection has no link or URL field. Add one through [`collectionOverrides`](https://github.com/xtr-dev/payload-notifications/blob/main/docs/customizing-collections.md#customizing-collections).

## From a collection hook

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

With `req`, the notification rolls back with the order where the database has transactions: when a later hook throws, neither is stored. This was run on SQLite with `transactionOptions`. On SQLite without it there are no transactions, and both the order and the notification stay. If [web push](https://github.com/xtr-dev/payload-notifications/blob/main/WEBPUSH.md) is enabled with `autoPush`, the push for the notification has already been sent by then and is not taken back.
