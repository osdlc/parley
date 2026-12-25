/**
 * The change log (lib/event-log.ts): sequence numbers that survive a restart, ops sent again by
 * cid, retention, and the reset for a cursor the log cannot serve. And the server's use of it:
 * `GET /log/<id>` sends the ops after a cursor, an edit made while the server was down becomes one
 * op, and a deleted log is a reset.
 */
import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterEach, beforeEach, expect, test, vi } from 'vitest'

import { startServer, type Server } from '../src/commands/serve.ts'
import { answersOp } from '../src/lib/answers-op.ts'
import { folderKey, logsDir } from '../src/lib/answers-file.ts'
import { EventLog, MAX_OP_BYTES } from '../src/lib/event-log.ts'

let tmp: string
beforeEach(() => {
  tmp = mkdtempSync(join(tmpdir(), 'parley-log-'))
})
afterEach(() => rmSync(tmp, { recursive: true, force: true }))

const op = (h: string) => ({ h })

test('ops take seq 1, 2, 3 in the op envelope', () => {
  const log = EventLog.open(join(tmp, 'a.jsonl'))
  const a = log.append('ans', op('x'), 'c1')
  const b = log.append('doc', op('y'))
  expect(a).toEqual({
    seq: 1,
    cid: 'c1',
    v: 1,
    lane: 'ans',
    at: expect.stringMatching(/^20\d\d-/),
    op: { h: 'x' },
  })
  expect([b.seq, b.lane, log.head]).toEqual([2, 'doc', 2])
  expect(log.after(0)?.ops.map((o) => o.seq)).toEqual([1, 2])
  expect(log.after(1)?.ops.map((o) => o.seq)).toEqual([2])
  expect(log.after(2)?.ops).toEqual([])
})

test('a repeated cid returns the stored op and appends nothing', () => {
  const file = join(tmp, 'a.jsonl')
  const log = EventLog.open(file)
  const first = log.append('ans', op('x'), 'same')
  const again = log.append('ans', op('other'), 'same')
  expect(again).toBe(first)
  expect(log.head).toBe(1)
  expect(readFileSync(file, 'utf8').trim().split('\n')).toHaveLength(2) // header and one op
})

test('seq and cids survive a restart', () => {
  const file = join(tmp, 'a.jsonl')
  const one = EventLog.open(file)
  one.append('ans', op('x'), 'c1')
  one.append('doc', op('y'), 'c2')
  const two = EventLog.open(file)
  expect([two.id, two.head, two.last('ans'), two.last('doc')]).toEqual([one.id, 2, 'x', 'y'])
  expect(two.append('ans', op('z'), 'c1').seq).toBe(1) // idempotent across the restart
  expect(two.append('ans', op('z')).seq).toBe(3)
  expect(
    EventLog.open(file)
      .after(1)
      ?.ops.map((o) => o.seq),
  ).toEqual([2, 3])
})

test('a torn last line is dropped and the next op follows the last whole one', () => {
  const file = join(tmp, 'a.jsonl')
  const one = EventLog.open(file)
  one.append('ans', op('x'))
  writeFileSync(file, readFileSync(file, 'utf8') + '{"seq":2,"cid":"t')
  const two = EventLog.open(file)
  expect(two.head).toBe(1)
  expect(two.append('ans', op('y')).seq).toBe(2)
  expect(EventLog.open(file).head).toBe(2)
})

test('retention keeps the last ops; an older cursor is a reset, the base is not', () => {
  const file = join(tmp, 'a.jsonl')
  const log = EventLog.open(file, 3)
  for (let i = 1; i <= 7; i++) log.append(i % 2 ? 'ans' : 'doc', op(`h${i}`))
  log.flush()
  // 7 > 2 * 3 compacted to the last 3: ops 5, 6, 7 and a base of 4.
  expect(log.after(4)?.ops.map((o) => o.seq)).toEqual([5, 6, 7])
  expect(log.after(3)).toBeUndefined()
  expect(log.after(0)).toBeUndefined()
  // The hashes of the dropped ops are kept, so a restart still knows what each file looked like.
  const again = EventLog.open(file, 3)
  expect([again.head, again.last('ans'), again.last('doc'), again.after(4)?.ops.length]).toEqual([
    7,
    'h7',
    'h6',
    3,
  ])
  expect(readFileSync(file, 'utf8').trim().split('\n')).toHaveLength(4)
})

test('a log file deleted while the log is open is written again, with a header and a new id', () => {
  const file = join(tmp, 'a.jsonl')
  const log = EventLog.open(file)
  log.append('ans', op('x'))
  const before = log.id
  rmSync(file)
  log.append('ans', op('y'))
  expect(log.id).not.toBe(before)
  const again = EventLog.open(file)
  expect([again.id, again.head, again.last('ans')]).toEqual([log.id, 2, 'y'])
  expect(again.after(1, before)).toBeUndefined()
  expect(readFileSync(file, 'utf8').split('\n')[0]).toContain(again.id)
})

test('a failed write is said once, marks the log broken, and the next good write starts a new id', () => {
  const file = join(tmp, 'a.jsonl')
  const said = vi.spyOn(process.stderr, 'write').mockImplementation(() => true)
  try {
    const log = EventLog.open(file)
    log.append('ans', op('x'))
    const before = log.id
    // The file becomes a directory: appending to it fails.
    rmSync(file)
    mkdirSync(file)
    log.append('ans', op('y'))
    log.append('ans', op('z'))
    expect(said.mock.calls.filter((c) => String(c[0]).includes('cannot write')).length).toBe(1)
    expect(log.id).toBe(before) // no good write yet: nothing was claimed under a new id
    rmSync(file, { recursive: true })
    log.append('ans', op('w'))
    expect(log.id).not.toBe(before)
    const again = EventLog.open(file)
    expect([again.id, again.head, again.last('ans')]).toEqual([log.id, 4, 'w'])
    expect(again.after(1, before)).toBeUndefined()
    expect(statSync(file).mode & 0o777).toBe(0o600)
  } finally {
    said.mockRestore()
  }
})

test('a torn last line is cut when the log is opened, under a new id', () => {
  const file = join(tmp, 'a.jsonl')
  const one = EventLog.open(file)
  one.append('ans', op('x'))
  writeFileSync(file, readFileSync(file, 'utf8') + '{"seq":2,"cid":"t')
  const two = EventLog.open(file)
  expect(two.id).not.toBe(one.id)
  expect(readFileSync(file, 'utf8').endsWith('\n')).toBe(true)
  expect(readFileSync(file, 'utf8').trim().split('\n')).toHaveLength(2)
})

test('the byte cap drops the oldest ops; an op that is too big is a reset marker', () => {
  const file = join(tmp, 'a.jsonl')
  const log = EventLog.open(file, 500, 600)
  for (let i = 1; i <= 8; i++) log.append('ans', { h: `h${i}`, pad: 'x'.repeat(100) })
  expect(log.head).toBe(8)
  const got = log.after(log.head - 2)
  expect(got?.ops.length).toBe(2)
  expect(log.after(0)).toBeUndefined() // the first ops are gone
  const big = EventLog.open(join(tmp, 'b.jsonl'))
  big.append('ans', op('a'))
  big.append('ans', { h: 'b', full: 'x'.repeat(MAX_OP_BYTES) })
  big.append('ans', op('c'))
  expect(big.after(0)).toBeUndefined() // behind the big op: resync from the state
  expect(big.after(1)).toBeUndefined()
  expect(big.after(2)?.ops.map((o) => o.seq)).toEqual([3])
  expect(readFileSync(join(tmp, 'b.jsonl'), 'utf8').length).toBeLessThan(MAX_OP_BYTES)
})

test('past 1000 ops the file is rewritten to the last 500, and a restart keeps seq and the hashes', () => {
  const file = join(tmp, 'a.jsonl')
  const log = EventLog.open(file)
  for (let i = 1; i <= 1001; i++) log.append(i % 2 ? 'ans' : 'doc', op(`h${i}`))
  log.flush()
  const lines = readFileSync(file, 'utf8').trim().split('\n')
  expect(lines).toHaveLength(501)
  const again = EventLog.open(file)
  expect([again.id, again.head, again.last('ans'), again.last('doc')]).toEqual([
    log.id,
    1001,
    'h1001',
    'h1000',
  ])
  expect(again.after(501)?.ops).toHaveLength(500)
  expect(again.after(500)).toBeUndefined()
  expect(again.append('ans', op('next')).seq).toBe(1002)
})

test('after pages: at most `limit` ops, and whether more follow', () => {
  const log = EventLog.open(join(tmp, 'a.jsonl'))
  for (let i = 1; i <= 5; i++) log.append('ans', op(`h${i}`))
  const page = log.after(1, null, 2)!
  expect([page.ops.map((o) => o.seq), page.more]).toEqual([[2, 3], true])
  expect(log.after(3, null, 2)).toMatchObject({ more: false })
})

test('a cursor ahead of the head, from another log, or not a number is a reset', () => {
  const log = EventLog.open(join(tmp, 'a.jsonl'))
  log.append('ans', op('x'))
  expect(log.after(2)).toBeUndefined()
  expect(log.after(1, 'some-other-log')).toBeUndefined()
  expect(log.after(Number.NaN)).toBeUndefined()
  expect(log.after(1, log.id)?.ops).toEqual([])
  // A deleted file is a new log: the old cursor no longer matches.
  rmSync(join(tmp, 'a.jsonl'))
  expect(EventLog.open(join(tmp, 'a.jsonl')).id).not.toBe(log.id)
})

test('answersOp: a change is the fields, entries and comments that differ', () => {
  const a = {
    doc: 'd',
    verdict: 'reviewing',
    comments: [{ id: 'c1', text: 'a' }],
    choices: { q1: { selected: ['x'] }, q2: { selected: [] } },
    seen: { q1: 'h' },
  }
  expect(answersOp(a, JSON.parse(JSON.stringify(a)))).toBeUndefined()
  const b = {
    ...a,
    verdict: 'approved',
    comments: [
      { id: 'c1', text: 'a' },
      { id: 'c2', text: 'b' },
    ],
    choices: { q1: { selected: ['y'] } },
    finished: 't',
  }
  expect(answersOp(a, b)).toEqual({
    s: { verdict: 'approved', finished: 't' },
    m: {
      comments: { c2: { id: 'c2', text: 'b' } },
      choices: { q1: { selected: ['y'] }, q2: null },
    },
  })
  expect(answersOp(b, { doc: 'd' })).toMatchObject({
    s: { verdict: null },
    m: { comments: { c1: null } },
  })
  // A new comment that is not last, moved comments, or a null value cannot be said as a keyed change.
  const mid = { comments: [{ id: 'a' }, { id: 'n' }, { id: 'b' }] }
  expect(answersOp({ comments: [{ id: 'a' }, { id: 'b' }] }, mid)).toEqual({ full: mid })
  const two = { comments: [{ id: 'a' }, { id: 'b' }] }
  expect(answersOp(two, { comments: [{ id: 'b' }, { id: 'a' }] })).toEqual({
    full: { comments: [{ id: 'b' }, { id: 'a' }] },
  })
  expect(answersOp({ x: 1 }, { x: null })).toEqual({ full: { x: null } })
})

// ---- the server's use of the log

const DOC = { id: 'demo', title: 'Demo', created: '2026-10-22', blocks: [] }
const empty = { doc: 'demo', updated: 't', verdict: 'reviewing', comments: [], choices: {} }
let server: Server | undefined
afterEach(async () => {
  await server?.close()
  server = undefined
})

async function start(dir: string): Promise<string> {
  server = startServer({ dir, port: 0, root: tmp, watch: { pollMs: 50 } })
  return `http://127.0.0.1:${await server.ready}`
}
const get = async (url: string) => {
  const r = await fetch(url)
  return { j: (await r.json()) as Record<string, any>, h: r.headers }
}
const put = (base: string, answers: unknown, etag: string, cid?: string) =>
  fetch(`${base}/a/demo`, {
    method: 'PUT',
    headers: {
      'content-type': 'application/json',
      'if-match': etag,
      ...(cid ? { 'parley-cid': cid } : {}),
    },
    body: JSON.stringify(answers),
  })

test('GET /log sends the ops after the cursor; a save is one op the saving page already holds', async () => {
  const dir = join(tmp, 'docs')
  mkdirSync(dir)
  writeFileSync(join(dir, 'demo.json'), JSON.stringify(DOC))
  const base = await start(dir)
  const first = await fetch(`${base}/a/demo`)
  const seq0 = Number(first.headers.get('parley-seq'))
  const log = first.headers.get('parley-log')!
  const saved = await put(
    base,
    { ...empty, comments: [{ id: 'c1', node: 'n', text: 'hi', at: 't' }] },
    first.headers.get('etag')!,
  )
  expect(saved.status).toBe(200)
  expect(Number(saved.headers.get('parley-seq'))).toBe(seq0 + 1)
  const { j } = await get(`${base}/log/demo?after=${seq0}&log=${log}`)
  expect(j.reset).toBeUndefined()
  expect(j.ops).toHaveLength(1)
  expect(j.ops[0]).toMatchObject({ seq: seq0 + 1, lane: 'ans', v: 1 })
  expect(Object.keys(j.ops[0].op.m)).toEqual(['comments'])
  expect(j.ops[0].op.m.comments.c1.text).toBe('hi')
  // Caught up: no ops.
  expect((await get(`${base}/log/demo?after=${j.head}&log=${log}`)).j.ops).toEqual([])
})

test('the same cid sent twice stores one change', async () => {
  const dir = join(tmp, 'docs')
  mkdirSync(dir)
  writeFileSync(join(dir, 'demo.json'), JSON.stringify(DOC))
  const base = await start(dir)
  const first = await fetch(`${base}/a/demo`)
  const etag = first.headers.get('etag')!
  const body = { ...empty, comments: [{ id: 'c1', node: 'n', text: 'hi', at: 't' }] }
  const one = await put(base, body, etag, 'cid-1')
  const head = one.headers.get('parley-seq')
  // The retry still holds the old ETag: it is answered with the current answers, not a 409.
  const two = await put(base, body, etag, 'cid-1')
  expect(two.status).toBe(200)
  expect(two.headers.get('parley-seq')).toBe(head)
  expect(((await two.json()) as { comments: unknown[] }).comments).toHaveLength(1)
})

test('seq survives a server restart, and an edit made while it was down is one op', async () => {
  const dir = join(tmp, 'docs')
  mkdirSync(dir)
  writeFileSync(join(dir, 'demo.json'), JSON.stringify(DOC))
  let base = await start(dir)
  const a = await fetch(`${base}/a/demo`)
  const seq0 = Number(a.headers.get('parley-seq'))
  const log = a.headers.get('parley-log')!
  await server!.close()
  // A restart with the files unchanged adds no op.
  base = await start(dir)
  const same = await fetch(`${base}/a/demo`)
  expect([same.headers.get('parley-seq'), same.headers.get('parley-log')]).toEqual([
    String(seq0),
    log,
  ])
  await server!.close()
  const edited = { ...empty, verdict: 'approved', finished: 't2' }
  writeFileSync(join(dir, 'demo.answers.json'), JSON.stringify(edited))
  base = await start(dir)
  const { j, h } = await get(`${base}/log/demo?after=${seq0}&log=${log}`)
  expect(h.get('parley-log')).toBe(log)
  expect(j.reset).toBeUndefined()
  expect(j.ops.map((o: { seq: number }) => o.seq)).toEqual([seq0 + 1])
  // The server forgot the answers it last logged, so the op is the whole file.
  expect(j.ops[0].op.full).toEqual(edited)
})

test('a deleted log, or a cursor ahead of the head, gets the answers to start from', async () => {
  const dir = join(tmp, 'docs')
  mkdirSync(dir)
  writeFileSync(join(dir, 'demo.json'), JSON.stringify(DOC))
  writeFileSync(join(dir, 'demo.answers.json'), JSON.stringify({ ...empty, verdict: 'approved' }))
  const base = await start(dir)
  const a = await fetch(`${base}/a/demo`)
  const head = Number(a.headers.get('parley-seq'))
  const ahead = (await get(`${base}/log/demo?after=${head + 5}&log=${a.headers.get('parley-log')}`))
    .j
  expect(ahead.reset).toBe(true)
  expect(ahead.state.verdict).toBe('approved')
  const other = (await get(`${base}/log/demo?after=${head}&log=not-this-log`)).j
  expect(other.reset).toBe(true)
  // No cursor is cursor 0: every op the log holds.
  expect((await get(`${base}/log/demo`)).j.ops.length).toBeGreaterThan(0)
  expect((await fetch(`${base}/log/missing?after=0`)).status).toBe(404)
})

test('on the network (--host) the log needs the link token like every route', async () => {
  const dir = join(tmp, 'docs')
  mkdirSync(dir)
  writeFileSync(join(dir, 'demo.json'), JSON.stringify(DOC))
  server = startServer({ dir, port: 0, root: tmp, host: '0.0.0.0', token: 'secret' })
  const port = await server.ready
  const base = `http://127.0.0.1:${port}`
  expect((await fetch(`${base}/log/demo?after=0`)).status).toBe(401)
  const ok = await fetch(`${base}/log/demo?after=0`, {
    headers: { cookie: `parley-${port}=secret` },
  })
  expect(ok.status).toBe(200)
  expect(((await ok.json()) as { ops?: unknown[] }).ops).toBeDefined()
})

test('GET /log on a broken answers file is a reset with no state and says why, not a 500', async () => {
  const dir = join(tmp, 'docs')
  mkdirSync(dir)
  writeFileSync(join(dir, 'demo.json'), JSON.stringify(DOC))
  writeFileSync(join(dir, 'demo.answers.json'), '{ not json')
  const base = await start(dir)
  // Only the document's own op is logged; the broken answers file is not.
  const r = await fetch(`${base}/log/demo?after=1`)
  expect(r.status).toBe(200)
  expect(r.headers.get('parley-broken')).toContain('JSON')
  expect(((await r.json()) as { ops?: unknown[] }).ops).toEqual([])
  const reset = (await get(`${base}/log/demo?after=99`)).j
  expect([reset.reset, reset.state]).toEqual([true, null])
})

test('a log deleted while the server runs is a new log id: the old cursor resets', async () => {
  const dir = join(tmp, 'docs')
  mkdirSync(dir)
  writeFileSync(join(dir, 'demo.json'), JSON.stringify(DOC))
  const base = await start(dir)
  const a = await fetch(`${base}/a/demo`)
  const [log, seq] = [a.headers.get('parley-log')!, a.headers.get('parley-seq')!]
  const saved = await put(base, { ...empty, verdict: 'approved' }, a.headers.get('etag')!)
  expect(saved.status).toBe(200)
  rmSync(logsDir(), { recursive: true, force: true })
  const edited = await put(
    base,
    { ...empty, verdict: 'approved', summary: 's' },
    saved.headers.get('etag')!,
  )
  expect(edited.status).toBe(200)
  const now = edited.headers.get('parley-log')
  expect(now).not.toBe(log)
  const { j } = await get(`${base}/log/demo?after=${seq}&log=${log}`)
  expect([j.reset, j.state.summary]).toEqual([true, 's'])
})

test('a log is made only for a served document, 0600, and the logs of removed documents go at start', async () => {
  const dir = join(tmp, 'docs')
  mkdirSync(dir)
  writeFileSync(join(dir, 'demo.json'), JSON.stringify(DOC))
  writeFileSync(join(dir, 'gone.json'), JSON.stringify({ ...DOC, id: 'gone' }))
  let base = await start(dir)
  await fetch(`${base}/a/demo`)
  await fetch(`${base}/a/gone`)
  await server!.close()
  const key = folderKey(dir)
  const files = () => readdirSync(join(logsDir(), key)).sort()
  expect(files()).toEqual(['demo.jsonl', 'gone.jsonl'])
  expect(statSync(join(logsDir(), key, 'demo.jsonl')).mode & 0o777).toBe(0o600)
  rmSync(join(dir, 'gone.json'))
  // An answers file with no document beside it gets no log when it changes.
  base = await start(dir)
  writeFileSync(join(dir, 'stray.answers.json'), JSON.stringify({ ...empty, doc: 'stray' }))
  await new Promise((r) => setTimeout(r, 400))
  expect(files()).toEqual(['demo.jsonl'])
})

test('events carry seq and the log id; limit pages /log and the seq sent stops at the page', async () => {
  const dir = join(tmp, 'docs')
  mkdirSync(dir)
  writeFileSync(join(dir, 'demo.json'), JSON.stringify(DOC))
  const base = await start(dir)
  const ctrl = new AbortController()
  const res = await fetch(`${base}/events`, { signal: ctrl.signal })
  const reader = res.body!.getReader()
  const a = await fetch(`${base}/a/demo`)
  let etag = a.headers.get('etag')!
  const log = a.headers.get('parley-log')!
  const seq0 = Number(a.headers.get('parley-seq'))
  for (const v of ['approved', 'reviewing', 'approved']) {
    const r = await put(base, { ...empty, verdict: v }, etag)
    etag = r.headers.get('etag')!
  }
  let text = ''
  for (let i = 0; i < 20 && !text.includes('"answers"'); i++)
    text += new TextDecoder().decode((await reader.read()).value)
  ctrl.abort()
  const ev = JSON.parse(
    text
      .split('\n')
      .find((l) => l.includes('"answers"'))!
      .slice(6),
  )
  expect([ev.kind, ev.id, ev.log, typeof ev.seq]).toEqual(['answers', 'demo', log, 'number'])
  const r = await fetch(`${base}/log/demo?after=${seq0}&log=${log}&limit=2`)
  const j = (await r.json()) as { ops: { seq: number }[]; more: boolean }
  expect([j.ops.map((o) => o.seq), j.more, r.headers.get('parley-seq')]).toEqual([
    [seq0 + 1, seq0 + 2],
    true,
    String(seq0 + 2),
  ])
})

test('a change written to the answers file while the server runs becomes an op on the next ask', async () => {
  const dir = join(tmp, 'docs')
  mkdirSync(dir)
  writeFileSync(join(dir, 'demo.json'), JSON.stringify(DOC))
  const base = await start(dir)
  const a = await fetch(`${base}/a/demo`)
  const [log, seq] = [a.headers.get('parley-log')!, a.headers.get('parley-seq')!]
  writeFileSync(join(dir, 'demo.answers.json'), JSON.stringify({ ...empty, verdict: 'approved' }))
  const { j } = await get(`${base}/log/demo?after=${seq}&log=${log}`)
  expect(j.ops).toHaveLength(1)
  expect(j.ops[0].op.s.verdict).toBe('approved')
})
