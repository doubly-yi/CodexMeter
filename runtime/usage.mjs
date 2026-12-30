import { Worker, parentPort, workerData } from 'node:worker_threads'
import { SessionIndex, summarize } from './metrics.mjs'

const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i
const task = 'inline-usage-reader'

function startIndex(root) {
  const index = new SessionIndex(root)
  let timer
  let warmed = false
  function warm() {
    timer = null
    try {
      index.warm()
      if (!index.ready) timer = setTimeout(warm, 15)
    } catch { /* The next foreground request retries a failed scan. */ }
  }
  parentPort.on('message', ({ seq, ids }) => {
    try {
      index.refresh(ids)
      // Frequent small writes in other windows should not keep history in a
      // perpetual loading state after the initial scan has completed.
      if (warmed && !index.ready) index.warm(256 * 1024)
      const sessions = index.sessions()
      const id = ids.find(candidate => sessions.has(candidate))
      if (!id) return parentPort.postMessage({ seq, result: null })
      // The renderer receives the selected thread's metrics, never a list of other threads.
      const result = summarize(sessions, id)
      delete result.threads
      result.historyReady = index.ready
      warmed ||= result.historyReady
      parentPort.postMessage({ seq, result })
      if (!timer && !result.historyReady) timer = setTimeout(warm, 15)
    } catch {
      parentPort.postMessage({ seq, failed: true })
    }
  })
}

if (parentPort && workerData?.task === task) startIndex(workerData.root)

export class UsageReader {
  #worker
  #closed = false
  #failed = false
  #seq = 0
  #pending = new Map()

  constructor(codexHome) {
    if (typeof codexHome !== 'string' || !codexHome) throw new Error('Missing Codex home')
    this.#worker = new Worker(new URL(import.meta.url), {
      workerData: { task, root: codexHome }, execArgv: [], env: {},
    })
    this.#worker.on('message', ({ seq, result, failed }) => {
      const request = this.#pending.get(seq)
      if (failed) request?.reject(new Error('Cannot read local usage'))
      else request?.resolve(result)
      this.#pending.delete(seq)
      if (!this.#pending.size) this.#worker.unref()
    })
    this.#worker.once('error', () => this.#finish(true))
    this.#worker.once('exit', () => this.#finish(true))
    this.#worker.unref()
  }

  async read(threadIds) {
    if (this.#failed) throw new Error('Usage reader stopped')
    if (this.#closed || !Array.isArray(threadIds)) return null
    const ids = threadIds.filter(s => typeof s === 'string' && uuid.test(s)).map(s => s.toLowerCase())
    if (!ids.length) return null
    const seq = ++this.#seq
    return new Promise((resolve,reject) => {
      this.#pending.set(seq, {resolve,reject})
      this.#worker.ref()
      this.#worker.postMessage({ seq, ids })
    })
  }

  #finish(failed = false) {
    if (this.#closed) return
    this.#closed = true
    this.#failed = failed
    for (const {resolve, reject} of this.#pending.values()) {
      if (failed) reject(new Error('Usage reader stopped'))
      else resolve(null)
    }
    this.#pending.clear()
  }

  async close() {
    if (this.#closed) return
    this.#finish()
    await this.#worker.terminate()
  }
}
