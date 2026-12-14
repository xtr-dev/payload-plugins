# Showing an inbox

## A page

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

The page does not leave out channels the user opted out of. [Channel subscriptions](https://github.com/xtr-dev/payload-notifications/blob/main/docs/channels.md#channel-subscriptions) has the clause for that.

From the browser, `GET /api/notifications?sort=-createdAt&depth=0&limit=20&page=2` with the user's session returns the same kind of list, with `totalDocs`, `totalPages` and `hasNextPage` next to `docs`. For an admin's inbox, add the `where` as a query string: `&where[or][0][recipient][equals]=<user id>&where[or][1][audience][equals]=broadcast`. The collection is also in Payload's GraphQL schema (`Notifications`, `updateNotification` and so on). The plugin's own endpoints, for read state and subscriptions, are REST only.

The per-user `isRead` and `readAt` on broadcasts apply to REST, GraphQL and any Local API call that passes `user` or `req`. A Local API call without a user returns the values stored on the notification itself, which the [read endpoints](#marking-read-and-unread) do not change for a broadcast. The plugin makes one extra query for each `find` or `findByID` that returns at least one broadcast.

There is no realtime delivery. Poll the list or the unread count.

## Marking read and unread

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

A recipient can also `PATCH` `isRead` on their own personal notification. Any write that sets `isRead` keeps `readAt` in step. The plugin sets `readAt` to the current time when the notification becomes read, unless the same write supplies a value, and clears it when the notification becomes unread. A non-admin who sends a `PATCH` on a broadcast gets 403.

## Unread notifications and the unread count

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

Pass the same `where` to `payload.find` to list the unread notifications. The query loads one read receipt, and sends one id, for every broadcast the user has read. [Deleting old broadcasts](https://github.com/xtr-dev/payload-notifications/blob/main/docs/reference.md#deleting-old-notifications) deletes their read receipts and keeps that number down.

To give the browser a badge count, run the same count in a handler in the `endpoints` array of your Payload config. The handler:

1. Answers 401 when `req.user` is missing.
2. Calls `unreadWhere(req.payload, req.user)`.
3. Passes `req` in place of `user` to `req.payload.count`.
