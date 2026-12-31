// Based on Codex Dashboard 0.1.7. Inline-only, no browser or skin dependency.
export function dashboardUI(css, findComposer, appName) {
  const catalog = {
    en: [appName, 'Speed', 'Cache', 'Context', 'Usage', 'Quota', 'Estimated throughput',
      'Weighted session', 'Latest response', 'Model elapsed', 'Last turn tools', 'First token', 'Cached input',
      'Input', 'Output', 'Total', 'Selected thread', 'Delegated', 'Today', 'This week', 'This month',
      'No local reading yet', '5 hours', '7 days', 'Remaining', 'Resets', 'Snapshot', 'Refresh pending',
      'Context window', 'Account history · UTC+8', 'Loading history…', 'Model breakdown',
      'Current or most recent thread', 'Local thread', 'Language', 'Model timing includes request latency.',
      'Usage is based on locally observed logs.', 'Waiting for this thread', 'Generating', 'Details',
      'Usage unavailable'],
    'zh-CN': [appName, '速度', '缓存', '上下文', '用量', '配额', '估算吞吐量',
      '会话加权速度', '最近一次响应', '模型耗时', '最近一轮工具耗时', '首 Token 延迟', '缓存输入',
      '输入', '输出', '总计', '当前会话', '子代理', '今天', '本周', '本月',
      '暂无本地数据', '5 小时', '7 天', '剩余', '重置', '采样', '等待新采样',
      '上下文窗口', '账户历史 · UTC+8', '正在统计历史用量…', '按模型统计',
      '当前或最近会话', '本地会话', '语言', '模型耗时包含请求延迟。',
      '用量来自本地可见的会话日志。', '等待本会话用量', '生成中', '详情',
      '暂时无法读取用量'],
    'zh-TW': [appName, '速度', '快取', '上下文', '用量', '配額', '估算吞吐量',
      '對話加權速度', '最近一次回應', '模型耗時', '最近一輪工具耗時', '首 Token 延遲', '快取輸入',
      '輸入', '輸出', '總計', '目前對話', '子代理', '今天', '本週', '本月',
      '暫無本機資料', '5 小時', '7 天', '剩餘', '重設', '採樣', '等待新採樣',
      '上下文視窗', '帳戶歷史 · UTC+8', '正在統計歷史用量…', '依模型統計',
      '目前或最近對話', '本機對話', '語言', '模型耗時包含請求延遲。',
      '用量來自本機可見的對話記錄。', '等待本會話用量', '產生中', '詳細資料',
      '暫時無法讀取用量'],
  }

  let locale = 'zh-CN'
  const t = index => catalog[locale][index]
  const nf = (value, max = 0) => value == null ? '—' :
    new Intl.NumberFormat(locale, { maximumFractionDigits: max }).format(value)
  const percent = value => value == null ? '—' : nf(value, 1) + '%'
  const speed = (value, unit = 'tok/s') => value == null ? '—' : nf(value, 1) + ' ' + unit
  const time = value => value == null ? '—' : nf(value / 1000, 2) + ' s'
  const date = value => value == null ? '—' : new Intl.DateTimeFormat(locale, {
    month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit',
  }).format(value)
  const el = (tag, className, label) => {
    const node = document.createElement(tag)
    if (className) node.className = className
    if (label != null) node.textContent = label
    return node
  }
  const line = (label, value) => {
    const row = el('div', 'line')
    row.append(el('span', null, label), el('strong', null, value))
    body.append(row)
  }
  const section = label => body.append(el('h3', null, label))
  const note = label => body.append(el('p', 'note', label))
  const meter = value => {
    const item = el('progress')
    item.max = 100
    item.value = Math.min(100, Math.max(0, value))
    item.setAttribute('aria-label', tab === 4 ? t(24) : t(tab+1))
    body.append(item)
  }
  const host = el('div')
  host.id = 'codex-dashboard-mac'
  host.setAttribute('data-codex-metrics', 'true')
  const shadow = host.attachShadow({ mode: 'open' })
  const sheet = new CSSStyleSheet()
  sheet.replaceSync(css)
  shadow.adoptedStyleSheets = [sheet]
  const bar = el('div', 'bar')
  bar.setAttribute('role', 'group')
  const panel = el('section', 'panel')
  panel.id = 'usage-details'
  panel.setAttribute('role', 'region')
  panel.hidden = true
  const popover = typeof panel.showPopover === 'function'
  if (popover) panel.setAttribute('popover', 'manual')
  const title = el('div', 'heading')
  const heading = el('h2')
  const state = el('span', 'state')
  const dismiss = el('button', 'dismiss', '×')
  dismiss.type = 'button'
  dismiss.onclick = () => close(true)
  title.append(heading, state, dismiss)
  const nav = el('div', 'tabs')
  nav.setAttribute('role', 'tablist')
  const body = el('div', 'content')
  body.id = 'metrics-content'
  body.tabIndex = 0
  body.setAttribute('role', 'tabpanel')
  const footer = el('div', 'foot')
  const label = el('span', 'muted')
  const languages = el('div', 'languages')
  const languageButtons = new Map()
  for (const [key, text] of [['zh-CN','简体中文'], ['zh-TW','繁體中文'], ['en','English']]) {
    const button = el('button', 'language', text)
    button.type = 'button'
    button.lang = key
    button.onclick = () => { locale = key; pinned = true; render() }
    languageButtons.set(key, button)
    languages.append(button)
  }
  footer.append(label, languages)
  panel.append(title, nav, body, footer)
  shadow.append(bar, panel)
  const icons = [
    'M2 14a10 10 0 0 1 20 0v2a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2z M12 14l5-6 M5 12h1 M12 7V6',
    'M3 7l9-4 9 4-9 4z M3 12l9 4 9-4 M3 17l9 4 9-4',
    'M12 12V3a9 9 0 1 0 9 9z M16 3.9A9 9 0 0 1 20.1 8',
    'M4 18v-5 M10 18V5 M16 18V9 M22 18V3',
  ]
  function glyph(d) {
    const svg = document.createElementNS('http://www.w3.org/2000/svg','svg')
    svg.setAttribute('viewBox','0 0 24 24')
    svg.setAttribute('aria-hidden','true')
    const path = document.createElementNS(svg.namespaceURI, 'path')
    path.setAttribute('d',d)
    svg.append(path)
    return svg
  }
  const strip = [], values = [], tabs = []
  let selected = null
  let signature = ''
  let snapshot = null
  let offline = false
  let pinned = false
  let tab = 0
  let placement = null
  let scope = null
  let editor = null
  let layoutDirty = true
  let measured = ''
  let baseline = []
  let lease, hideTimer, frame
  let disposed = false
  const short = n => n == null ? '—' : n >= 1e9 ? nf(n / 1e9, 2) + 'B' :
    n >= 1e6 ? nf(n / 1e6, 2) + 'M' : n >= 1e3 ? nf(n / 1e3, 1) + 'K' : nf(n)
  function position() {
    if (panel.hidden || !host.isConnected) return
    const r = bar.getBoundingClientRect()
    const x = Math.max(8, Math.min(r.right - panel.offsetWidth, innerWidth - panel.offsetWidth - 8))
    const y = r.top >= panel.offsetHeight + 12 || r.top >= innerHeight - r.bottom ?
      r.top - panel.offsetHeight - 8 : r.bottom + 8
    panel.style.left = x + 'px'
    panel.style.top = Math.max(8, Math.min(y, innerHeight - panel.offsetHeight - 8)) + 'px'
  }
  function activate(i, pin) {
    clearTimeout(hideTimer)
    const changed = i !== tab
    tab = i
    if (pin) pinned = true
    panel.hidden = false
    if (popover && !panel.matches(':popover-open')) panel.showPopover()
    render()
    if (changed) body.scrollTop = 0
  }
  function close(restoreFocus = false) {
    clearTimeout(hideTimer)
    if (panel.hidden) return
    const focused = shadow.activeElement
    pinned = false
    if (popover && panel.matches(':popover-open')) panel.hidePopover()
    panel.hidden = true
    for (const button of strip) button.setAttribute('aria-expanded', 'false')
    if (restoreFocus && focused && panel.contains(focused)) strip[Math.min(tab, 3)].focus({preventScroll:true})
  }
  const delayHide = () => {
    clearTimeout(hideTimer)
    if (!pinned) hideTimer = setTimeout(close, 210)
  }
  for (let i = 0; i < 5; i++) {
    if (i < 4) {
      const button = el('button', 'metric')
      button.type = 'button'
      button.setAttribute('aria-controls', panel.id)
      const value = el('span', 'value')
      button.append(glyph(icons[i]), value)
      button.onpointerenter = event => {
        if (!pinned && event.pointerType !== 'touch') activate(i, false)
      }
      button.onclick = () => pinned && tab === i ? close() : activate(i, true)
      strip.push(button)
      values.push(value)
      bar.append(button)
    }
    const button = el('button','tab')
    button.type = 'button'
    button.id = 'metric-tab-' + i
    button.setAttribute('role','tab')
    button.setAttribute('aria-controls',body.id)
    button.onclick = () => activate(i, true)
    button.onkeydown = event => {
      const next = { ArrowLeft: (i+4)%5, ArrowRight:(i+1)%5, Home:0, End:4 }[event.key]
      if (next == null) return
      event.preventDefault()
      activate(next, true)
      tabs[next].focus()
    }
    tabs.push(button)
    nav.append(button)
  }
  bar.onpointerleave = delayHide
  panel.onpointerleave = delayHide
  panel.onpointerenter = () => clearTimeout(hideTimer)
  function outside(event) { if (!panel.hidden && !event.composedPath().includes(host)) close() }
  function escape(event) {
    if (event.key === 'Escape' && !panel.hidden && !event.isComposing) {
      event.preventDefault()
      event.stopPropagation()
      close(true)
    }
  }
  const keepEditorFocus = event => {
    if (event.target.closest('button') && event.button === 0) event.preventDefault()
    event.stopPropagation()
  }
  for (const node of [bar, panel]) {
    node.addEventListener('mousedown', keepEditorFocus)
    for (const kind of ['pointerdown','pointerup','click','dblclick','keydown','keyup'])
      node.addEventListener(kind, event => event.stopPropagation())
  }
  function setText(node, text) { if (node.textContent !== text) node.textContent = text }
  function render() {
    const s = snapshot
    const u = s?.usage
    const mainQuota = (s?.quota ?? []).filter(q => q.id === 'codex')
    const fallbackQuota = mainQuota.length ? mainQuota : s?.quota ?? []
    const latestSpeed = s?.speed.latest
    const stripText = [speed(latestSpeed, 't/s'),
      percent(s?.cache.percent), percent(s?.context?.percent), short(u?.total)]
    bar.setAttribute('aria-label',t(0))
    for (let i = 0; i < 4; i++) {
      const detail = i === 0 ? speed(latestSpeed) : i === 3 ? nf(u?.total) : stripText[i]
      setText(values[i], stripText[i])
      strip[i].setAttribute('aria-label', t(i === 0 ? 8 : i+1) + ' ' + detail)
      strip[i].setAttribute('aria-expanded', String(!panel.hidden && tab === i))
    }
    strip[2].classList.toggle('near', s?.context?.percent >= 85)
    if (panel.hidden) return
    panel.lang = locale
    panel.setAttribute('aria-label', t(0))
    heading.textContent = t(0)
    state.textContent = offline ? t(40) : !s ? t(37) : s.running ? t(38) : s.model || ''
    dismiss.setAttribute('aria-label', locale === 'en' ? 'Close' : locale === 'zh-TW' ? '關閉' : '关闭')
    label.textContent = t(34)
    for (const [language, button] of languageButtons)
      button.setAttribute('aria-pressed', String(locale === language))
    for (let i = 0; i < tabs.length; i++) {
      tabs[i].textContent = t(i+1)
      tabs[i].tabIndex = i === tab ? 0 : -1
      tabs[i].setAttribute('aria-selected',String(i === tab))
    }
    body.setAttribute('aria-labelledby',tabs[tab].id)
    const scroll = body.scrollTop
    body.replaceChildren()
    if (!s) {
      note(offline ? t(40) : t(21))
    } else if (tab === 0) {
      section(t(6))
      line(t(8), speed(latestSpeed))
      line(t(7), speed(s.speed.average))
      line(t(9), time(s.speed.modelMs))
      line(t(10), time(s.speed.tools))
      line(t(11), time(s.speed.ttft))
      note(t(35))
    } else if (tab === 1) {
      line(t(2), stripText[1])
      if (s.cache.percent != null) meter(s.cache.percent)
      line(t(12), nf(u.cached))
      line(t(13), nf(u.input))
      if (u.agents) line(t(17), nf(u.delegated.cached) + ' / ' + nf(u.delegated.input))
    } else if (tab === 2) {
      line(t(3), stripText[2])
      if (s.context) {
        meter(s.context.percent)
        line(t(28), nf(s.context.used) + ' / ' + nf(s.context.limit))
        line(t(26), date(s.context.at))
      }
      showQuotas(fallbackQuota)
    } else if (tab === 3) {
      line(t(15), nf(u.total))
      line(t(13), nf(u.input))
      line(t(14), nf(u.output))
      line(t(16), nf(u.local.total))
      if (u.agents) line(t(17) + ' (' + nf(u.agents) + ')', nf(u.delegated.total))
      section(t(29))
      if (s.historyReady === false) note(t(30))
      else for (const [i, key] of ['day', 'week', 'month'].entries()) line(t(i+18), nf(s.history[key].total))
      if (u.models.length) {
        section(t(31))
        for (const [name, counts] of u.models) line(name || '—', nf(counts.total))
      }
      note(t(36))
    } else showQuotas(s.quota ?? [])
    body.scrollTop = scroll
    position()
  }
  function showQuotas(quotas) {
    section(t(5))
    if (!quotas.length) note(t(21))
    for (const q of quotas) {
      const duration = q.minutes === 300 ? t(22) : q.minutes === 10080 ? t(23)
        : q.minutes ? nf(q.minutes/60, 1) + ' h' : t(5)
      line((q.id === 'codex' ? '' : q.name + ' · ') + duration, q.expired ? t(27) : percent(q.remaining))
      if (!q.expired) meter(q.remaining)
      note(t(25) + ' ' + date(q.reset) + ' · ' + t(26) + ' ' + date(q.at))
    }
  }

  function fits(where, controls) {
    const box = where.measure.getBoundingClientRect()
    const r = bar.getBoundingClientRect()
    if (r.height < 10 || r.width < 40 || r.left < Math.max(-1, box.left - 2) ||
        r.right > Math.min(innerWidth + 1, box.right + 2) || r.bottom > innerHeight + 1 || r.top < 0) return false
    const overlap = b => Math.min(r.right,b.right) - Math.max(r.left,b.left) > 1 &&
      Math.min(r.bottom,b.bottom) - Math.max(r.top,b.top) > 1
    const textBox = editor.getBoundingClientRect()
    if (overlap(textBox)) return false
    if (where.mode !== 'row' && (textBox.width < 140 || r.top < box.top-3 || r.bottom > box.bottom+3)) return false
    for (const [node, width] of controls) {
      const control = node.getBoundingClientRect()
      if (control.width + 2 < width || control.right > innerWidth+1 || control.left < -1 || overlap(control)) return false
    }
    // Don't leave an invisible click target over an existing composer control.
    return strip.every(button => {
      const b = button.getBoundingClientRect()
      const x = b.left+b.width/2, y = b.top+b.height/2
      return b.width >= 16 && b.height >= 16 && document.elementFromPoint(x,y) === host &&
        button.contains(shadow.elementFromPoint(x,y))
    })
  }
  const controlsInRow = () => [...scope.querySelectorAll('button, [role="button"]')].filter(node => {
    if (!node.closest('[data-composer-rows], [class*="ComposerLayoutFooter-"], [role="toolbar"], [data-composer-toolbar], [data-composer-trailing-controls], [data-composer-leading-controls]') ||
        node.closest('[inert], [hidden], [aria-hidden="true"], [data-above-composer-portal]')) return false
    const r = node.getBoundingClientRect()
    return r.width > 0 && r.height > 0 && r.left >= -1 && r.right <= innerWidth+1 && r.top >= -1 && r.bottom <= innerHeight+1
  })
  function install(list) {
    close()
    host.remove()
    placement = null
    baseline = []
    if (!scope || !editor || !list.length) return
    const controls = controlsInRow().map(node => [node,node.getBoundingClientRect().width])
    for (const where of list) {
      host.dataset.placement = where.mode
      const width = where.measure.getBoundingClientRect().width
      host.toggleAttribute('data-stack',where.mode === 'row' && width < 264)
      for (const compact of (width < 350 ? [true] : [false,true])) {
        host.toggleAttribute('data-tight',compact)
        if (where.mode === 'row') where.node.before(host)
        else where.node.prepend(host)
        if (fits(where,controls)) { placement = where; baseline = controls; return }
        host.remove()
      }
    }
  }
  function changeThread(id) {
    if (id === selected) return
    selected = id
    signature = ''
    snapshot = null
    offline = false
    close()
    render()
  }
  // Only observe composer metadata. Input values and message text are never read.
  const observer = new MutationObserver(records => {
    const marker = '[data-above-composer-conversation-id]'
    if (records.some(r => r.type === 'childList' && [...r.addedNodes,...r.removedNodes].some(n =>
        n.nodeType === Node.ELEMENT_NODE && n !== host && (n.matches('button, [data-composer-rows]') || n.querySelector('button')))))
      relayout()
    if (records.some(r => r.type === 'attributes' || [...r.addedNodes, ...r.removedNodes].some(n =>
      n.nodeType === Node.ELEMENT_NODE && n !== host && (n.matches(marker) || n.querySelector(marker))))) {
      const now = findComposer(document)
      changeThread(now.candidates[0] ?? null)
      if (now.scope !== scope) {
        close()
        host.remove()
        layoutDirty = true
      }
    }
  })
  function relayout() {
    layoutDirty = true
    cancelAnimationFrame(frame)
    frame = requestAnimationFrame(() => {
      if (disposed) return
      if (panel.hidden) probe(false)
      else position()
    })
  }
  const seenWidths = new WeakMap()
  const resize = new ResizeObserver(entries => {
    let changed = false
    for (const entry of entries) {
      const width = Math.round(entry.contentRect.width)
      if (seenWidths.has(entry.target) && seenWidths.get(entry.target) !== width) changed = true
      seenWidths.set(entry.target, width)
    }
    if (changed) relayout()
    else position()
  })
  function probe(keepAlive = true) {
    if (disposed) return null
    if (keepAlive) {
      clearTimeout(lease)
      lease = setTimeout(dispose, 25000)
    }
    const found = findComposer(document)
    const { placements, candidates } = found
    const mustMove = found.scope !== scope || found.editor !== editor ||
      !host.isConnected || !placements.some(p => p.node === placement?.node && p.mode === placement.mode)
    const size = [innerWidth, innerHeight, Math.round(found.root?.getBoundingClientRect().width ?? 0),
      ...placements.map(p => Math.round(p.measure.getBoundingClientRect().width))].join(':')
    if (size !== measured || baseline.some(([node]) => !node.isConnected)) layoutDirty = true
    measured = size
    changeThread(candidates[0] ?? null)
    const theme = document.documentElement.dataset.theme || document.documentElement.getAttribute('data-color-mode') || ''
    const appearance = theme === 'dark' || document.documentElement.classList.contains('dark') ? 'dark' : theme === 'light' ? 'light' : ''
    if (host.dataset.appearance !== appearance) host.dataset.appearance = appearance
    if (mustMove || (layoutDirty && panel.hidden)) {
      observer.disconnect()
      resize.disconnect()
      scope = found.scope
      editor = found.editor
      install(placements)
      layoutDirty = false
      if (scope) {
        observer.observe(scope,{attributes:true,attributeFilter:['data-above-composer-conversation-id','inert','data-app-shell-active-page'],childList:true,subtree:true})
        resize.observe(scope)
        if (placement) resize.observe(placement.measure)
      }
    } else if (!panel.hidden) position()
    return { candidates, composerFound: !!scope, placement: placement?.mode ?? null, needsData:!signature }
  }
  function update(id, data, error = false) {
    if (disposed || !selected || id !== selected || (data && data.selected !== id)) return false
    const now = findComposer(document)
    if (now.candidates[0] !== id || now.scope !== scope) {
      changeThread(now.candidates[0] ?? null)
      return false
    }
    const sig = JSON.stringify([data, error])
    if (sig === signature) return true
    const oldWidth = bar.getBoundingClientRect().width
    signature = sig
    snapshot = data
    offline = error
    render()
    if (Math.abs(bar.getBoundingClientRect().width-oldWidth) > 1 && host.isConnected) {
      // Synchronously validate a width increase so it cannot cover the Send button.
      if (panel.hidden) {
        if (placement && !fits(placement,baseline)) {
          layoutDirty = true
          probe(false)
        }
      } else layoutDirty = true
    }
    return true
  }
  function dispose() {
    disposed = true
    clearTimeout(lease)
    clearTimeout(hideTimer)
    cancelAnimationFrame(frame)
    observer.disconnect()
    resize.disconnect()
    close()
    window.removeEventListener('pointerdown', outside, true)
    window.removeEventListener('keydown', escape, true)
    window.removeEventListener('resize', relayout)
    window.removeEventListener('pagehide', dispose)
    host.remove()
    if (globalThis.__codexLocalMetrics === api) delete globalThis.__codexLocalMetrics
  }
  const api = {probe, update, dispose}
  window.addEventListener('pointerdown', outside, true)
  window.addEventListener('keydown', escape, true)
  window.addEventListener('resize', relayout)
  window.addEventListener('pagehide', dispose, {once:true})
  render()
  return api
}
