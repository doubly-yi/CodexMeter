// Derived from Codex Dashboard's composer adapter. Serialised into a separate
// JS world. Only the active composer and its local thread markers are queried.
export function findComposer(doc) {
  const empty = { candidates: [], placements: [], root: null, editor: null, scope: null }
  const blocked = '[hidden], [inert], [aria-hidden="true"], [data-app-shell-active-page="false"]'
  const visible = node => {
    if (!node || !node.isConnected || node.closest(blocked)) return false
    const rect = node.getBoundingClientRect()
    return rect.width > 0 && rect.height > 0 && rect.bottom > 0 && rect.top < innerHeight &&
      rect.right > 0 && rect.left < innerWidth && getComputedStyle(node).visibility !== 'hidden'
  }
  const editors = [
    '[data-codex-composer="true"]', '[data-codex-composer-root] [contenteditable="true"]',
    '[data-codex-composer-root] [contenteditable="plaintext-only"]', '[data-codex-composer-root] textarea',
    '[data-thread-find-composer] .ProseMirror[contenteditable="true"]', '[data-thread-find-composer] textarea',
    '[data-testid="chat-composer"] [contenteditable="true"]', '[data-testid="message-composer"] textarea',
    '[data-composer-body] .ProseMirror[contenteditable="true"]',
  ].join(',')
  const groups = new Map()
  for (const editor of doc.querySelectorAll(editors)) {
    if (!visible(editor) || editor.closest('[role="dialog"], [role="menu"], [data-composer-request-card]')) continue
    const root = editor.closest('[data-codex-composer-root], [data-testid="chat-composer"], [data-testid="message-composer"]') ||
      editor.closest('[data-thread-find-composer], [data-composer-body]')
    if (!root || root.matches('[data-chatgpt-composer="true"]') && !editor.matches('[data-codex-composer]')) continue
    const scope = root.closest('[data-thread-find-composer]') || root
    const previous = groups.get(scope)
    if (!previous || editor.contains(doc.activeElement) || editor.matches('[data-codex-composer="true"]'))
      groups.set(scope, { root, scope, editor })
  }
  const groupsList = [...groups.values()]
  const found = groupsList.find(({ scope }) => scope.contains(doc.activeElement)) ||
    (groupsList.length === 1 ? groupsList[0] : null)
  if (!found) return empty
  const { root, scope, editor } = found
  const uuid = /(?:^|[^a-f0-9])([a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12})(?![a-f0-9])/i
  const idsAt = element => {
    const ids = new Set()
    // An empty portal has no rectangle even when it belongs to a visible thread.
    for (const port of element.querySelectorAll('[data-above-composer-conversation-id]')) {
      if (port.closest(blocked)) continue
      const id = port.getAttribute('data-above-composer-conversation-id')?.match(uuid)?.[1]
      if (id) ids.add(id.toLowerCase())
    }
    return [...ids]
  }
  let ids = idsAt(scope)
  if (!ids.length) {
    const ownPage = scope.closest('[data-thread-scroll-footer], [data-app-shell-active-page="true"]')
    if (ownPage && ownPage.querySelectorAll('[data-thread-find-composer]:not([inert])').length <= 1)
      ids = idsAt(ownPage)
  }
  // Conflicting IDs can occur briefly during navigation. Never guess.
  const candidates = ids.length === 1 ? ids : []
  const footerSelector = '[data-composer-rows], [class*="ComposerLayoutFooter-"]'
  const footer = editor.closest(footerSelector) || [...root.querySelectorAll(footerSelector)].find(visible)
  const controls = footer || root
  const placements = []
  const add = (mode, node, measure) => {
    if (!node || !measure || placements.some(item => item.node === node) || node.closest(blocked)) return
    if (mode !== 'row') {
      const style = getComputedStyle(node)
      if (!visible(node) || !/^(inline-)?flex$/.test(style.display) || style.flexDirection !== 'row' ||
        node.contains(editor) || !node.querySelector('button')) return
    }
    placements.push({ mode, node, measure })
  }
  const trailing = controls.querySelector('[data-composer-trailing-controls]') ||
    footer?.querySelector(':scope > .col-start-3')
  if (trailing) {
    const picker = [...trailing.querySelectorAll('[data-composer-navigation-target="reasoning"], button[aria-haspopup="menu"]')].find(visible)
    add('native', picker?.parentElement, controls)
    add('native', trailing, controls)
    for (const row of trailing.querySelectorAll('div.flex, div.inline-flex, [role="toolbar"]')) add('native', row, controls)
  }
  for (const node of root.querySelectorAll('[role="toolbar"], [data-composer-toolbar], [data-ds-part="composer-toolbar"], [data-testid="composer-toolbar"]'))
    if (!node.closest('[data-composer-leading-controls]')) add('toolbar', node, controls)

  // If the buttons would overlap, reserve their own line immediately above the editor.
  for (const ref of [editor.closest('[data-composer-body]'), root, scope]) {
    if (!ref || ref === doc.body || ref === doc.documentElement) continue
    let box = ref.parentElement
    while (box && getComputedStyle(box).display === 'contents') box = box.parentElement
    if (!box || box === doc.body || box === doc.documentElement) continue
    const style = getComputedStyle(box)
    if ((style.display === 'block' || style.display === 'flow-root' ||
         (style.display === 'flex' && style.flexDirection === 'column') ||
         (style.display === 'grid' && style.gridTemplateColumns.trim().split(/\s+/).length === 1)) &&
         box.getBoundingClientRect().width > 170) add('row', ref, box)
  }
  return { ...found, candidates, placements }
}
