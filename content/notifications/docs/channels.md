# Channel subscriptions

A channel is one entry of the `channels` option: `{ id, name, description? }`. Each user can opt out of a channel and back in. A user with no stored choice for a channel is subscribed to it. A notification without a channel is never filtered out by an opt-out.

An opt-out has two effects:

- Automatic web push (`webPush.autoPush`, see [Web push](https://github.com/xtr-dev/payload-notifications/blob/main/WEBPUSH.md)) sends nothing to a recipient who opted out of the notification's channel. If you set `webPush.findSubscriptions`, the plugin pushes to the subscriptions your function returns and does not check opt-outs.
- [`subscribedChannelsWhere`](#server-helpers) returns a `where` clause that leaves out the user's opted-out channels, for personal notifications and broadcasts.

An opt-out is a preference, not access control. The notification is still stored, an inbox query without the clause still returns it, and it shows up again when the user subscribes. To apply opt-outs to an inbox or to the unread count, combine the clauses. `unreadWhere` is the function from [Unread notifications and the unread count](https://github.com/xtr-dev/payload-notifications/blob/main/docs/inbox.md#unread-notifications-and-the-unread-count) on the inbox page:

```typescript
import { subscribedChannelsWhere } from '@xtr-dev/payload-notifications'

// `inboxOrUnreadWhere` is the `where` of your inbox query, or the result of `unreadWhere` above.
where: { and: [inboxOrUnreadWhere, await subscribedChannelsWhere({ payload, user })] }
```

If you deliver by other means, such as email or web push you send yourself, call [`isSubscribedToChannel`](#server-helpers) before sending.

## Subscription endpoints

All three need a signed-in user of `users` (401 without a session, 403 for a user of another auth collection) and act only on that user.

| Request | Response |
|---|---|
| `GET /api/channel-subscriptions/me` | `{ channels: [{ id, name, description?, subscribed }] }` with every configured channel |
| `POST /api/channel-subscriptions/me/:channel` | Subscribes. `{ channel, subscribed: true }` |
| `DELETE /api/channel-subscriptions/me/:channel` | Opts out. `{ channel, subscribed: false }` |

A request for a channel id that is not configured gets 404. Admins manage other users' rows through the collection's standard API or the admin panel.

## Server helpers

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
