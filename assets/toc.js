// Highlights the sidebar entry of the section being read. The current section is the last
// h2 whose top has scrolled above a line near the top of the window.
;(() => {
  const links = new Map([...document.querySelectorAll('.side .toc a')].map((a) => [a.hash.slice(1), a]))
  const heads = [...document.querySelectorAll('.doc h2[id]')].filter((h) => links.has(h.id))
  if (!heads.length) return
  const side = document.querySelector('.side')
  let current = null

  function update() {
    const line = 60
    let active = heads[0]
    for (const h of heads) if (h.getBoundingClientRect().top <= line) active = h
    // At the very bottom the last sections may never reach the line; mark the last one then.
    if (innerHeight + scrollY >= document.documentElement.scrollHeight - 2) active = heads[heads.length - 1]
    const link = links.get(active.id)
    if (link === current) return
    current?.classList.remove('active')
    current?.removeAttribute('aria-current')
    link.classList.add('active')
    link.setAttribute('aria-current', 'location')
    current = link
    // Keep the entry visible when the sidebar scrolls on its own.
    const s = side.getBoundingClientRect(), r = link.getBoundingClientRect()
    if (r.top < s.top + 40 || r.bottom > s.bottom - 40) side.scrollTop += r.top - s.top - s.height / 2
  }

  let queued = false
  addEventListener('scroll', () => {
    if (queued) return
    queued = true
    requestAnimationFrame(() => { queued = false; update() })
  }, { passive: true })
  addEventListener('resize', update)
  update()
})()
