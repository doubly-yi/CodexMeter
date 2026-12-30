import assert from 'node:assert/strict'
import { appendFileSync, mkdirSync, mkdtempSync, renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { setTimeout as delay } from 'node:timers/promises'
import { UsageReader } from '../runtime/usage.mjs'

const id = n => '12341234-abcd-7788-8888-' + String(n).padStart(12, '0')
const row = (type, payload) => JSON.stringify({ timestamp: new Date().toISOString(), type, payload }) + '\n'
const meta = (n, parent = 0, account = 'account-secret') => row('session_meta', {
  id: id(n), creator_account_id: account, source: parent
    ? { subagent: { thread_spawn: { parent_thread_id: id(parent) } } } : 'desktop',
})
const response = (count, key = 'response-1') => row('token_usage_record', {
  response_id: key, usage: { input_tokens: count - 1, output_tokens: 1 },
})
const filename = n => 'rollout-2026-12-02T00-01-02-' + id(n) + '.jsonl'

function fixture(t) {
  const path = mkdtempSync(join(tmpdir(), 'inline-reader-'))
  const reader = new UsageReader(path)
  t.after(async () => {
    await reader.close()
    rmSync(path, { recursive: true, force: true })
  })
  const live = join(path, 'sessions', '2026', '12', '02')
  const archived = join(path, 'archived_sessions')
  return { path, reader, live, archived, start() {
    mkdirSync(live, { recursive: true })
    mkdirSync(archived)
  } }
}

test('empty directories, unknown id, absent metadata and misleading file names never select a different thread', async t => {
  const { reader, live, start } = fixture(t)
  assert.equal(await reader.read([id(1)]), null)
  start()
  writeFileSync(join(live, filename(1)), meta(2) + response(123))
  writeFileSync(join(live, filename(3)), response(23))
  for (const candidates of [[], null, [id(1)], [id(3)], [id(4)], ['../' + id(2)], ['not-an-id']]) {
    assert.equal(await reader.read(candidates), null)
  }
  writeFileSync(join(live, filename(4)), meta(4) + response(90))
  assert.equal((await reader.read([id(1), id(4).toUpperCase()])).usage.total, 90)
})

test('first read includes archived, nested delegated usage, skips other accounts and reveals no history list', async t => {
  const { reader, live, archived, start } = fixture(t)
  start()
  const root = meta(1) + row('turn_context', { model: 'test' }) + response(77)
    + row('event_msg', { type: 'user_message', message: 'private body' })
    + row('event_msg', { type: 'token_count', rate_limits: { limit_id: 'codex',
      primary: { used_percent: 24, window_minutes: 300 }, extra: 'quota-secret' } })
  writeFileSync(join(live, filename(1)), root)
  writeFileSync(join(archived, 'copy.jsonl'), root)
  writeFileSync(join(archived, filename(2)), meta(2, 1) + response(5))
  writeFileSync(join(live, filename(3)), meta(3, 2) + response(10))
  writeFileSync(join(live, filename(4)), meta(4, 1, 'other') + response(100))
  const stats = await reader.read([id(1)])
  assert.equal(stats.selected, id(1))
  assert.equal(stats.usage.total, 92)
  assert.equal(stats.usage.local.total, 77)
  assert.equal(stats.usage.delegated.total, 15)
  assert.equal(stats.usage.agents, 2)
  assert.equal(stats.quota[0].remaining, 76)
  assert.equal('threads' in stats, false)
  assert.doesNotMatch(JSON.stringify(stats), /account-secret|quota-secret|private body|response-1/)
})

test('appends, partial lines, thread switches, archive move, replacement and deletion are reflected', async t => {
  const { reader, live, archived, start } = fixture(t)
  start()
  const a = join(live, filename(1))
  const b = join(live, filename(2))
  const dest = join(archived, 'moved.jsonl')
  writeFileSync(a, meta(1) + response(12))
  writeFileSync(b, meta(2) + response(18))
  const [first, second] = await Promise.all([reader.read([id(1)]), reader.read([id(2)])])
  assert.equal(first.usage.local.total, 12)
  assert.equal(second.usage.local.total, 18)
  const tail = response(99, 'another')
  appendFileSync(a, tail.slice(0, -1))
  assert.equal((await reader.read([id(1)])).usage.total, 12)
  appendFileSync(a, '\n')
  assert.equal((await reader.read([id(1)])).usage.total, 111)
  renameSync(a, dest)
  assert.equal((await reader.read([id(1)])).usage.total, 111)
  writeFileSync(dest, meta(1) + response(7))
  assert.equal((await reader.read([id(1)])).usage.total, 7)
  rmSync(dest)
  assert.equal(await reader.read([id(1)]), null)
})

test('longer in-place rewrites cannot assign a new thread’s usage to the previous id', async t => {
  const { reader, live, start } = fixture(t)
  start()
  const path = join(live, 'reused.jsonl')
  writeFileSync(path, meta(1) + response(100))
  assert.equal((await reader.read([id(1)])).usage.total, 100)
  writeFileSync(path, meta(2) + row('response_item', { text: 'x'.repeat(4096) }) + response(99, 'other'))
  assert.equal((await reader.read([id(2)]))?.usage.total, 99)
  assert.equal(await reader.read([id(1)]), null)
})

test('unrelated files warm incrementally and eventually contribute to history without leaking their ids', async t => {
  const { reader, live, start } = fixture(t)
  start()
  writeFileSync(join(live, filename(1)), meta(1) + response(10))
  writeFileSync(join(live, filename(2)), meta(2) + row('response_item', { value: 'a'.repeat(5 * 1024 * 1024) }) + response(11))
  let stats = await reader.read([id(1)])
  assert.equal(stats.historyReady, false)
  assert.equal(stats.usage.total, 10)
  for (let i = 0; !stats.historyReady && i < 100; i++) {
    await delay(20)
    stats = await reader.read([id(1)])
  }
  assert.equal(stats.historyReady, true)
  assert.equal(stats.history.day.total, 21)
  assert.equal(JSON.stringify(stats).includes(id(2)), false)
  appendFileSync(join(live, filename(2)), response(7, 'increment'))
  const updated = await reader.read([id(1)])
  assert.equal(updated.historyReady, true)
  assert.equal(updated.history.day.total, 28)
  assert.equal(updated.usage.total, 10)
})

test('ignores symlinks and resolves pending work safely when closed', async t => {
  const { path, reader, live, start } = fixture(t)
  start()
  const secret = join(path, 'outside.jsonl')
  writeFileSync(secret, meta(1) + response(5))
  symlinkSync(secret, join(live, filename(1)))
  assert.equal(await reader.read([id(1)]), null)
  const request = reader.read([id(1)])
  await reader.close()
  assert.equal(await request, null)
  assert.equal(await reader.read([id(1)]), null)
})
