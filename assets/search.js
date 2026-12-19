;(() => {
  const box = document.querySelector('.search')
  const input = box.querySelector('input')
  const list = box.querySelector('[role=listbox]')
  const count = box.querySelector('[role=status]')
  let data, pending, results = [], active = -1
  box.hidden = false
  function close() {
    list.hidden = true
    input.setAttribute('aria-expanded', 'false')
    input.removeAttribute('aria-activedescendant')
    active = -1
  }
  async function load() {
    if (data) return data
    if (!pending) pending = fetch(box.dataset.index).then(r => {
      if (!r.ok) throw Error('Index unavailable')
      return r.json()
    }).then(value => data = value).catch(() => {
      pending = null
      count.textContent = 'Search unavailable. Focus the box to retry.'
      return []
    })
    return pending
  }
  async function search() {
    const query = input.value.trim().toLowerCase()
    const pages = await load()
    if (input.value.trim().toLowerCase() !== query || document.activeElement !== input) return
    close()
    list.replaceChildren()
    if (!query) { count.textContent = ''; return }
    results = pages.flatMap(p => {
      const titleMatch = p.title.toLowerCase().includes(query)
      const hits = p.headings.filter(h => h.text.toLowerCase().includes(query))
        .map(h => ({ label: h.text, url: p.url + '#' + h.id, page: p, score: 3 }))
      if (titleMatch || p.terms.some(t => t.toLowerCase().includes(query)))
        hits.push({ label: p.title, url: p.url, page: p, score: titleMatch ? 4 : 1 })
      return hits
    }).sort((a, b) => b.score - a.score)
    count.textContent = results.length + ' results' + (results.length > 30 ? '; showing first 30' : '')
    results = results.slice(0, 30)
    for (const [i, result] of results.entries()) {
      const li = document.createElement('li')
      li.id = 'search-option-' + i
      li.role = 'option'
      li.setAttribute('aria-selected', 'false')
      li.textContent = result.label + ' — ' + result.page.plugin + ' / ' + result.page.title
      li.addEventListener('mousedown', e => e.preventDefault())
      li.addEventListener('click', () => go(i))
      list.append(li)
    }
    list.hidden = !results.length
    input.setAttribute('aria-expanded', String(!!results.length))
  }
  function go(i) {
    location.href = new URL(results[i].url, new URL(box.dataset.index, location.href)).href
  }
  input.addEventListener('focus', search)
  input.addEventListener('input', search)
  input.addEventListener('blur', close)
  input.addEventListener('keydown', e => {
    if (e.key === 'Escape') { e.preventDefault(); close() }
    if (e.key === 'Enter' && active >= 0) { e.preventDefault(); go(active) }
    if (['ArrowDown', 'ArrowUp'].includes(e.key) && results.length && !list.hidden) {
      e.preventDefault()
      active = (active + (e.key === 'ArrowDown' ? 1 : -1) + results.length) % results.length
      for (const [i, li] of [...list.children].entries()) li.setAttribute('aria-selected', String(i === active))
      input.setAttribute('aria-activedescendant', list.children[active].id)
      list.children[active].scrollIntoView({ block: 'nearest' })
    }
  })
  document.addEventListener('keydown', e => {
    if (e.key === '/' && !e.ctrlKey && !e.metaKey && !e.altKey &&
        !e.target.closest('input, textarea, select, [contenteditable], [role=textbox]')) {
      e.preventDefault()
      input.focus()
    }
  })
})()
