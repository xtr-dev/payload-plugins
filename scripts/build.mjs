#!/usr/bin/env node
// Renders content/ (written by sync.mjs) into a static site in dist/.
// Every link inside the site is relative, so dist/ works under any base path
// (GitHub Pages project path, a subfolder of xtr.dev, or a domain of its own).
import { execFileSync } from 'node:child_process'
import { provenance, indexPage } from './site-data.mjs'
import { access, cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { basename, join, posix } from 'node:path'
import { Marked } from 'marked'
import { createHighlighter } from 'shiki'

// Code blocks are highlighted at build time, so the pages ship no highlighting JavaScript.
const langs = ['typescript', 'tsx', 'javascript', 'json', 'bash', 'sql', 'dotenv']
const alias = { ts: 'typescript', js: 'javascript', sh: 'bash', shell: 'bash', env: 'dotenv' }
const highlighter = await createHighlighter({ themes: ['github-dark-default'], langs })

const root = new URL('..', import.meta.url).pathname
const dist = join(root, 'dist')
const plugins = JSON.parse(await readFile(join(root, 'plugins.json'), 'utf8'))
const guides = JSON.parse(await readFile(join(root, 'guides.json'), 'utf8'))

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])

/** Output file name for a synced Markdown path: README.md becomes the plugin's index page. */
const pageFile = (mdPath) => (mdPath === 'README.md' ? 'index.html' : basename(mdPath, '.md').toLowerCase() + '.html')

/** Heading anchors follow GitHub's rules, so #fragment links written for GitHub keep working here. */
function slugger() {
  const seen = new Map()
  return (text) => {
    const base = text.toLowerCase().trim().replace(/<[^>]+>/g, '').replace(/[^\p{L}\p{N}\s_-]/gu, '').replace(/\s/g, '-')
    const n = seen.get(base) ?? 0
    seen.set(base, n + 1)
    return n ? `${base}-${n}` : base
  }
}

/**
 * Points a link from a synced page at the right target: another synced page of the same plugin
 * becomes a site-relative link, and any other relative path goes to the file on GitHub at the
 * commit the docs were synced from (raw.githubusercontent.com for images, so they render).
 */
function rewriteHref(href, { plugin, release, mdPath, image }) {
  // READMEs link to their docs with absolute GitHub URLs (relative links break on npmjs.com).
  // A link to this plugin's own repo, at any branch or tag, is treated as a repo-root path.
  const own = `https://github.com/${plugin.repo}/blob/`
  if (!image && href?.startsWith(own)) {
    const [, ...rest] = href.slice(own.length).split('/')
    const [path, hash] = rest.join('/').split('#')
    if (path === 'README.md' || release.docs.includes(path)) return pageFile(path) + (hash ? `#${hash}` : '')
  }
  if (!href || /^[a-z][a-z0-9+.-]*:/i.test(href) || href.startsWith('#') || href.startsWith('//')) return href
  const [path, hash] = href.split('#')
  const target = posix.normalize(posix.join(posix.dirname(mdPath), path)).replace(/^\.\//, '')
  const frag = hash ? `#${hash}` : ''
  if (!image && (target === 'README.md' || release.docs.includes(target))) return pageFile(target) + frag
  if (image) return `https://raw.githubusercontent.com/${plugin.repo}/${release.ref ?? release.tag}/${target}`
  return `https://github.com/${plugin.repo}/blob/${release.ref ?? release.tag}/${target}${frag}`
}

/** Renders one Markdown file; returns its HTML, its title (first h1) and its h2 headings for the table of contents. */
function render(md, ctx) {
  const slug = slugger()
  const toc = []
  const headings = []
  const terms = []
  let title = null
  const marked = new Marked({ gfm: true })
  marked.use({
    walkTokens(token) {
      if (token.type === 'codespan') terms.push(token.text)
      if (token.type === 'link') token.href = rewriteHref(token.href, ctx)
      if (token.type === 'image') token.href = rewriteHref(token.href, { ...ctx, image: true })
    },
    renderer: {
      code({ text, lang }) {
        const name = alias[lang] ?? lang
        if (!langs.includes(name)) return false // falls back to marked's plain <pre><code>
        return highlighter.codeToHtml(text, { lang: name, theme: 'github-dark-default' })
      },
      // GitHub alerts: a blockquote whose first line is [!NOTE], [!TIP], [!IMPORTANT], [!WARNING]
      // or [!CAUTION] becomes a coloured callout titled with that word, as GitHub shows it.
      blockquote({ tokens }) {
        const body = this.parser.parse(tokens)
        const m = body.match(/^<p>\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\]\s*/)
        if (!m) return `<blockquote>\n${body}</blockquote>\n`
        const kind = m[1].toLowerCase()
        const rest = ('<p>' + body.slice(m[0].length)).replace(/^<p><\/p>\s*/, '')
        return `<div class="alert alert-${kind}"><p class="alert-title">${kind[0].toUpperCase() + kind.slice(1)}</p>\n${rest}</div>\n`
      },
      heading({ tokens, depth, text }) {
        const inner = this.parser.parseInline(tokens)
        const id = slug(text)
        // Plain heading text from the Markdown tokens, not from the rendered HTML: the HTML has
        // entities such as &#39; that esc() would escape a second time in the sidebar and title.
        const plain = tokens.map((t) => t.text ?? '').join('').replace(/<[^>]+>/g, '')
        headings.push({ id, text: plain })
        if (depth === 1 && !title) title = plain
        if (depth === 2) toc.push({ id, text: plain })
        return `<h${depth} id="${id}"><a class="anchor" href="#${id}" aria-label="Link to section: ${esc(plain)}">#</a>${inner}</h${depth}>\n`
      },
    },
  })
  return { html: marked.parse(md), title, toc, headings, terms }
}

/** The plugin's solid icon as inline SVG; it takes its colour from CSS `color`. */
const icon = (plugin, size, cls = 'icon') =>
  `<svg class="${cls}" width="${size}" height="${size}" viewBox="0 0 24 24" fill="currentColor" fill-rule="evenodd" aria-hidden="true">${plugin.icon.map((d) => `<path d="${d}"/>`).join('')}</svg>`

/** A data-URI favicon of the plugin's icon in its colour, so browser tabs tell the manuals apart. */
const favicon = (plugin) =>
  'data:image/svg+xml,' +
  encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="${plugin.color}" fill-rule="evenodd">${plugin.icon.map((d) => `<path d="${d}"/>`).join('')}</svg>`)

function layout({ title, description, depth, nav, body, plugin }) {
  const up = '../'.repeat(depth)
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)}</title>
<meta name="description" content="${esc(description)}">
<meta name="color-scheme" content="dark">
<meta name="theme-color" content="#000000">
${plugin ? `<link rel="icon" href="${favicon(plugin)}" type="image/svg+xml">` : `<link rel="icon" href="${up}assets/favicon.ico" sizes="48x48">
<link rel="icon" href="${up}assets/favicon.svg" type="image/svg+xml">`}
<link rel="stylesheet" href="${up}assets/site.css">
<script>try{if(localStorage.getItem('side')==='closed')document.documentElement.classList.add('side-closed')}catch{}</script>
</head>
<body>
<a class="skip" href="#main-content">Skip to content</a>
<div class="shell">
  <aside class="side" aria-label="Plugins">
    <div class="top">
      <a class="brand" href="${up}index.html" aria-label="All plugins" title="All plugins"><span class="px" aria-hidden="true"></span></a>
      <a class="demo" href="https://kiln.xtr.dev/" target="_blank" rel="noopener">Live demo: Kiln ↗</a>
      <button class="side-toggle" type="button" aria-controls="side-body" aria-expanded="true" aria-label="Hide the menu"><span aria-hidden="true"></span></button>
    </div>
    <div class="side-body" id="side-body">
      <nav aria-label="Plugins">${nav}</nav>
      <p class="out"><a href="https://xtr.dev/">xtr.dev</a><a href="https://github.com/xtr-dev">GitHub</a></p>
    </div>
  </aside>
  <main class="doc" id="main-content" tabindex="-1">
<div class="search" hidden data-index="${up}search.json">
<label for="search-input">Search docs</label>
<input id="search-input" type="search" role="combobox" aria-autocomplete="list" aria-controls="search-results" aria-expanded="false" autocomplete="off" placeholder="Search docs (/)" >
<ul id="search-results" role="listbox" hidden></ul>
<p class="search-count" role="status" aria-live="polite"></p>
</div>${body}</main>
</div>
<script src="${up}assets/search.js" defer></script>
<script src="${up}assets/toc.js" defer></script>
<script src="${up}assets/side.js" defer></script>
</body>
</html>
`
}

function sideNav(current, pages, toc, depth) {
  const up = '../'.repeat(depth)
  return `<ul>${plugins
    .map((p) => {
      const open = current && p.slug === current.plugin.slug
      const sub = open
        ? `<ul class="pages">${pages
            .map((pg) => {
              const here = pg.file === current.file
              const heads = here && toc.length ? `<details class="section-list" open><summary>On this page</summary><ul class="toc">${toc.map((h) => `<li><a href="#${h.id}">${esc(h.text)}</a></li>`).join('')}</ul></details>` : ''
              return `<li${here ? ' class="here"' : ''}><a href="${pg.file}"${here ? ' aria-current="page"' : ''}>${esc(pg.label)}</a>${heads}</li>`
            })
            .join('')}</ul>`
        : ''
      return `<li style="--c:${p.color}"${open ? ' class="open"' : ''}><a class="plug" href="${up}${p.slug}/index.html">${icon(p, 16)}${esc(p.title)}</a>${sub}</li>`
    })
    .join('')}</ul>`
}

await rm(dist, { recursive: true, force: true })
await mkdir(join(dist, 'assets'), { recursive: true })
await cp(join(root, 'assets'), join(dist, 'assets'), { recursive: true })

// SOURCE_DATE_EPOCH allows reproducible deployment timestamps; otherwise use the checkout date.
const built = new Date(Number(process.env.SOURCE_DATE_EPOCH ?? execFileSync('git', ['log', '-1', '--format=%ct'], { encoding: 'utf8' }).trim()) * 1000).toISOString()
const searchIndex = []
const overview = []
for (const plugin of plugins) {
  const dir = join(root, 'content', plugin.slug)
  const release = JSON.parse(await readFile(join(dir, 'release.json'), 'utf8'))
  const sources = ['README.md', ...release.docs]
  const rendered = []
  for (const mdPath of sources) {
    const md = await readFile(join(dir, mdPath), 'utf8')
    const r = render(md, { plugin, release, mdPath })
    rendered.push({ mdPath, file: pageFile(mdPath), label: mdPath === 'README.md' ? 'Guide' : r.title ?? basename(mdPath, '.md'), ...r })
  }
  await mkdir(join(dist, plugin.slug), { recursive: true })
  for (const page of rendered) {
    searchIndex.push(indexPage(plugin, page))
    // The READMEs open with their own icon, title and badges, so the site adds only one compact
    // line of package facts and links above each page instead of a second header.
    const head = `<p class="plugbar" style="--c:${plugin.color}"><span>${esc(plugin.package)} · v${esc(release.version)}</span><span class="provenance">${(release.ref ?? release.tag) === release.tag ? esc(provenance(release)) : `<a href="https://github.com/${plugin.repo}/commit/${release.ref}">${esc(provenance(release))}</a>`} · updated ${built.slice(0, 10)}</span><a href="https://www.npmjs.com/package/${plugin.package}">npm</a><a href="https://github.com/${plugin.repo}/blob/${release.tag}/CHANGELOG.md">Changelog</a><a href="https://github.com/${plugin.repo}/blob/${release.ref ?? release.tag}/${page.mdPath}" aria-label="This page on GitHub" title="This page on GitHub"><svg class="gh" width="16" height="16" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.013 8.013 0 0016 8c0-4.42-3.58-8-8-8z"/></svg></a></p>`
    await writeFile(
      join(dist, plugin.slug, page.file),
      layout({
        title: `${page.title ?? plugin.title} · ${plugin.package}`,
        description: plugin.summary,
        depth: 1,
        nav: sideNav({ plugin, file: page.file }, rendered, page.toc, 1),
        body: head + page.html,
        plugin,
      }),
    )
  }
  overview.push({ plugin, release })
}

// Guides (guides.json) are single pages from other repos, rendered at the site root. A guide that
// sync.mjs has not written yet is left out, with its link on the homepage.
const guideLinks = []
const guideStatus = {}
for (const guide of guides) {
  const md = join(root, 'content', 'guides', `${guide.slug}.md`)
  if (!(await access(md).then(() => true, () => false))) continue
  const source = JSON.parse(await readFile(join(root, 'content', 'guides', `${guide.slug}.json`), 'utf8'))
  // rewriteHref sends relative links to the file on GitHub at the synced commit.
  const r = render(await readFile(md, 'utf8'), { plugin: { repo: source.repo }, release: { ...source, docs: [] }, mdPath: source.path })
  const from = source.ref === source.tag ? `from ${source.tag}` : `from main @${source.ref.slice(0, 7)}`
  const head = `<p class="plugbar" style="--c:#ffffff"><span>${esc(source.repo)} · ${esc(from)}</span><a href="https://github.com/${source.repo}/blob/${source.ref}/${source.path}">This page on GitHub</a></p>`
  const file = `${guide.slug}.html`
  await writeFile(join(dist, file), layout({ title: `${r.title ?? guide.title} · xtr.dev`, description: guide.summary, depth: 0, nav: sideNav(null, [], [], 0), body: head + r.html }))
  searchIndex.push({ plugin: 'Guide', title: r.title ?? guide.title, url: file, headings: r.headings, terms: [...new Set(r.terms)].sort() })
  guideLinks.push(`<li><a href="${file}">${esc(guide.title)}</a>: ${esc(guide.summary)}</li>`)
  guideStatus[guide.slug] = { repo: source.repo, tag: source.tag, ref: source.ref, docsFrom: source.ref === source.tag ? 'release' : 'main' }
}

const cards = overview
  .map(
    ({ plugin, release }) => `<a class="card" href="${plugin.slug}/index.html" style="--c:${plugin.color}">
  ${icon(plugin, 22)}
  <span class="name">${esc(plugin.title)}</span>
  <span class="ver">v${esc(release.version)}</span>
  <span class="pkg">${esc(plugin.package)}</span>
  <span class="sum">${esc(plugin.summary)}</span>
</a>`,
  )
  .join('\n')

await writeFile(
  join(dist, 'index.html'),
  layout({
    title: 'Payload CMS plugins · xtr.dev',
    description: 'Manuals for the open-source Payload CMS plugins by xtr.dev, kept in step with each plugin’s latest release.',
    depth: 0,
    nav: sideNav(null, [], [], 0),
    body: `<div class="eyebrow">Open source · MIT</div>
<h1>Payload CMS plugins</h1>
<p class="intro">Plugins for <a href="https://payloadcms.com">Payload 3</a> that I use in my own products. Each manual here is the documentation of the version currently on npm, rebuilt whenever a plugin is released.</p>
<div class="cards">${cards}</div>${guideLinks.length ? `\n<h2 id="guides">How the plugins work together</h2>\n<ul class="guides">${guideLinks.join('')}</ul>` : ''}`,
  }),
)
// status.json records, per plugin, the release and the git ref the published docs were built from,
// so anyone can check whether the site is in step with a plugin repo.
await writeFile(
  join(dist, 'status.json'),
  JSON.stringify(
    {
      built,
      plugins: Object.fromEntries(
        overview.map(({ plugin, release }) => [
          plugin.slug,
          { repo: plugin.repo, tag: release.tag, version: release.version, ref: release.ref ?? release.tag, docsFrom: (release.ref ?? release.tag) === release.tag ? 'release' : 'main' },
        ]),
      ),
      guides: guideStatus,
    },
    null,
    2,
  ) + '\n',
)
console.log(`built ${overview.length} plugins into dist/`)

await writeFile(join(dist, 'search.json'), JSON.stringify(searchIndex) + '\n')
