// Shows and hides the sidebar. On wide screens the reader's choice is kept in localStorage so the
// menu stays hidden across pages; on narrow screens the menu starts hidden on every page and the
// button only opens it for the current page.
;(() => {
  const root = document.documentElement
  const button = document.querySelector('.side-toggle')
  if (!button) return
  const narrow = matchMedia('(max-width: 860px)')

  function shown() {
    return narrow.matches ? root.classList.contains('side-open') : !root.classList.contains('side-closed')
  }

  function sync() {
    const open = shown()
    button.setAttribute('aria-expanded', String(open))
    button.setAttribute('aria-label', open ? 'Hide the menu' : 'Show the menu')
  }

  button.addEventListener('click', () => {
    if (narrow.matches) {
      root.classList.toggle('side-open')
    } else {
      const closed = root.classList.toggle('side-closed')
      try {
        localStorage.setItem('side', closed ? 'closed' : 'open')
      } catch {
        // Storage can be unavailable (private mode, blocked cookies); the choice then lasts for this page only.
      }
    }
    sync()
  })
  narrow.addEventListener('change', sync)
  sync()
})()
