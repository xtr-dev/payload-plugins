#!/usr/bin/env node
// Copies each plugin's README.md, docs/*.md and any extraDocs from its latest GitHub release into content/<slug>/.
// Docs are taken from the release tag, so the manual describes the version on npm. Documentation-only
// commits never cause a release, though, so when every file changed on the default branch since the
// tag is documentation or repo housekeeping (see isNonCode), the docs come from that branch's head.
// Set GITHUB_TOKEN to raise the API rate limit (the GitHub Actions token is enough).
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'

const root = new URL('..', import.meta.url).pathname
const plugins = JSON.parse(await readFile(join(root, 'plugins.json'), 'utf8'))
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

// Importing this file (as the test does) must not run the sync.
if (import.meta.url === `file://${process.argv[1]}`) for (const p of plugins) {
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
