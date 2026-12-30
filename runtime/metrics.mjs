import { createHash } from 'node:crypto'
import { closeSync, constants, fstatSync, lstatSync, openSync, readdirSync, readSync } from 'node:fs'
import { basename, join } from 'node:path'
import { StringDecoder } from 'node:string_decoder'

const minute = 60_000
const day = 24 * 60 * minute
const utc8 = 8 * 60 * minute
const maxLine = 8 * 1024 * 1024
const chunk = Buffer.alloc(256 * 1024)
const readFlags = constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK
const label = value => typeof value === 'string' && value.length <= 128 && value.trim()
  && !/[\u0000-\u001f]/.test(value) ? value.trim() : null
const finite = value => Number.isFinite(value) ? value : null

const number = value => Number.isFinite(value) ? Math.max(0, value) : 0
const count = usage => {
  const input = number(usage?.input_tokens)
  const output = number(usage?.output_tokens)
  return { input, cached: Math.min(input, number(usage?.cached_input_tokens)),
    output, reasoning: number(usage?.reasoning_output_tokens),
    total: number(usage?.total_tokens) || input + output }
}
const empty = () => count()
const add = (sum, item) => {
  for (const key of Object.keys(sum)) sum[key] += item[key]
  return sum
}
const context = (info, at) => {
  const limit = number(info?.model_context_window)
  if (!limit || !info.last_token_usage) return null
  const usage = info.last_token_usage
  const used = count(usage).total + (info.last_usage_includes_reasoning === false
    ? number(usage.reasoning_output_tokens) : 0)
  return { used, limit, percent: used / limit * 100, at }
}

function apply(state, row) {
  const p = row.payload
  const at = Date.parse(row.timestamp)
  if (!p || !Number.isFinite(at)) return
  if (row.type === 'session_meta') {
    state.id = label(p.id)?.toLowerCase()
    state.account = p.creator_account_id || null
    state.parent = label(p.source?.subagent?.thread_spawn?.parent_thread_id)?.toLowerCase() ?? null
    state.at = Math.max(state.at, at)
  }
  if (row.type === 'turn_context') state.model = label(p.model)
  if (row.type === 'token_usage_record' && p.usage) {
    const usage = count(p.usage)
    const key = p.response_id ? 'r:' + p.response_id : 't:' + (p.turn_id || '') + ':' + at
    if (state.records.has(key)) return
    const elapsed = at - (state.ready ?? state.lastResponse ?? at)
    const seconds = elapsed > 0 && elapsed < 30 * minute && usage.output ? elapsed / 1000 : null
    state.records.set(key, { at, usage, model: label(p.model) ?? state.model, seconds })
    state.ready = null
    state.lastResponse = at
    state.at = Math.max(state.at, at)
  }
  if (row.type !== 'event_msg') return
  switch (p.type) {
    case 'task_started':
      state.ready = at
      state.lastResponse = null
      state.toolIntervals = []
      state.running = true
      state.at = Math.max(state.at, at)
      break
    case 'item_completed': {
      const tool = ['CommandExecution', 'McpToolCall', 'DynamicToolCall', 'WebSearch', 'FileChange',
        'ImageView', 'CollabAgentToolCall', 'Extension'].includes(p.item?.type)
      if (tool && Number.isFinite(p.started_at_ms) && Number.isFinite(p.completed_at_ms)
        && p.completed_at_ms > p.started_at_ms) {
        state.toolIntervals.push([p.started_at_ms, p.completed_at_ms])
        state.ready = Math.max(state.ready ?? 0, p.completed_at_ms)
      }
      break
    }
    case 'task_complete':
    case 'turn_aborted':
      state.running = false
      state.completed = { at, wall: finite(p.duration_ms), ttft: finite(p.time_to_first_token_ms),
        tools: intervalDuration(state.toolIntervals) }
      state.at = Math.max(state.at, at)
      break
    case 'token_count': {
      if (p.rate_limits) {
        state.limits.set(label(p.rate_limits.limit_id) || 'codex', { at, limits: p.rate_limits })
        state.at = Math.max(state.at, at)
      }
      if (!p.info?.last_token_usage) break
      const current = context(p.info, at)
      if (current) state.context = current
      const usage = count(p.info.last_token_usage)
      const total = count(p.info.total_token_usage)
      if (usage.total > 0 && total.total > 0) {
        const key = [total.input, total.cached, total.output, total.total].join(':')
        if (!state.legacy.has(key)) state.legacy.set(key, { at, usage, model: state.model, seconds: null })
        state.at = Math.max(state.at, at)
      }
      break
    }
  }
}

function intervalDuration(intervals) {
  let total = 0
  let end = 0
  for (const [start, finish] of intervals.sort((a, b) => a[0] - b[0])) {
    total += Math.max(0, finish - Math.max(end, start))
    end = Math.max(end, finish)
  }
  return total
}

function* logs(root) {
  let entries
  try {
    if (!lstatSync(root).isDirectory()) return
    entries = readdirSync(root, { withFileTypes: true })
  } catch (error) { if (skipFile(error)) return; throw error }
  for (const entry of entries) {
    const path = join(root, entry.name)
    if (entry.isDirectory()) yield* logs(path)
    else if (entry.isFile() && entry.name.endsWith('.jsonl')) yield path
  }
}

function parseLine(state, line) {
  const head = line.slice(0, 260)
  const type = /"type"\s*:\s*"([^"]+)"/.exec(head)?.[1]
  if (!['session_meta', 'turn_context', 'event_msg', 'token_usage_record'].includes(type)) return
  if (type === 'event_msg') {
    const event = /"payload"\s*:\s*\{\s*"type"\s*:\s*"([^"]+)"/.exec(head)?.[1]
    if (event && !['task_started', 'task_complete', 'turn_aborted', 'item_completed', 'token_count'].includes(event)) return
  }
  let row
  try { row = JSON.parse(line) } catch { return }
  apply(state, row)
}

function skipFile(error) {
  return ['ENOENT', 'ENOTDIR', 'ELOOP', 'EACCES', 'EPERM', 'EISDIR', 'ESTALE'].includes(error.code)
}

// A truncate-and-rewrite can leave the same inode with a larger file. Check both
// ends of the parsed prefix before treating growth as an append. Keep no raw sample.
function checkpoint(fd, offset) {
  const hash = createHash('sha256')
  for (const start of offset > 1024 ? [0, offset - 512] : [0]) {
    const length = offset > 1024 ? 512 : offset
    const bytes = readSync(fd, chunk, 0, length, start)
    hash.update(chunk.subarray(0, bytes))
  }
  return hash.digest('hex')
}

function isAppend(path, state) {
  const fd = openSync(path, readFlags)
  try { return state.checkpoint === checkpoint(fd, state.offset) }
  finally { closeSync(fd) }
}

function advance(path, state, size, headerOnly = false) {
  const fd = openSync(path, readFlags)
  try {
    const stat = fstatSync(fd)
    if (!stat.isFile() || state.ino !== stat.ino || state.dev !== stat.dev || stat.size < size) {
      throw Object.assign(new Error('Rollout changed'), { code: 'ESTALE' })
    }
    while (state.offset < size) {
      let bytes = readSync(fd, chunk, 0, Math.min(headerOnly ? 16384 : chunk.length, size - state.offset), state.offset)
      if (!bytes) break
      // Only inspect the session header on the first pass over unrelated files.
      if (headerOnly) {
        const newline = chunk.subarray(0, bytes).indexOf(10)
        if (newline !== -1) bytes = newline + 1
      }
      state.offset += bytes
      const lines = state.decoder.write(chunk.subarray(0, bytes)).split('\n')
      if (lines.length === 1) {
        if (!state.skip && state.tail.length + lines[0].length <= maxLine) state.tail += lines[0]
        else { state.skip = true; state.tail = '' }
        continue
      }
      if (!state.skip && state.tail.length + lines[0].length <= maxLine)
        parseLine(state, state.tail + lines[0])
      for (let i = 1; i < lines.length - 1; i++) parseLine(state, lines[i])
      state.tail = lines.at(-1)
      state.skip = false
      if (headerOnly) break
    }
    state.checkpoint = checkpoint(fd, state.offset)
  } finally { closeSync(fd) }
}

export class SessionIndex {
  #files = new Map()

  constructor(root) { this.root = root }

  // With a selection, parse the active rollouts and their descendants first.
  // Other history can be indexed in bounded slices between UI requests.
  refresh(selection = null) {
    const seen = new Set()
    const related = selection && new Set(selection)
    for (const folder of ['sessions', 'archived_sessions']) {
      for (const path of logs(join(this.root, folder))) {
        try {
          const stat = lstatSync(path)
          if (!stat.isFile()) continue
          seen.add(path)
          let state = this.#files.get(path)
          if (!state || state.dev !== stat.dev || state.ino !== stat.ino || state.size > stat.size
            || (state.size === stat.size && state.mtime !== stat.mtimeMs)
            || (state.size < stat.size && state.offset && !isAppend(path, state))) {
            state = { offset: 0, at: 0, ino: stat.ino, dev: stat.dev, tail: '', decoder: new StringDecoder('utf8'),
              records: new Map(), legacy: new Map(), limits: new Map(), toolIntervals: [] }
            this.#files.set(path, state)
          }
          state.size = stat.size
          state.mtime = stat.mtimeMs
          if (state.offset >= stat.size) continue
          const suffix = basename(path, '.jsonl').slice(-36).toLowerCase()
          if (!related || related.has(state.id) || related.has(suffix)) advance(path, state, stat.size)
          else if (!state.id && state.offset < maxLine) advance(path, state, Math.min(maxLine, stat.size), true)
        } catch (error) {
          if (!skipFile(error)) throw error
          this.#files.delete(path)
        }
      }
    }
    for (const path of this.#files.keys()) if (!seen.has(path)) this.#files.delete(path)
    if (!related) return
    let count
    do {
      count = related.size
      for (const state of this.#files.values()) {
        if (state.id && related.has(state.parent)) related.add(state.id)
      }
    } while (count !== related.size)
    for (const [path, state] of this.#files) {
      if (related.has(state.id)) this.#consume(path, state, state.size)
    }
  }

  #consume(path, state, end) {
    if (state.offset >= end) return
    try { advance(path, state, end) }
    catch (error) {
      if (!skipFile(error)) throw error
      this.#files.delete(path)
    }
  }

  get ready() {
    for (const state of this.#files.values()) if (state.offset < state.size) return false
    return true
  }

  warm(bytes = 4 * 1024 * 1024) {
    for (const [path, state] of this.#files) {
      if (bytes <= 0) return
      const amount = Math.min(bytes, state.size - state.offset)
      this.#consume(path, state, state.offset + amount)
      bytes -= amount
    }
  }

  sessions() {
    const result = new Map()
    for (const state of this.#files.values()) {
      if (!state.id) continue
      const existing = result.get(state.id)
      if (!existing) { result.set(state.id, state); continue }
      const freshest = state.at >= existing.at ? state : existing
      const older = freshest === state ? existing : state
      result.set(state.id, { ...freshest,
        records: new Map([...older.records, ...freshest.records]),
        legacy: new Map([...older.legacy, ...freshest.legacy]),
        limits: new Map([...older.limits, ...freshest.limits]),
      })
    }
    return result
  }
}

function* samples(session) {
  yield* session.records.values()
  if (!session.records.size) { yield* session.legacy.values(); return }
  let earliest = Infinity
  for (const item of session.records.values()) earliest = Math.min(earliest, item.at)
  // Legacy logging precedes response records. During modern logging the latter are authoritative.
  for (const item of session.legacy.values()) if (item.at < earliest) yield item
}

function quotaFor(sessions, account, now) {
  const snapshots = new Map()
  for (const session of sessions.values()) {
    if ((session.account ?? null) !== account) continue
    for (const [id, snapshot] of session.limits) {
      if ((snapshots.get(id)?.at ?? -1) < snapshot.at) snapshots.set(id, snapshot)
    }
  }
  return [...snapshots].sort(([a], [b]) => a === 'codex' ? -1 : b === 'codex' ? 1 : a.localeCompare(b))
    .flatMap(([id, { at, limits }]) => [limits.primary, limits.secondary].filter(window =>
      Number.isFinite(window?.used_percent)).map(window => {
      const reset = Number.isFinite(window.resets_at) ? window.resets_at * 1000 : null
      return { id, name: label(limits.limit_name) || id, minutes: finite(window.window_minutes),
        remaining: Math.max(0, Math.min(100, 100 - window.used_percent)), reset, at,
        expired: reset !== null && reset <= now }
    }))
}

export function summarize(sessions, selectedId, now = Date.now()) {
  const selected = sessions.get(selectedId)
  const recent = [...sessions.values()].filter(session => !session.parent)
    .sort((a, b) => b.at - a.at)
  const account = (selected ?? recent[0])?.account ?? null
  const related = new Set(selected ? [selected.id] : [])
  let grew
  do {
    grew = false
    for (const session of sessions.values()) {
      if ((session.account ?? null) === account && related.has(session.parent) && !related.has(session.id)) {
        related.add(session.id)
        grew = true
      }
    }
  } while (grew)

  const local = empty()
  const delegated = empty()
  const models = new Map()
  const d = new Date(now + utc8)
  const today = Math.floor((now + utc8) / day) * day - utc8
  const monday = today - ((d.getUTCDay() + 6) % 7) * day
  const month = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1) - utc8
  const history = { day: empty(), week: empty(), month: empty() }
  let timedTokens = 0
  let seconds = 0
  let last
  for (const session of sessions.values()) {
    if ((session.account ?? null) !== account) continue
    for (const item of samples(session)) {
      if (item.at >= today && item.at <= now) add(history.day, item.usage)
      if (item.at >= monday && item.at <= now) add(history.week, item.usage)
      if (item.at >= month && item.at <= now) add(history.month, item.usage)
      if (!related.has(session.id)) continue
      add(session === selected ? local : delegated, item.usage)
      const model = item.model ?? ''
      if (!models.has(model)) models.set(model, empty())
      add(models.get(model), item.usage)
      if (session === selected && item.seconds) {
        timedTokens += item.usage.output
        seconds += item.seconds
        if (!last || item.at >= last.at) last = item
      }
    }
  }
  const total = add(add(empty(), local), delegated)
  return {
    selected: selected?.id ?? null,
    model: selected?.model ?? null,
    running: selected?.running === true && now - selected.at < 30 * minute,
    usage: { ...total, local, delegated, agents: Math.max(0, related.size - 1),
      models: [...models].sort((a, b) => b[1].total - a[1].total) },
    speed: { average: seconds ? timedTokens / seconds : null,
      latest: last ? last.usage.output / last.seconds : null,
      modelMs: seconds ? Math.round(seconds * 1000) : null, ...selected?.completed },
    cache: { percent: total.input ? total.cached / total.input * 100 : null },
    context: selected?.context ?? null,
    quota: quotaFor(sessions, account, now),
    history,
    threads: recent.filter(session => (session.account ?? null) === account).slice(0, 40)
      .map(session => ({ id: session.id, model: session.model ?? null, at: session.at })),
  }
}
