# Customizing collections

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

`emailRecipient` is a hook you write. It should:

- Return early unless `operation` is `'create'` and `doc.recipient` is set (a broadcast has none).
- Check [`isSubscribedToChannel`](https://github.com/xtr-dev/payload-notifications/blob/main/docs/channels.md#server-helpers) when `doc.channel` is set.
- Catch the error of `req.payload.sendEmail`, because an error thrown from the hook makes the create fail.

## Recipient-editable fields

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
