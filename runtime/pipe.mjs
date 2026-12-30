// Chromium's private transport uses NUL-separated UTF-8 JSON on descriptors 3/4.
// It needs no HTTP listener, persistent server, browser profile changes or port.
import { spawn } from 'node:child_process'

export function startClient(executable, args, options = {}) {
  return spawn(executable, [...args, '--remote-debugging-pipe'], {
    ...options, shell: false, stdio: ['ignore', 'ignore', 'ignore', 'pipe', 'pipe'],
  })
}

export class DebugPipe {
  #next = 0
  #buffer = ''
  #pending = new Map()
  #writer
  #closed = false
  get closed() { return this.#closed }

  constructor(child) {
    this.#writer = child.stdio[3]
    const reader = child.stdio[4]
    const close = () => this.#finish()
    reader.setEncoding('utf8')
    reader.on('data', chunk => this.#parse(chunk))
    for (const source of [child, reader, this.#writer]) source.on('error', close)
    reader.once('end', close)
    reader.once('close', close)
    child.once('exit', close)
  }

  #parse(chunk) {
    if (this.#closed) return
    this.#buffer += chunk
    let end
    while ((end = this.#buffer.indexOf('\0')) !== -1) {
      const line = this.#buffer.slice(0, end)
      this.#buffer = this.#buffer.slice(end + 1)
      let message
      try { message = JSON.parse(line) } catch { continue }
      const request = this.#pending.get(message?.id)
      if (!request || message.sessionId !== request.session) continue
      this.#pending.delete(message.id)
      clearTimeout(request.timer)
      // Don't pass error text or expressions from the renderer to logs.
      if (message.error) request.reject(new Error('Protocol command failed'))
      else request.resolve(message.result ?? {})
    }
    if (this.#buffer.length > 16 * 1024 * 1024) this.#finish()
  }

  #finish() {
    if (this.#closed) return
    this.#closed = true
    this.#buffer = ''
    for (const { timer, reject } of this.#pending.values()) {
      clearTimeout(timer)
      reject(new Error('Client closed'))
    }
    this.#pending.clear()
  }

  call(method, params = {}, sessionId, timeout = 3500) {
    if (this.#closed) return Promise.reject(new Error('Client closed'))
    const id = ++this.#next
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.#pending.delete(id)
        reject(new Error('Client timeout'))
      }, timeout)
      this.#pending.set(id, { resolve, reject, timer, session: sessionId })
      const request = JSON.stringify({ id, method, params, sessionId }) + '\0'
      this.#writer.write(request, error => { if (error) this.#finish() })
    })
  }
}
