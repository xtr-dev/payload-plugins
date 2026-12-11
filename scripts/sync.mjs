#!/usr/bin/env node
// Copies each plugin's README.md, docs/*.md and any extraDocs from its latest GitHub release into content/<slug>/.
// Docs are taken from the release tag, not main, so the manual always describes the version on npm.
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

async function raw(repo, tag, path, { optional = false } = {}) {
  const res = await fetch(`https://raw.githubusercontent.com/${repo}/${tag}/${path}`)
  if (optional && res.status === 404) return null
  if (!res.ok) throw new Error(`raw ${repo}@${tag}/${path}: ${res.status}`)
  return res.text()
}

for (const p of plugins) {
  const release = await api(`repos/${p.repo}/releases/latest`)
  if (!release) throw new Error(`${p.repo} has no GitHub release; publish one before adding it to plugins.json`)
  const tag = release.tag_name
  const docsDir = (await api(`repos/${p.repo}/contents/docs?ref=${tag}`)) ?? []
  const docs = docsDir.filter((f) => f.type === 'file' && f.name.endsWith('.md')).map((f) => f.path)

  const out = join(root, 'content', p.slug)
  // Start from an empty folder so pages removed upstream disappear here too.
  await rm(out, { recursive: true, force: true })
  await mkdir(out, { recursive: true })
  await writeFile(join(out, 'README.md'), await raw(p.repo, tag, 'README.md'))
  for (const path of docs) {
    await mkdir(dirname(join(out, path)), { recursive: true })
    await writeFile(join(out, path), await raw(p.repo, tag, path))
  }
  // plugins.json can list other Markdown files by path in "extraDocs" (e.g. UPGRADING.md). A file
  // missing at this tag is skipped, so a page can be listed before the release that adds it.
  for (const path of p.extraDocs ?? []) {
    const md = await raw(p.repo, tag, path, { optional: true })
    if (md === null) continue
    await mkdir(dirname(join(out, path)), { recursive: true })
    await writeFile(join(out, path), md)
    docs.push(path)
  }
  await writeFile(
    join(out, 'release.json'),
    JSON.stringify({ tag, version: tag.replace(/^v/, ''), published: release.published_at, docs }, null, 2) + '\n',
  )
  console.log(`${p.repo}@${tag}: README + ${docs.length} doc page(s)`)
}
