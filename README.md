# xtr-dev Payload CMS plugins

The combined manual for the xtr-dev [Payload CMS](https://payloadcms.com) plugins, published at
https://plugins.xtr.dev/.

| Plugin | Package |
|---|---|
| Automation | [`@xtr-dev/payload-automation`](https://github.com/xtr-dev/payload-automation) |
| Billing | [`@xtr-dev/payload-billing`](https://github.com/xtr-dev/payload-billing) |
| eCommerce | [`@xtr-dev/payload-ecommerce`](https://github.com/xtr-dev/payload-ecommerce) |
| Mailing | [`@xtr-dev/payload-mailing`](https://github.com/xtr-dev/payload-mailing) |
| Notifications | [`@xtr-dev/payload-notifications`](https://github.com/xtr-dev/payload-notifications) |
| Feature flags | [`@xtr-dev/payload-feature-flags`](https://github.com/xtr-dev/payload-feature-flags) |
| Transactions | [`@xtr-dev/payload-tx`](https://github.com/xtr-dev/payload-tx) |

## How the docs stay in sync

Each plugin repo stays the source of truth for its own documentation. Don't edit `content/` here,
because the next sync overwrites it.

1. `npm run sync` reads each plugin's latest GitHub release and copies `README.md`, every
   `docs/*.md` and any `extraDocs` listed in `plugins.json` (skipped while missing at the tag) from that tag into `content/<slug>/`.
   The manual therefore matches the version on npm. One exception: documentation-only commits
   (`docs:`) never cause a release, so when no file changed on `main` since the tag ships in the
   npm package, the docs come from `main` instead. These files do not ship:
   - Markdown files, `docs/`, `.github/`, `.claude/`, `LICENSE` and `.gitignore`.
   - Outside `src/`: `upgrade-test/`, `tests/`, `test/`, `dev/` and `__tests__/` at any depth,
     `*.test.*` and `*.spec.*` files, `vitest*.config.*`, `playwright*.config.*` and `knip*`.

   A change to anything else, such as `package.json`, `pnpm-lock.yaml` or a file under `src/`,
   keeps the docs on the tag until the next release. `isNonCode` in `scripts/sync.mjs` holds the
   rule, and `npm test` checks it.
2. `npm run build` renders `content/` into a static site in `dist/`. Links between synced pages
   stay on the site. So do absolute `github.com/<repo>/blob/<ref>/` links to a synced page, which the READMEs use so they also work on npmjs.com. Other relative links go to the file on GitHub at the release tag.
3. `.github/workflows/sync.yml` runs both steps every hour, commits changes to `content/` and
   deploys `dist/` to GitHub Pages.

To publish a release's docs right away instead of within the hour, have the plugin's release
workflow send a dispatch (needs a token with `contents: write` on this repo):

```sh
gh api repos/xtr-dev/payload-plugins/dispatches -f event_type=plugin-released
```

## Adding a plugin

Add an entry to `plugins.json` (`slug`, `repo`, `package`, `title`, `color`, `icon` (SVG path data on a 24-unit grid, drawn with an even-odd fill), `summary`, and
optionally `extraDocs`). The plugin needs at least one GitHub release. Then run
`npm run sync && npm run build`.

## Local preview

```sh
npm ci
npm run sync   # optional: set GITHUB_TOKEN to avoid the API rate limit
npm run dev    # builds and serves dist/
```
