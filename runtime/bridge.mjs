import { readFileSync } from 'node:fs'
import { findComposer } from './composer.mjs'
import { dashboardUI } from './ui.mjs'

const { name: appName } = JSON.parse(readFileSync(new URL('./product.json',import.meta.url),'utf8'))
const css = readFileSync(new URL('./dashboard.css',import.meta.url),'utf8')
const key = 'globalThis.__codexLocalMetrics'
const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i

// Only the top-level, local Codex UI is eligible. Never attach to the in-app browser.
export function appPage(address) {
  try {
    const url = new URL(address)
    if (url.protocol !== 'app:' || url.host !== '-' || url.port || url.username || url.password) return false
    if (!['/index.html','/'].includes(url.pathname)) return false
    const route = url.searchParams.get('initialRoute') ?? ''
    return !/^\/(avatar-overlay|settings|browser|notifications|mini-window)(\/|\?|$)/.test(route)
  } catch { return false }
}
const allowed = '(window === window.top && (' + appPage.toString() + ')(location.href))'
const installer = '(' + key + ' ??= (' + dashboardUI.toString() + ')(' +
  JSON.stringify(css) + ', ' + findComposer.toString() + ', ' + JSON.stringify(appName) + ')).probe()'
const query = key + '?.probe()'
const json = value => JSON.stringify(value).replaceAll('\u2028', '\\u2028').replaceAll('\u2029','\\u2029')

export class InlineBridge {
  #pipe
  #reader
  #pages = new Map()
  #closed = false
  #notify
  constructor(pipe, reader, notify = () => {}) {
    this.#pipe = pipe
    this.#reader = reader
    this.#notify = notify
  }

  async #world(page) {
    // No Runtime.enable, network interception, universal access, or message bindings.
    const {frameTree} = await this.#pipe.call('Page.getFrameTree',{},page.sessionId)
    if (!frameTree?.frame?.id || frameTree.frame.parentId) throw new Error('No main frame')
    if (frameTree.frame.url && !appPage(frameTree.frame.url)) throw new Error('Not a composer window')
    const {executionContextId} = await this.#pipe.call('Page.createIsolatedWorld', {
      frameId: frameTree.frame.id, worldName: 'Codex Local Metrics',
    },page.sessionId)
    if (!Number.isInteger(executionContextId)) throw new Error('No isolated context')
    page.context = executionContextId
    page.installed = false
    page.last = null
  }

  async #evaluate(page, expression) {
    const response = await this.#pipe.call('Runtime.evaluate', {
      contextId:page.context, returnByValue:true, silent:true, userGesture:false,
      expression:allowed + ' ? (' + expression + ') : null',
    },page.sessionId)
    if (response.exceptionDetails) throw new Error('Composer refresh failed')
    return response.result?.value
  }

  async #sync(target, cache) {
    let page = this.#pages.get(target.targetId)
    try {
      if (!page) {
        const {sessionId} = await this.#pipe.call('Target.attachToTarget', {
          targetId:target.targetId, flatten:true,
        })
        if (!sessionId) throw new Error('No session')
        page = {sessionId, context:null, last:null, failures:0}
        this.#pages.set(target.targetId, page)
      }
      if (!page.context) await this.#world(page)
      let probe = await this.#evaluate(page,page.installed ? query : installer)
      if (probe === undefined && page.installed) {
        probe = await this.#evaluate(page,installer)
        page.last = null
      }
      if (!probe || !Array.isArray(probe.candidates)) throw new Error('Window has changed')
      page.failures = 0
      page.installed = true
      const id = probe.candidates.length === 1 && uuid.test(probe.candidates[0]) ? probe.candidates[0] : null
      const status = {composerFound:!!probe.composerFound, placement:probe.placement, identified:!!id, hasData:false}
      if (!id || !probe.placement) {
        page.last = null
        return status
      }
      if (!cache.has(id)) cache.set(id,this.#reader.read([id]))
      let data = null
      let offline = false
      try {
        const result = await cache.get(id)
        if (result?.selected === id) data = result
      } catch { this.#notify(24); offline = true }
      if (this.#closed) return status
      const payload = json([id,data,offline])
      if (probe.needsData || payload !== page.last) {
        // Local data is passed as JSON, never as HTML. The renderer checks the
        // thread again because a switch can happen during a large file scan.
        const ok = await this.#evaluate(page,key + '?.update(...' + payload + ')')
        page.last = ok ? payload : null
      }
      status.hasData = !!(data && (data.usage.total > 0 || data.context) && page.last !== null)
      return status
    } catch {
      if (page) {
        page.context = null
        page.last = null
        if (++page.failures >= 2) await this.#drop(target.targetId, false)
      }
      return {composerFound:false, placement:null, identified:false, hasData:false, pending:true}
    }
  }

  async #drop(id, dispose) {
    const page = this.#pages.get(id)
    this.#pages.delete(id)
    if (!page || this.#pipe.closed) return
    if (dispose && page.context) await this.#evaluate(page,key + '?.dispose()').catch(()=>{})
    await this.#pipe.call('Target.detachFromTarget',{sessionId:page.sessionId},undefined,900).catch(()=>{})
  }

  async tick() {
    if (this.#closed) return []
    const {targetInfos} = await this.#pipe.call('Target.getTargets',{
      filter:[{type:'page',exclude:false},{exclude:true}],
    })
    const targets = targetInfos.filter(t => t.type === 'page' && typeof t.targetId === 'string' && appPage(t.url))
    const active = new Set(targets.map(t=>t.targetId))
    const cache = new Map()
    await Promise.all([...this.#pages.keys()].filter(id=>!active.has(id)).map(id=>this.#drop(id,true)))
    if (this.#closed) return []
    return Promise.all(targets.map(target=>this.#sync(target,cache)))
  }

  async close() {
    this.#closed = true
    await Promise.allSettled([...this.#pages.keys()].map(id=>this.#drop(id,true)))
  }
}
