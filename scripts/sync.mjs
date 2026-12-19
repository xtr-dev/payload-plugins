#!/usr/bin/env node
// Copies each plugin's README.md, docs/*.md and any extraDocs from its latest GitHub release into content/<slug>/.
// Docs are taken from the release tag, so the manual describes the version on npm. Documentation-only
// commits never cause a release, though, so when every file changed on the default branch since the
// tag is documentation or repo housekeeping (see isNonCode), the docs come from that branch's head.
// It also copies the single pages listed in guides.json, such as the Kiln walk-through, from repos
// that are not plugins; see syncGuide.
// Set GITHUB_TOKEN to raise the API rate limit (the GitHub Actions token is enough).
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'

const root = new URL('..', import.meta.url).pathname
const plugins = JSON.parse(await readFile(join(root, 'plugins.json'), 'utf8'))
const guides = JSON.parse(await readFile(join(root, 'guides.json'), 'utf8'))
const headers = { Accept: 'application/vnd.github+json', 'User-Agent': 'payload-plugins-docs-sync' }
if (process.env.GITHUB_TOKEN) headers.Authorization = `Bearer ${process.env.GITHUB_TOKEN}`

async function api(path) {
  const res = await fetch(`https://api.github.com/${path}`, { headers })
  if (res.status === 404) return null
  if (!res.ok) throw new Error(`GitHub ${path}: ${res.status} ${await res.text()}`)
  return res.json()
}

async function raw(repo, ref, path, { optional = false } = {}) {
  const res = await fetch(`https://raw.githubusercontent.com/${repo}/${ref}/${path}`)
  if (optional && res.status === 404) return null
  if (!res.ok) throw new Error(`raw ${repo}@${ref}/${path}: ${res.status}`)
  return res.text()
}

// Paths whose changes cannot alter what the npm package does. Every plugin publishes only dist/ and a
// few top-level Markdown files (the "files" field in its package.json), so docs, CI, tests, test and
// lint config, and agent notes are not in the package.
const DOCS_ONLY = /(\.md$|^docs\/|^\.github\/|^\.claude\/|^LICENSE$|^\.gitignore$)/
// Test and tooling paths, matched outside src/ only: tsc can compile a test file under src/ into dist/.
const NON_CODE = new RegExp(
  [
    '(^|/)(upgrade-test|tests|test|dev|__tests__)/',
    '\\.(test|spec)\\.[^/]+$',
    '(^|/)(vitest|playwright)[^/]*\\.config\\.[^/]+$',
    '(^|/)knip[^/]*$',
  ].join('|'),
)

/** True when a change to this repo path cannot change the published npm package. */
export function isNonCode(path) {
  return DOCS_ONLY.test(path) || (!path.startsWith('src/') && NON_CODE.test(path))
}

/** The commit to read docs from: the default branch's head if only docs changed since the tag, else the tag. */
async function docsRef(repo, tag) {
  const info = await api(`repos/${repo}`)
  const cmp = await api(`repos/${repo}/compare/${tag}...${info.default_branch}`)
  if (!cmp || cmp.ahead_by === 0) return tag
  // The compare API lists at most 300 files; with more, play safe and stay on the tag.
  if (cmp.files.length >= 300 || !cmp.files.every((f) => isNonCode(f.filename))) return tag
  return cmp.commits.at(-1).sha
}

/**
 * The highest vX.Y.Z tag among `names`, or null when there is none. Repos without GitHub releases,
 * such as payload-showcase, are versioned by tags only, and the tags API does not sort by version.
 */
export function latestVersionTag(names) {
  const versions = names
    .map((name) => ({ name, parts: /^v(\d+)\.(\d+)\.(\d+)$/.exec(name)?.slice(1).map(Number) }))
    .filter((t) => t.parts)
  versions.sort((a, b) => a.parts[0] - b.parts[0] || a.parts[1] - b.parts[1] || a.parts[2] - b.parts[2])
  return versions.at(-1)?.name ?? null
}

/**
 * Copies one guide page (an entry of guides.json) to content/guides/<slug>.md, with its source in
 * <slug>.json. The page comes from the repo's latest vX.Y.Z tag, or from the default branch under the
 * same documentation-only rule as the plugins. When the page is not at that commit, for example
 * before the first tag that has it, the guide is skipped and whatever an earlier sync wrote stays.
 */
async function syncGuide(g) {
  const tags = (await api(`repos/${g.repo}/tags?per_page=100`)) ?? []
  const tag = latestVersionTag(tags.map((t) => t.name))
  if (!tag) return console.log(`${g.repo}: no vX.Y.Z tag, guide ${g.slug} skipped`)
  const ref = await docsRef(g.repo, tag)
  const md = await raw(g.repo, ref, g.path, { optional: true })
  if (md === null) return console.log(`${g.repo}@${ref.slice(0, 7)}: no ${g.path} yet, guide ${g.slug} left as it was`)
  const out = join(root, 'content', 'guides')
  await mkdir(out, { recursive: true })
  await writeFile(join(out, `${g.slug}.md`), md)
  await writeFile(join(out, `${g.slug}.json`), JSON.stringify({ repo: g.repo, path: g.path, tag, ref }, null, 2) + '\n')
  console.log(`${g.repo}@${tag}${ref === tag ? '' : ` + docs at ${ref.slice(0, 7)}`}: guide ${g.slug}`)
}

// Importing this file (as the test does) must not run the sync.
const isMain = import.meta.url === `file://${process.argv[1]}`
if (isMain) for (const g of guides) await syncGuide(g)
if (isMain) for (const p of plugins) {
  const release = await api(`repos/${p.repo}/releases/latest`)
  if (!release) throw new Error(`${p.repo} has no GitHub release; publish one before adding it to plugins.json`)
  const tag = release.tag_name
  const ref = await docsRef(p.repo, tag)
  const docsDir = (await api(`repos/${p.repo}/contents/docs?ref=${ref}`)) ?? []
  const docs = docsDir.filter((f) => f.type === 'file' && f.name.endsWith('.md')).map((f) => f.path)

  const out = join(root, 'content', p.slug)
  // Start from an empty folder so pages removed upstream disappear here too.
  await rm(out, { recursive: true, force: true })
  await mkdir(out, { recursive: true })
  await writeFile(join(out, 'README.md'), await raw(p.repo, ref, 'README.md'))
  for (const path of docs) {
    await mkdir(dirname(join(out, path)), { recursive: true })
    await writeFile(join(out, path), await raw(p.repo, ref, path))
  }
  // plugins.json can list other Markdown files by path in "extraDocs" (e.g. UPGRADING.md). A file
  // missing at this tag is skipped, so a page can be listed before the release that adds it.
  for (const path of p.extraDocs ?? []) {
    const md = await raw(p.repo, ref, path, { optional: true })
    if (md === null) continue
    await mkdir(dirname(join(out, path)), { recursive: true })
    await writeFile(join(out, path), md)
    docs.push(path)
  }
  await writeFile(
    join(out, 'release.json'),
    JSON.stringify({ tag, ref, version: tag.replace(/^v/, ''), published: release.published_at, docs }, null, 2) + '\n',
  )
  console.log(`${p.repo}@${tag}${ref === tag ? '' : ` + docs at ${ref.slice(0, 7)}`}: README + ${docs.length} doc page(s)`)
}
