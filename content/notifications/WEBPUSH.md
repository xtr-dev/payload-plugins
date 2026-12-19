# Web Push Notifications

Optional web push delivery for `@xtr-dev/payload-notifications`: browsers subscribe through the plugin's endpoints, and the plugin can push new notifications to their recipients automatically.

Web push shows a system notification in the user's browser, even when your site is not open. It is off until you set `webPush.enabled: true` and supply VAPID keys, the key pair that identifies your server to the browsers' push services. What to know before you start:

- With `webPush` left out or `enabled: false`, there are no push endpoints, nothing is sent, and `push-subscriptions` is admin-only.
- `autoPush: true` pushes each newly created personal notification to the browsers of its `recipient`. The plugin does not push broadcasts unless you supply your own subscription lookup (`webPush.findSubscriptions`).
- A failed push never fails the create. The plugin stores the notification and logs the failure through `payload.logger`.
- The `web-push` package is a dependency of this one, so there is nothing else to install.

## 1. VAPID keys

```bash
npx web-push generate-vapid-keys
```

Put both keys in your environment and keep the private key secret:

```env
VAPID_PUBLIC_KEY=...
VAPID_PRIVATE_KEY=...
NEXT_PUBLIC_VAPID_PUBLIC_KEY=... # same public key, for the browser
```

## 2. Plugin configuration

```typescript
import { notificationsPlugin } from '@xtr-dev/payload-notifications'

notificationsPlugin({
  channels: [{ id: 'default', name: 'Default' }],
  webPush: {
    enabled: true,
    autoPush: true,
    vapidPublicKey: process.env.VAPID_PUBLIC_KEY!,
    vapidPrivateKey: process.env.VAPID_PRIVATE_KEY!,
    vapidSubject: 'mailto:you@example.com',
    notificationUrl: (notification) => `/notifications/${notification.id}`,
  },
})
```

| Option | Description |
|--------|-------------|
| `vapidPublicKey`, `vapidPrivateKey`, `vapidSubject` | Required. `vapidSubject` is a `mailto:` or `https:` contact |
| `enabled` | Registers the push endpoints and allows sending. Without it nothing is sent and `push-subscriptions` is admin-only |
| `autoPush` | Sends a push when a notification is created (see [Automatic pushes](#automatic-pushes)) |
| `notificationUrl` | Where a click opens, for the default transformer. A string or `(notification) => string`; default `/` |
| `transformNotification` | `(notification) => PushNotificationContent`. Replaces the default transformer, so `notificationUrl` no longer applies |
| `findSubscriptions` | `(notification, payload) => Promise<subscription[]>`. Replaces the default recipient lookup |
| `options` | `web-push` `RequestOptions` (TTL, urgency, proxy, ...) |

The default transformer sends the title, a plain-text excerpt of the message (up to 120 characters, Lexical and Slate supported), `data: { id, notificationId, url, createdAt, trackClose: true }` and `tag: notification-<id>`. It sets no icon, badge or actions, because the package ships no images.

A custom transformer:

```typescript
transformNotification: (notification) => ({
  title: notification.title,
  body: 'You have a new notification',
  icon: '/icons/icon-192.png',
  data: { url: `/notifications/${notification.id}`, id: notification.id, trackClose: true },
  actions: [{ action: 'view', title: 'View' }, { action: 'dismiss', title: 'Dismiss' }],
}),
```

The service worker handles the `view` and `dismiss` actions. On a click it opens `data.url`. When `data.trackClose` and `data.id` are set, it reports a close to `/track`.

## Automatic pushes

With `autoPush`, the plugin pushes each newly created notification:

- **Default:** to the active subscriptions of its `recipient`. When the notification has a `channel`, a subscription that lists channels is skipped unless it lists that one. A subscription without channels receives every channel. A notification without a recipient, such as a broadcast, is **not** pushed unless you set `findSubscriptions`. A recipient who opted out of the notification's channel ([channel subscriptions](https://github.com/xtr-dev/payload-notifications/blob/main/docs/channels.md#channel-subscriptions)) gets no push, whatever their devices' `channels` say.
- **With `findSubscriptions`:** to the subscription documents it returns. The plugin does not apply channel opt-outs here. Call `isSubscribedToChannel` from the main entry in your function if they should apply.

The plugin logs failures through `payload.logger`, and a failure never fails the create. The log lines carry ids and status codes, not the title or body. When the push service answers 404 or 410 for a subscription, the plugin sets that subscription to `isActive: false`.

Example: push personal notifications to their recipient and broadcasts to every subscriber. A subscription receives the notification when its device lists the channel (or lists none) and its user has not opted out of the channel.

```typescript
import type { Where } from 'payload'

import { isSubscribedToChannel } from '@xtr-dev/payload-notifications'

findSubscriptions: async (notification, payload) => {
  const where: Where = { isActive: { equals: true } }
  if (notification.audience === 'user') where.user = { equals: notification.recipient }

  // Reads the subscriptions 100 at a time, not all of them in one query.
  const found = []
  for (let page = 1; ; page++) {
    const result = await payload.find({ collection: 'push-subscriptions', depth: 0, limit: 100, page, sort: 'id', where })
    found.push(...result.docs)
    if (!result.hasNextPage) break
  }

  const { channel } = notification
  if (!channel) return found

  // Asks once per user whether they opted out of the channel.
  const userWantsChannel = new Map<number | string, boolean>()
  const subscriptions = []
  for (const sub of found) {
    // A subscription without channels receives every channel. Filtering here
    // and not in `where` gives the same result on every database.
    if (sub.channels?.length && !sub.channels.includes(channel)) continue
    if (!userWantsChannel.has(sub.user)) {
      userWantsChannel.set(sub.user, await isSubscribedToChannel({ channel, payload, user: sub.user }))
    }
    if (userWantsChannel.get(sub.user)) subscriptions.push(sub)
  }
  return subscriptions
},
```

The create of the notification waits until the plugin has sent a push to every subscription that `findSubscriptions` returns, and it sends them all at once. For a broadcast to thousands of browsers, return `[]` for broadcasts here and send them from a job in Payload's job queue instead, in batches you choose.

For custom recipient fields (for example a `recipientEmail` added through `collectionOverrides.notifications`), look up the matching users and return their subscriptions. A notification created without a `recipient` is a broadcast that every signed-in user can read, so set `audience: 'user'` on such notifications to keep them admin-only in the API.

## 3. Service worker

The package ships a classic (non-module) service worker at `@xtr-dev/payload-notifications/sw.js`. Serve it from your site root, for example by copying it into `public/` in a build step:

```js
// scripts/copy-sw.mjs
import { copyFileSync } from 'node:fs'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
copyFileSync(require.resolve('@xtr-dev/payload-notifications/sw.js'), 'public/sw.js')
```

The same code is exported as the `serviceWorkerCode` string from `/client`. The worker shows pushes, opens `data.url` on click (focusing an open tab with that URL), and posts closes to `/api/push-notifications/track` when `data.trackClose` is set. The user's same-origin auth cookie authenticates that request.

### Icon and badge

The worker uses the `icon` and `badge` from the push payload. To set defaults for pushes without them, add query parameters to the registration URL:

```typescript
new ClientPushManager(vapidPublicKey, {
  serviceWorkerPath: '/sw.js?icon=/icons/icon-192.png&badge=/icons/badge-72.png',
})
```

## 4. Subscribing in the browser

Users must be signed in to subscribe. A subscription belongs to the user that created it, and there is one per browser.

The channel ids passed to `usePushNotifications` or `subscribe` are stored in the `channels` of that browser's subscription. A subscription with channels receives only those, and one without receives every channel. This is separate from the user's channel opt-out ([channel subscriptions](https://github.com/xtr-dev/payload-notifications/blob/main/docs/channels.md#channel-subscriptions)), which applies to all of the user's browsers and is checked first.

```tsx
'use client'
import { usePushNotifications } from '@xtr-dev/payload-notifications/client'

export function NotificationSettings() {
  const { isSupported, isSubscribed, permission, subscribe, unsubscribe } =
    usePushNotifications(process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY!, ['default'])

  if (!isSupported) return <p>Push notifications are not supported</p>
  return isSubscribed
    ? <button onClick={unsubscribe}>Disable notifications</button>
    : <button disabled={permission === 'denied'} onClick={subscribe}>Enable notifications</button>
}
```

Without React, use `ClientPushManager` directly:

```typescript
import { ClientPushManager } from '@xtr-dev/payload-notifications/client'

const push = new ClientPushManager(vapidPublicKey, {
  serviceWorkerPath: '/sw.js', // default
  apiEndpoint: '/api/push-notifications', // default
})
await push.subscribe(['default']) // channel ids from the plugin config; [] for every channel
await push.isSubscribed()
await push.unsubscribe()
```

The public key is also available from `GET /api/push-notifications/vapid-public-key`.

## Sending from server code

```typescript
import { WebPushManager } from '@xtr-dev/payload-notifications/rsc'

const push = new WebPushManager(webPushConfig, payload)
await push.sendToRecipient(userId, 'Order shipped', 'Your order #12345 is on its way', {
  channel: 'orders',
  data: { url: '/orders/12345' },
})
```

`sendToRecipient` returns one `{ success, error? }` per subscription. `sendToUser` is a deprecated alias.

## Endpoints

The plugin registers these endpoints only when `webPush.enabled` is true. There is no HTTP endpoint for sending pushes. Where auth is required, a request without a session gets 401, and a signed-in user who is not a document of the `users` collection gets 403.

| Endpoint | Auth | Body |
|----------|------|------|
| `POST /api/push-notifications/subscribe` | required | `{ subscription, userAgent, channels }`. 403 if the endpoint belongs to another user |
| `POST /api/push-notifications/unsubscribe` | required | `{ endpoint }`; marks the user's own matching subscription inactive |
| `GET /api/push-notifications/vapid-public-key` | none | answers `{ publicKey }` |
| `POST /api/push-notifications/track` | required | `{ action, notificationId?, timestamp? }`; validated and logged, 400 on invalid input |

## Exports

| Path | Exports |
|------|---------|
| `@xtr-dev/payload-notifications/client` | Browser code: `ClientPushManager`, the React hook `usePushNotifications`, `serviceWorkerCode` and the type `PushSubscriptionData` |
| `@xtr-dev/payload-notifications/rsc` | Server-only code. Despite the name it contains no React components. `WebPushManager` sends pushes from your own code. Types: `WebPushConfig`, `NotificationsPluginOptions`, and `PushSubscription`, which is the browser's `{ endpoint, keys }` object and not the generated collection type of the same name |
| `@xtr-dev/payload-notifications/sw.js` | The service worker file, ready to serve |

The main entry exports the types `WebPushConfig` and `PushNotificationContent` (what `transformNotification` returns).
