import { readdir, readFile, access } from 'node:fs/promises'
import { resolve, dirname, join } from 'node:path'
const root = resolve('dist')
async function files(dir) {
  return (await Promise.all((await readdir(dir, { withFileTypes: true })).map(e =>
    e.isDirectory() ? files(join(dir, e.name)) : join(dir, e.name)))).flat()
}
const pages = new Map(await Promise.all((await files(root)).filter(f => f.endsWith('.html')).map(async f => [f, await readFile(f, 'utf8')])))
const errors = []
for (const [file, html] of pages) {
  for (const [, href] of html.matchAll(/<(?:a|link|script|img)\b[^>]*?\s(?:href|src)="([^"]*)"/g)) {
    if (/^(?:[a-z][\w+.-]*:|\/\/)/i.test(href)) continue
    const url = new URL(href.replaceAll('&amp;', '&'), 'https://local/' + file.slice(root.length + 1))
    const target = resolve(root, decodeURIComponent(url.pathname.slice(1)) || 'index.html')
    try { await access(target) } catch { errors.push(file + ': missing ' + href); continue }
    if (url.hash && pages.has(target)) {
      const id = decodeURIComponent(url.hash.slice(1))
      if (!pages.get(target).includes('id="' + id + '"')) errors.push(file + ': missing fragment ' + href)
    }
  }
}
console.log(pages.size + ' pages checked; ' + errors.length + ' broken links/fragments')
for (const error of errors) console.log(error)
process.exitCode = errors.length ? 1 : 0
