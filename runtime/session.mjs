import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { DebugPipe } from './pipe.mjs'
import { InlineBridge } from './bridge.mjs'
import { UsageReader } from './usage.mjs'

export async function monitorClient(child, home, notify) {
  notify(10)
  const stopped = new AbortController()
  const ended = new Promise(resolve => {
    child.once('error',()=>{stopped.abort();resolve(21)})
    child.once('exit',code=>{stopped.abort();resolve(code)})
  })
  if (!child.pid) return 21
  const pipe = new DebugPipe(child)
  const usage = new UsageReader(home)
  const bridge = new InlineBridge(pipe,usage,notify)
  const launched = Date.now()
  let responded = false
  let validPage = false
  let pending = 0
  let emptyCount = 0
  try {
    while (!stopped.signal.aborted && !pipe.closed) {
      try {
        const pages = await bridge.tick()
        responded = true
        if (pages.some(p=>!p.pending)) validPage = true
        const shown = pages.find(p=>p.hasData && p.placement !== 'row') ?? pages.find(p=>p.hasData)
        const state = shown ? (shown.placement === 'row' ? 16 : 15) :
          pages.some(p=>p.identified && p.placement) ? 14 : pages.some(p=>p.placement) ? 13 :
          pages.some(p=>p.composerFound) ? 12 : 11
        if (pages.length && pages.every(p=>p.pending)) pending++
        else pending = 0
        if (!pending) notify(state)
        if (pages.some(p=>p.identified && p.placement) && !pages.some(p=>p.hasData)) emptyCount++
        else emptyCount = 0
        if (pending > 25 && Date.now()-launched>30000) notify(23)
        if (emptyCount > 30 && !existsSync(join(home,'sessions')) && !existsSync(join(home,'archived_sessions'))) notify(24)
      } catch {
        if (!stopped.signal.aborted && Date.now()-launched>30000) notify(responded ? 23 : 22)
      }
      await delay(validPage ? 1100 : 550,undefined,{signal:stopped.signal}).catch(()=>{})
    }
    // IPC can finish just before a normal app exit. Never quit or restart the
    // user's app in response to an unavailable metric or disconnected client.
    if (pipe.closed && !stopped.signal.aborted) {
      await Promise.race([ended,delay(3500,undefined,{ref:false})])
      if (!stopped.signal.aborted) notify(responded ? 23 : 22)
    }
  } finally {
    await bridge.close()
    await usage.close()
  }
  const code = await ended
  return !responded && code !== 0 ? 21 : 0
}
