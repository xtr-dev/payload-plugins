export function provenance(release) {
  return (release.ref ?? release.tag) === release.tag
    ? 'docs from release ' + release.tag
    : 'docs from main @' + release.ref.slice(0, 7)
}

export function indexPage(plugin, page) {
  return { plugin: plugin.title, title: page.title ?? page.label, url: plugin.slug + '/' + page.file,
    headings: page.headings, terms: [...new Set(page.terms)].sort() }
}
