/**
 * One writer for the answers file. Saves from several tabs, agent changes from the CLI and a crash
 * mid-write never lose an answer or a reply: with a server running (it owns every write) and
 * without one (the CLI takes the lock file). Spawns the real CLI, so the writers are separate
 * processes as they are in use.
 */
// Long-lived process management: a process that holds the lock, and a writer killed mid-write,
// need their pids, which the capture-only command seam does not give; one-shot runs use the seam.
import { spawn } from 'node:child_process'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  realpathSync,
  rmSync,
  statSync,
  utimesSync,
  writeFileSync,
} from 'node:fs'
import { createServer as httpServer } from 'node:http'
import { createServer, type Socket } from 'node:net'
import { hostname, tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'

import { afterEach, beforeEach, describe, expect, test } from 'vitest'
import { spawnRunnerAsync } from '@osdlc/command-seam'

import { applyAgentChange, sendAgentChange } from '../src/lib/agent-change.ts'
import {
  BrokenAnswersError,
  checkAnswersShape,
  runningServer,
  serverFile,
  updateAnswersFile,
} from '../src/lib/answers-file.ts'
import { HOST, LockTimeoutError, withFileLock } from '../src/lib/file-lock.ts'
import { sentItems } from '../src/lib/answers.ts'
import type { Answers, Message, Question } from '../src/lib/doc.ts'
import { emptyAnswers } from '../src/lib/doc.ts'
import { recordAnswers } from '../src/lib/lifecycle.ts'
import { startServer, type Server } from '../src/commands/serve.ts'
import { NODE_TS } from './node-ts.ts'

const SRC = join(import.meta.dirname, '../src')
const ENTRY = join(import.meta.dirname, '../scripts/bundle-entry.ts')
const node = spawnRunnerAsync(process.execPath)
const DOC = {
  id: 'demo',
  title: 'Demo',
  created: '2026-10-16',
  blocks: [{ type: 'prose', id: 'p1', text: 'Hello.' }],
  questions: [
    { id: 'why', kind: 'text', prompt: 'Why?' },
    { id: 'how', kind: 'single', prompt: 'How?', options: [{ id: 'a', title: 'A' }] },
  ],
}
const T0 = '2026-10-16T00:00:00.000Z'
/** A sent comment, padded so each write of the file takes a while. */
const padded = (id: string): Answers['comments'][number] => ({
  id,
  node: 'p1',
  text: 'x'.repeat(200_000),
  at: T0,
  sent: T0,
})

let dir: string
let server: Server | undefined
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'parley-one-writer-'))
  writeFileSync(join(dir, 'demo.json'), JSON.stringify(DOC))
})
afterEach(async () => {
  await server?.close()
  server = undefined
  rmSync(dir, { recursive: true, force: true })
})

const FILE = () => join(dir, 'demo.answers.json')
/** Answers files a reply cannot go into: what is wrong, the file's text, and the thread replied to. */
const BROKEN = (c1: object): [string, string, string][] => {
  const good = { ...emptyAnswers('demo'), comments: [c1] }
  return [
    ['not JSON', '{"doc":"demo",', 'c1'],
    ['comments [null]', JSON.stringify({ ...good, comments: [null] }), 'c1'],
    ['choices.why "x"', JSON.stringify({ ...good, choices: { why: 'x' } }), 'why'],
    ['replies [null]', JSON.stringify({ ...good, comments: [{ ...c1, replies: [null] }] }), 'c1'],
    ['replies "x"', JSON.stringify({ ...good, comments: [{ ...c1, replies: 'x' }] }), 'c1'],
    ['choices null', JSON.stringify({ ...good, choices: null }), 'c1'],
    ['choices []', JSON.stringify({ ...good, choices: [] }), 'c1'],
    ['a choice without selected', JSON.stringify({ ...good, choices: { why: { at: T0 } } }), 'why'],
    ['a list', '[]', 'c1'],
    ['null', 'null', 'c1'],
  ]
}
const onDisk = () => JSON.parse(readFileSync(FILE(), 'utf8')) as Answers
const cli = (...args: string[]) =>
  node.run([...NODE_TS, ENTRY, 'answers', 'demo', dir, ...args], { cwd: dir })
const serve = async (now?: () => Date) => {
  server = startServer({ dir, port: 0, root: dir, now })
  return `http://127.0.0.1:${await server.ready}`
}
const seed = () =>
  writeFileSync(FILE(), JSON.stringify({ ...emptyAnswers('demo'), comments: [padded('c1')] }))
/** A lock as a parley process writes it: its pid, its host and a token. */
const lockOf = (pid: number, host = hostname()) =>
  JSON.stringify({ pid, host, token: `t${pid}` }) + '\n'
const replies = (a: Answers, id = 'c1') =>
  (a.comments.find((c) => c.id === id)?.replies ?? []).filter((m) => m.from === 'agent')

/**
 * A save as the page makes it: read, edit, send with the version read. A stale one is refused, so
 * it reads again and re-applies its edit.
 */
async function saveEdit(base: string, edit: (a: Answers) => void): Promise<number> {
  for (let i = 1; i <= 100; i++) {
    const got = await fetch(`${base}/a/demo`)
    const version = got.headers.get('etag') ?? ''
    const a = (await got.json()) as Answers
    edit(a)
    const r = await fetch(`${base}/a/demo`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json', 'if-match': version },
      body: JSON.stringify(a),
    })
    await r.text()
    if (r.status === 200) return i
    if (r.status !== 409) throw new Error(`PUT answered ${r.status}`)
    // Another writer got in first. A short random pause, so two tight loops cannot keep refusing
    // each other.
    await sleep(Math.random() * 20)
  }
  throw new Error('no save got through in 100 tries')
}

describe('with a server running', () => {
  test('a save based on an older version is refused with the current answers; nothing is lost', async () => {
    const base = await serve()
    const first = await fetch(`${base}/a/demo`)
    const version = first.headers.get('etag')!
    const put = (c: string) =>
      fetch(`${base}/a/demo`, {
        method: 'PUT',
        headers: { 'content-type': 'application/json', 'if-match': version },
        body: JSON.stringify({
          ...emptyAnswers('demo'),
          comments: [{ id: c, node: 'p1', text: c, at: T0 }],
        }),
      })
    // Two tabs, both last read the empty answers: the first save lands, the second is stale.
    const a = await put('c1')
    expect(a.status).toBe(200)
    expect(a.headers.get('etag')).not.toBe(version)
    const b = await put('c2')
    expect(b.status).toBe(409)
    expect(((await b.json()) as Answers).comments.map((c) => c.id)).toEqual(['c1'])
    expect(b.headers.get('etag')).toBe(a.headers.get('etag'))
    expect(onDisk().comments.map((c) => c.id)).toEqual(['c1'])
    // The second tab re-reads and re-applies its comment.
    await saveEdit(base, (x) => x.comments.push({ id: 'c2', node: 'p1', text: 'c2', at: T0 }))
    expect(onDisk().comments.map((c) => c.id)).toEqual(['c1', 'c2'])
  })

  test('a save that names no version is refused', async () => {
    const base = await serve()
    const r = await fetch(`${base}/a/demo`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(emptyAnswers('demo')),
    })
    expect(r.status).toBe(428)
    expect(existsSync(FILE())).toBe(false)
  })

  test('ten tabs saving at once each keep their comment', async () => {
    const base = await serve()
    await Promise.all(
      Array.from({ length: 10 }, (_, i) =>
        saveEdit(base, (a) => a.comments.push({ id: `c${i}`, node: 'p1', text: `${i}`, at: T0 })),
      ),
    )
    expect(
      onDisk()
        .comments.map((c) => c.id)
        .sort(),
    ).toEqual(Array.from({ length: 10 }, (_, i) => `c${i}`).sort())
  })

  test('40 agent replies sent while the page saves all land, in order, and the CLI says so', async () => {
    const base = await serve()
    await saveEdit(base, (a) => a.comments.push(padded('c1')))
    // Two tabs saving as fast as they can: each marks a question seen, over and over.
    let stop = false
    const tab = async (q: string) => {
      for (let n = 0; !stop; n++) await saveEdit(base, (a) => (a.seen = { ...a.seen, [q]: `${n}` }))
    }
    const tabs = [tab('why'), tab('how')]
    const codes: number[] = []
    try {
      for (let i = 1; i <= 40; i++)
        codes.push((await cli('--reply', 'c1', '--text', `r${i}`)).exitCode)
    } finally {
      stop = true
    }
    await Promise.all(tabs)
    expect(codes.every((c) => c === 0)).toBe(true)
    expect(replies(onDisk()).map((m) => m.text)).toEqual(
      Array.from({ length: 40 }, (_, i) => `r${i + 1}`),
    )
  }, 120_000)

  test('the CLI sends its change to the server, which stamps it; its record goes with it', async () => {
    const at = new Date('2031-01-01T00:00:00Z')
    const base = await serve(() => at)
    const record = serverFile(dir)
    expect(record.startsWith(join(process.env['XDG_STATE_HOME']!, 'parley', 'servers'))).toBe(true)
    expect(readdirSync(dir).filter((f) => f.startsWith('.'))).toEqual([])
    expect(JSON.parse(readFileSync(record, 'utf8'))).toMatchObject({
      pid: process.pid,
      dir: realpathSync(dir),
    })
    expect(statSync(record).mode & 0o777).toBe(0o600)
    expect(statSync(dirname(record)).mode & 0o777).toBe(0o700)
    await saveEdit(base, (a) => a.comments.push({ ...padded('c1'), text: 'Why?' }))
    expect((await cli('--reply', 'c1', '--text', 'Because.')).exitCode).toBe(0)
    expect(replies(onDisk())).toMatchObject([{ text: 'Because.', at: at.toISOString() }])
    const missing = await cli('--reply', 'nope', '--text', 'x')
    expect(missing.exitCode).toBe(1)
    expect(missing.stderr).toContain('no comment or question with id "nope"')
    // With no verdict a reopen changes nothing; after one it clears it and stamps the time.
    expect((await cli('--new-round')).exitCode).toBe(0)
    expect(onDisk().roundStartedAt).toBeUndefined()
    await saveEdit(base, (a) => (a.verdict = 'changes-requested'))
    expect((await cli('--new-round')).exitCode).toBe(0)
    expect(onDisk()).toMatchObject({ verdict: 'reviewing', roundStartedAt: at.toISOString() })
    expect((await cli('--mark-read')).exitCode).toBe(0)
    expect(onDisk().agentReadAt).toBeTruthy()
    await server!.close()
    server = undefined
    expect(existsSync(record)).toBe(false)
  })

  test('the same reply posted twice is stored once; an id another message holds gets 409', async () => {
    seed()
    const base = await serve()
    const post = (body: object) =>
      fetch(`${base}/a/demo`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      })
    const change = { op: 'reply', to: 'c1', text: 'same', id: 'r-1' }
    expect((await post(change)).status).toBe(200)
    expect((await post(change)).status).toBe(200)
    expect(replies(onDisk()).map((m) => [m.id, m.text])).toEqual([['r-1', 'same']])
    const bad = await post({ ...change, id: 'not an id' })
    expect(bad.status).toBe(400)
    expect(await bad.text()).toContain('"id" must be')
    expect((await post({ ...change, id: 'r-2', to: 'nope' })).status).toBe(404)
    // The same id with other text, or a reviewer message's id: refused, not taken as sent.
    const other = await post({ ...change, text: 'different' })
    expect(other.status).toBe(409)
    expect(await other.text()).toBe('id "r-1" already holds a different agent reply in this thread')
    await saveEdit(base, (a) =>
      a.comments[0]!.replies!.push({ id: 'f1', from: 'reviewer', text: 'same', at: T0 }),
    )
    const reviewer = await post({ ...change, id: 'f1' })
    expect(reviewer.status).toBe(409)
    expect(await reviewer.text()).toBe('id "f1" already holds another message in this thread')
    expect(replies(onDisk()).map((m) => [m.id, m.text])).toEqual([['r-1', 'same']])
    // `--id` resends a reply under the id it had; a bad one is a usage error.
    for (let i = 0; i < 2; i++)
      expect((await cli('--reply', 'c1', '--text', 'again', '--id', 'cli-1')).exitCode).toBe(0)
    expect(replies(onDisk()).map((m) => m.id)).toEqual(['r-1', 'cli-1'])
    expect((await cli('--reply', 'c1', '--text', 'x', '--id', 'no good')).exitCode).toBe(2)
    // Reply flags without --reply are a usage error, not ignored.
    for (const [args, said] of [
      [['--new-round', '--id', 'no good'], '--id only goes with --reply'],
      [['--text', 'x'], '--text only goes with --reply'],
      [
        ['--mark-read', '--text', 'x', '--id', 'a', '--model', 'm'],
        '--text, --id and --model only go with --reply',
      ],
    ] as const) {
      const r = await cli(...args)
      expect({ args, code: r.exitCode, said: r.stderr.trim() }).toEqual({
        args,
        code: 2,
        said: `parley answers: ${said}`,
      })
    }
  })

  test('a reply to a broken answers file gets 500 naming it and writes nothing; a bad body gets 400', async () => {
    const base = await serve()
    const post = (body: string) =>
      fetch(`${base}/a/demo`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body,
      })
    const c1 = { id: 'c1', node: 'p1', text: 'q', at: T0 }
    for (const [what, text, to] of BROKEN(c1)) {
      writeFileSync(FILE(), text)
      const r = await post(JSON.stringify({ op: 'reply', to, text: 'r', id: 'abc' }))
      expect({ what, status: r.status, body: (await r.text()).split(':')[0] }).toEqual({
        what,
        status: 500,
        body: 'the answers file is broken',
      })
      expect(readFileSync(FILE(), 'utf8')).toBe(text)
    }
    writeFileSync(FILE(), JSON.stringify({ ...emptyAnswers('demo'), comments: [c1] }))
    expect((await post('{"op":')).status).toBe(400)
  })

  test('a reopen and a read mark go through on a file whose threads are broken', async () => {
    const base = await serve()
    const c1 = { id: 'c1', node: 'p1', text: 'q', at: T0, replies: null }
    const text = JSON.stringify({
      ...emptyAnswers('demo'),
      verdict: 'approved',
      finished: T0,
      comments: [c1],
    })
    for (const body of [{ op: 'new-round' }, { op: 'mark-read', at: T0 }]) {
      writeFileSync(FILE(), text)
      const r = await fetch(`${base}/a/demo`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      })
      expect({ op: body.op, status: r.status }).toEqual({ op: body.op, status: 200 })
      expect(onDisk().comments[0]!.replies).toBeNull()
    }
    expect(onDisk().agentReadAt).toBe(T0)
    // A file whose "comments" is not a list is reported, not quietly kept.
    writeFileSync(FILE(), JSON.stringify({ ...emptyAnswers('demo'), finished: T0, comments: null }))
    const broken = await cli('--new-round')
    expect({ code: broken.exitCode, said: broken.stderr.trim() }).toEqual({
      code: 1,
      said: 'parley answers: the answers file is broken: "comments" must be a list of objects',
    })
  })

  test('a page save on a broken answers file gets 500 and writes nothing; missing lists count as empty', async () => {
    const base = await serve()
    const c1 = { id: 'c1', node: 'p1', text: 'q', at: T0 }
    const put = async () => {
      const version = (await fetch(`${base}/a/demo`)).headers.get('etag') ?? ''
      return fetch(`${base}/a/demo`, {
        method: 'PUT',
        headers: { 'content-type': 'application/json', 'if-match': version },
        body: JSON.stringify({ ...emptyAnswers('demo'), comments: [c1] }),
      })
    }
    for (const [what, text] of BROKEN(c1)) {
      writeFileSync(FILE(), text)
      const r = await put()
      expect({ what, status: r.status, body: (await r.text()).split(':')[0] }).toEqual({
        what,
        status: 500,
        body: 'the answers file is broken',
      })
      expect(readFileSync(FILE(), 'utf8')).toBe(text)
    }
    // The same rule as a reply: a file without "choices" or "comments" takes a save and a reply.
    const { choices: _c, ...noChoices } = { ...emptyAnswers('demo'), comments: [c1] }
    const { comments: _m, ...noComments } = emptyAnswers('demo')
    for (const text of [JSON.stringify(noChoices), JSON.stringify(noComments)]) {
      writeFileSync(FILE(), text)
      expect((await put()).status).toBe(200)
      writeFileSync(FILE(), text)
      const r = await fetch(`${base}/a/demo`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ op: 'reply', to: 'c1', text: 'r' }),
      })
      expect(r.status).toBe(text === JSON.stringify(noChoices) ? 200 : 404)
    }
  })

  test('the CLI sends the id it made, so a server that applied it and lost the answer adds it once', async () => {
    seed()
    // Reads the POST, then resets the connection: the CLI falls back under the lock.
    let seen = ''
    const reset = createServer((sock) =>
      sock.on('data', (b) => {
        seen += b.toString()
        if (seen.includes('}')) sock.resetAndDestroy()
      }),
    )
    await new Promise<void>((r) => reset.listen(0, '127.0.0.1', r))
    const record = serverFile(dir)
    mkdirSync(dirname(record), { recursive: true })
    const port = (reset.address() as { port: number }).port
    writeFileSync(
      record,
      JSON.stringify({
        pid: process.pid,
        port,
        host: '127.0.0.1',
        machine: HOST,
        dir: realpathSync(dir),
      }),
    )
    try {
      const r = await sendAgentChange(dir, 'demo', { op: 'reply', to: 'c1', text: 'x' }, () => 1)
      expect(r).toEqual({ ok: true, changed: true })
      const posted = JSON.parse(seen.slice(seen.indexOf('{'))) as { id: string }
      expect(posted.id).toMatch(/^[0-9a-f-]{36}$/)
      expect(replies(onDisk()).map((m) => m.id)).toEqual([posted.id])
    } finally {
      reset.close()
      rmSync(record, { force: true })
    }
  })

  test('an agent change must be JSON, so a cross-site form cannot post one', async () => {
    const base = await serve()
    const r = await fetch(`${base}/a/demo`, {
      method: 'POST',
      headers: { 'content-type': 'text/plain' },
      body: JSON.stringify({ op: 'new-round' }),
    })
    expect(r.status).toBe(415)
    expect(existsSync(FILE())).toBe(false)
  })

  test('with the page clock 2 minutes ahead, the thread keeps the order sent and is not pending after the reply', async () => {
    const base = await serve()
    const ahead = new Date(Date.now() + 120_000).toISOString()
    await saveEdit(base, (a) =>
      a.comments.push({ id: 'c1', node: 'p1', text: 'Why?', at: ahead, sent: ahead }),
    )
    expect((await cli('--reply', 'c1', '--text', 'First.')).exitCode).toBe(0)
    // The reviewer follows up, stamped by a browser 2 minutes ahead; the agent answers it.
    const follow: Message = {
      id: 'm10',
      from: 'reviewer',
      text: 'And this?',
      at: ahead,
      sent: ahead,
    }
    await saveEdit(base, (a) => a.comments[0]!.replies!.push(follow))
    expect((await cli('--reply', 'c1', '--text', 'Second.')).exitCode).toBe(0)
    // The page saves again, as a tab that had not yet shown the second reply would.
    await saveEdit(base, (a) => {
      a.comments[0]!.replies = a.comments[0]!.replies!.slice(0, 2)
    })
    const a = onDisk()
    const thread = a.comments[0]!.replies!
    expect(thread.map((m) => m.text)).toEqual(['First.', 'And this?', 'Second.'])
    // Every time on it is the server's.
    for (const t of [a.comments[0]!.at, a.comments[0]!.sent!, ...thread.map((m) => m.at)])
      expect(Date.parse(t)).toBeLessThan(Date.parse(ahead) - 60_000)
    expect(sentItems(a, [], 1).filter((i) => !i.replied)).toEqual([])
  })
})

test('a page save that lacks an agent reply keeps it after the follow-up it answered', () => {
  // The repro of BUG-18 on the merge alone: a follow-up stamped 2 minutes ahead, then the reply.
  const base = { ...emptyAnswers('d'), verdict: 'reviewing' as const }
  const follow: Message = {
    id: 'm11',
    from: 'reviewer',
    text: 'and this?',
    at: '2026-10-16T12:02:00.000Z',
  }
  const c = { id: 'c1', node: 'n', text: 'q', at: '2026-10-16T11:00:00.000Z', sent: T0 }
  const reply: Message = {
    id: 'm12',
    from: 'agent',
    text: 'answer',
    at: '2026-10-16T12:01:00.000Z',
  }
  const onDiskNow = { ...base, comments: [{ ...c, replies: [follow, reply] }] }
  const merged = recordAnswers(
    onDiskNow,
    { ...base, comments: [{ ...c, replies: [follow] }] },
    [],
    1,
  )
  expect(merged.comments[0]!.replies!.map((m) => m.from)).toEqual(['reviewer', 'agent'])
  expect(sentItems(merged, [], 1).filter((i) => !i.replied)).toEqual([])
})

describe('with no server running', () => {
  test('--new-round under the lock says when there was no verdict to clear, and reports a broken file', async () => {
    writeFileSync(FILE(), JSON.stringify(emptyAnswers('demo')))
    const none = await cli('--new-round')
    expect({ code: none.exitCode, out: none.stdout.split('next:')[0] }).toEqual({
      code: 0,
      out: 'no verdict to clear: demo is still in its round; wait for the reviewer to finish\n',
    })
    writeFileSync(
      FILE(),
      JSON.stringify({ ...emptyAnswers('demo'), verdict: 'approved', finished: T0 }),
    )
    const once = await cli('--new-round')
    expect({ code: once.exitCode, out: once.stdout.split('next:')[0] }).toEqual({
      code: 0,
      out: 'new round demo\n',
    })
    expect(onDisk().roundStartedAt).toBeTruthy()
    writeFileSync(FILE(), JSON.stringify({ ...emptyAnswers('demo'), finished: T0, comments: null }))
    const broken = await cli('--new-round')
    expect(broken.exitCode).toBe(1)
    expect(broken.stderr).toContain(
      'the answers file is broken: "comments" must be a list of objects',
    )
  })

  test('20 replies sent at once all land', async () => {
    seed()
    const runs = await Promise.all(
      Array.from({ length: 20 }, (_, i) => cli('--reply', 'c1', '--text', `r${i}`)),
    )
    expect(runs.map((r) => r.exitCode)).toEqual(runs.map(() => 0))
    expect(
      replies(onDisk())
        .map((m) => m.text)
        .sort(),
    ).toEqual(Array.from({ length: 20 }, (_, i) => `r${i}`).sort())
    expect(existsSync(`${FILE()}.lock`)).toBe(false)
  }, 60_000)

  test('replies, a reopen and a read mark at once all land', async () => {
    writeFileSync(
      FILE(),
      JSON.stringify({
        ...emptyAnswers('demo'),
        verdict: 'approved',
        finished: T0,
        comments: [padded('c1')],
      }),
    )
    const runs = await Promise.all([
      cli('--reply', 'c1', '--text', 'one'),
      cli('--new-round'),
      cli('--reply', 'c1', '--text', 'two'),
      cli('--mark-read'),
      cli('--reply', 'c1', '--text', 'three'),
    ])
    expect(runs.map((r) => r.exitCode)).toEqual([0, 0, 0, 0, 0])
    const a = onDisk()
    expect(
      replies(a)
        .map((m) => m.text)
        .sort(),
    ).toEqual(['one', 'three', 'two'])
    expect(a.verdict).toBe('reviewing')
    expect(a.roundStartedAt).toBeTruthy()
    expect(a.agentReadAt).toBeTruthy()
  }, 60_000)

  test('the same reply applied twice under the lock is stored once', async () => {
    seed()
    const change = { op: 'reply', to: 'c1', text: 'same', id: 'r-1' } as const
    expect(await sendAgentChange(dir, 'demo', change, () => 1)).toEqual({ ok: true, changed: true })
    expect(await sendAgentChange(dir, 'demo', change, () => 1)).toEqual({
      ok: true,
      changed: false,
    })
    expect(replies(onDisk()).map((m) => m.id)).toEqual(['r-1'])
    expect(await sendAgentChange(dir, 'demo', { ...change, to: 'nope' }, () => 1)).toMatchObject({
      ok: false,
      missing: true,
    })
    const differs = await sendAgentChange(dir, 'demo', { ...change, text: 'different' }, () => 1)
    expect(differs.ok ? '' : differs.message).toContain('already holds a different agent reply')
    expect(replies(onDisk()).map((m) => m.text)).toEqual(['same'])
  })

  test('a reply to a broken answers file under the lock is refused and writes nothing', async () => {
    const c1 = { id: 'c1', node: 'p1', text: 'q', at: T0 }
    for (const [what, text, to] of BROKEN(c1)) {
      writeFileSync(FILE(), text)
      let thrown: unknown
      try {
        await sendAgentChange(dir, 'demo', { op: 'reply', to, text: 'r', id: 'abc' }, () => 1)
      } catch (e) {
        thrown = e
      }
      expect({ what, thrown }).toEqual({ what, thrown: expect.any(BrokenAnswersError) })
      expect(readFileSync(FILE(), 'utf8')).toBe(text)
    }
  })

  test('a reply waits while another process holds the lock, then lands', async () => {
    seed()
    const holder = spawn('sleep', ['30'])
    try {
      writeFileSync(`${FILE()}.lock`, lockOf(holder.pid!))
      let done = false
      const run = cli('--reply', 'c1', '--text', 'after the lock').then((r) => {
        done = true
        return r
      })
      await sleep(1000)
      expect(done).toBe(false)
      expect(replies(onDisk())).toEqual([])
      rmSync(`${FILE()}.lock`)
      const r = await run
      expect(r.exitCode).toBe(0)
      expect(replies(onDisk()).map((m) => m.text)).toEqual(['after the lock'])
    } finally {
      holder.kill()
    }
  })

  test('a lock left by a process that has exited is taken over', async () => {
    seed()
    const gone = spawn('true')
    await new Promise((r) => gone.on('exit', r))
    writeFileSync(`${FILE()}.lock`, lockOf(gone.pid!))
    const r = await cli('--reply', 'c1', '--text', 'taken over')
    expect(r.exitCode).toBe(0)
    expect(replies(onDisk()).map((m) => m.text)).toEqual(['taken over'])
  })

  test('a record left by a server that has exited is ignored and removed', async () => {
    seed()
    const gone = spawn('true')
    await new Promise((r) => gone.on('exit', r))
    const record = serverFile(dir)
    mkdirSync(dirname(record), { recursive: true })
    writeFileSync(
      record,
      JSON.stringify({
        pid: gone.pid,
        port: 1,
        host: '127.0.0.1',
        machine: HOST,
        dir: realpathSync(dir),
      }),
    )
    const r = await cli('--reply', 'c1', '--text', 'no server')
    expect(r.exitCode).toBe(0)
    expect(replies(onDisk()).map((m) => m.text)).toEqual(['no server'])
    expect(existsSync(record)).toBe(false)
  })
})

describe('a crash mid-write', () => {
  test('leaves the old file or the new one, never part of either', async () => {
    seed()
    // A writer that rewrites a 4 MB answers file as fast as it can, killed at random moments.
    // `.mts`: the temp folder has no package.json, and tsx loads a plain `.ts` there as CommonJS.
    const script = join(dir, 'writer.mts')
    writeFileSync(
      script,
      `import { updateAnswersFile } from ${JSON.stringify(join(SRC, 'lib/answers-file.ts'))}
for (let n = 0; ; n++)
  updateAnswersFile(${JSON.stringify(FILE())}, 'demo', (a) => {
    a.summary = String(n % 10).repeat(4_000_000)
    return true
  })
`,
    )
    for (let i = 0; i < 20; i++) {
      const child = spawn(process.execPath, [...NODE_TS, script], { stdio: 'ignore' })
      try {
        await sleep(150 + Math.random() * 250)
      } finally {
        child.kill('SIGKILL')
      }
      await new Promise((r) => child.on('exit', r))
      const a = onDisk()
      expect(a.comments.map((c) => c.id)).toEqual(['c1'])
    }
    // The lock and temp files a killed writer left do not stop the next one.
    const r = await cli('--reply', 'c1', '--text', 'still works')
    expect(r.exitCode).toBe(0)
    expect(replies(onDisk()).map((m) => m.text)).toEqual(['still works'])
    // The takeover removed what the killed writers left in the docs folder.
    expect(readdirSync(dir).filter((f) => f.endsWith('.tmp') || f.includes('.lock'))).toEqual([])
  }, 60_000)

  test('no code writes the answers file except by temp file and rename', () => {
    const files = readdirSync(SRC, { recursive: true, encoding: 'utf8' }).filter((f) =>
      f.endsWith('.ts'),
    )
    for (const f of files) {
      const text = readFileSync(join(SRC, f), 'utf8')
      if (/answers/i.test(text) && f !== 'commands/render.ts')
        expect({ f, writes: /\bwriteFile(Sync)?\(/.test(text) }).toEqual({ f, writes: false })
    }
  })
})

describe('a server that omits the parley-changed header', () => {
  test('the CLI does not claim a reopen happened', async () => {
    seed()
    const fake = httpServer((req, res) => {
      req.resume()
      req.on('end', () => res.writeHead(200).end())
    })
    await new Promise<void>((r) => fake.listen(0, '127.0.0.1', r))
    const record = serverFile(dir)
    mkdirSync(dirname(record), { recursive: true })
    const port = (fake.address() as { port: number }).port
    writeFileSync(
      record,
      JSON.stringify({
        pid: process.pid,
        port,
        host: '127.0.0.1',
        machine: HOST,
        dir: realpathSync(dir),
      }),
    )
    try {
      expect(await sendAgentChange(dir, 'demo', { op: 'new-round' }, () => 1)).toEqual({
        ok: true,
        changed: undefined,
      })
      const r = await cli('--new-round')
      expect(r.exitCode).toBe(0)
      expect(r.stdout).toContain('sent new round for demo')
      expect(r.stdout).not.toContain('new round demo')
    } finally {
      fake.close()
      rmSync(record, { force: true })
    }
  })
})

describe('--mark-read on a broken file', () => {
  test('comments: null exits 1 with the broken-file message, not a TypeError', async () => {
    writeFileSync(FILE(), JSON.stringify({ ...emptyAnswers('demo'), comments: null }))
    const r = await cli('--mark-read')
    expect(r.exitCode).toBe(1)
    expect(r.stderr).toContain('the answers file is broken: "comments" must be a list of objects')
    expect(r.stderr).not.toContain('TypeError')
  })
})

describe('when the server cannot answer at once', () => {
  test('a server that takes the connection but never answers: the CLI gives up with an error and does not write the file', async () => {
    seed()
    // Accepts each connection and says nothing, as a stopped (Ctrl-Z) server's kernel does.
    const held: Socket[] = []
    const silent = createServer((s) => void held.push(s))
    await new Promise<void>((r) => silent.listen(0, '127.0.0.1', r))
    const port = (silent.address() as { port: number }).port
    const record = serverFile(dir)
    mkdirSync(dirname(record), { recursive: true })
    writeFileSync(
      record,
      JSON.stringify({
        pid: process.pid,
        port,
        host: '127.0.0.1',
        machine: HOST,
        dir: realpathSync(dir),
      }),
    )
    try {
      const t0 = Date.now()
      const r = await cli('--reply', 'c1', '--text', 'never answered')
      expect(Date.now() - t0).toBeLessThan(20_000)
      expect(r.exitCode).toBe(1)
      expect(r.stderr).toContain('did not answer')
      expect(r.stderr).toContain('may still land')
      expect(r.stderr).toMatch(/resend the same text with --id [0-9a-f-]{36} and it is stored once/)
      // No fallback to the lock: the server may still apply it.
      expect(replies(onDisk())).toEqual([])
    } finally {
      for (const s of held) s.destroy()
      silent.close()
      rmSync(record, { force: true })
    }
  }, 30_000)

  test('a lock held by another live process: a save gets 503 at once, and GET and the event stream stay responsive', async () => {
    const base = await serve()
    await saveEdit(base, (a) => a.comments.push({ id: 'c1', node: 'p1', text: 'x', at: T0 }))
    const holder = spawn('sleep', ['30'])
    const events = new AbortController()
    try {
      writeFileSync(`${FILE()}.lock`, lockOf(holder.pid!))
      const got = await fetch(`${base}/a/demo`)
      const version = got.headers.get('etag')!
      const body = JSON.stringify(await got.json())
      const put = () =>
        fetch(`${base}/a/demo`, {
          method: 'PUT',
          headers: { 'content-type': 'application/json', 'if-match': version },
          body,
        })
      const t0 = Date.now()
      const saves = [put(), put(), put()]
      const timed = async (p: Promise<Response>) => {
        const r = await p
        return { status: r.status, ms: Date.now() - t0 }
      }
      const [page, stream] = await Promise.all([
        timed(fetch(`${base}/`)),
        timed(fetch(`${base}/events`, { signal: events.signal })),
      ])
      const done = await Promise.all(saves.map(timed))
      expect(done.map((d) => d.status)).toEqual([503, 503, 503])
      expect(page.status).toBe(200)
      expect(stream.status).toBe(200)
      // Three saves each wait 250 ms for the lock; nothing waits the CLI's 10 s.
      for (const d of [page, stream, ...done]) expect(d.ms).toBeLessThan(3000)
      const post = await fetch(`${base}/a/demo`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ op: 'new-round' }),
      })
      expect(post.status).toBe(503)
      // Once the lock is free the same save goes through.
      rmSync(`${FILE()}.lock`)
      expect((await put()).status).toBe(200)
    } finally {
      events.abort()
      holder.kill()
    }
  }, 30_000)

  test('the CLI sends a change the server refused with 503 again, until its 5 s are up', async () => {
    seed()
    await serve()
    const holder = spawn('sleep', ['30'])
    try {
      writeFileSync(`${FILE()}.lock`, lockOf(holder.pid!))
      // Freed after a second: the reply lands.
      const freed = sleep(1000).then(() => rmSync(`${FILE()}.lock`))
      const r = await cli('--reply', 'c1', '--text', 'after the wait')
      await freed
      expect(r.exitCode).toBe(0)
      expect(replies(onDisk()).map((m) => m.text)).toEqual(['after the wait'])
      // Held throughout: the CLI gives up after its 5 s and says nothing was applied.
      writeFileSync(`${FILE()}.lock`, lockOf(holder.pid!))
      const t0 = Date.now()
      const held = await cli('--reply', 'c1', '--text', 'never')
      const ms = Date.now() - t0
      expect(held.exitCode).toBe(1)
      expect(ms).toBeGreaterThan(4000)
      expect(ms).toBeLessThan(15_000)
      expect(held.stderr).toMatch(
        /could not take the lock in [\d.]+ s of tries, so the change was not applied/,
      )
      expect(held.stderr).toContain(`pid ${holder.pid}`)
      // One duration only: the server's own short wait is not named.
      expect(held.stderr).not.toContain('0.25 s')
      expect(replies(onDisk()).map((m) => m.text)).toEqual(['after the wait'])
    } finally {
      holder.kill()
      rmSync(`${FILE()}.lock`, { force: true })
    }
  }, 30_000)
})

test('whatever the budget, a lock held throughout gives "not applied", and nothing lands after', async () => {
  // A server in its own process, as in use: its lock wait blocks only it, not the sender's timers.
  const script = join(dir, 'serve.mts')
  writeFileSync(
    script,
    `import { startServer } from ${JSON.stringify(join(SRC, 'commands/serve.ts'))}
const dir = process.argv[2]!
await startServer({ dir, port: 0, root: dir }).ready
`,
  )
  const holder = spawn('sleep', ['60'])
  const budgets = [5000, 5100, 5200, 5300, 5400]
  const dirs = budgets.map((ms) => {
    const d = join(dir, `b${ms}`)
    mkdirSync(d)
    writeFileSync(join(d, 'demo.json'), JSON.stringify(DOC))
    writeFileSync(
      join(d, 'demo.answers.json'),
      JSON.stringify({ ...emptyAnswers('demo'), comments: [padded('c1')] }),
    )
    writeFileSync(join(d, 'demo.answers.json.lock'), lockOf(holder.pid!))
    return d
  })
  const servers = dirs.map((d) =>
    spawn(process.execPath, [...NODE_TS, script, d], { stdio: 'ignore' }),
  )
  try {
    for (const [i, d] of dirs.entries())
      while (runningServer(d)?.pid !== servers[i]!.pid) await sleep(20)
    const results = await Promise.all(
      budgets.map(async (ms, i) => {
        const t0 = Date.now()
        const r = await sendAgentChange(
          dirs[i]!,
          'demo',
          { op: 'reply', to: 'c1', text: 'x' },
          () => 1,
          ms,
        )
        return { ms, took: Date.now() - t0, r }
      }),
    )
    for (const { ms, took, r } of results) {
      const message = r.ok ? '' : r.message
      expect({ ms, message }).toEqual({
        ms,
        message: expect.stringMatching(
          /could not take the lock in \d+(?:\.\d)? s of tries, so the change was not applied/,
        ),
      })
      expect(took).toBeLessThan(ms + 1500)
      // The time it names is the time it spent.
      const said = Number(/in ([\d.]+) s of tries/.exec(message)![1])
      expect(Math.abs(said * 1000 - took)).toBeLessThan(200)
    }
    // Freed after the CLI gave up: no request it left behind applies the change late.
    for (const d of dirs) rmSync(join(d, 'demo.answers.json.lock'))
    await sleep(1500)
    for (const d of dirs) {
      const a = JSON.parse(readFileSync(join(d, 'demo.answers.json'), 'utf8')) as Answers
      expect(replies(a)).toEqual([])
    }
  } finally {
    for (const c of servers) c.kill()
    holder.kill()
  }
}, 60_000)

describe('the lock', () => {
  const lockFile = () => `${FILE()}.lock`

  test('a missing folder is an error at once, not a wait', () => {
    const t0 = Date.now()
    const missing = join(dir, 'gone', 'demo.answers.json')
    let thrown: unknown
    try {
      withFileLock(missing, () => 'ran', 5000)
    } catch (e) {
      thrown = e
    }
    expect((thrown as NodeJS.ErrnoException).code).toBe('ENOENT')
    expect(Date.now() - t0).toBeLessThan(1000)
  })

  test('a takeover guard is judged by its owner and named when it blocks; none is kept past 10 minutes', async () => {
    seed()
    const guard = `${lockFile()}.takeover`
    const gone = spawn('true')
    await new Promise((r) => gone.on('exit', r))
    const holder = spawn('sleep', ['30'])
    try {
      writeFileSync(lockFile(), lockOf(gone.pid!))
      writeFileSync(guard, lockOf(holder.pid!))
      const old = (Date.now() - 60_000) / 1000
      utimesSync(guard, old, old)
      const t0 = Date.now()
      // A dead lock behind a live guard: the wait still ends at its deadline, naming the guard.
      let thrown: unknown
      try {
        withFileLock(FILE(), () => 'ran', 300)
      } catch (e) {
        thrown = e
      }
      expect(thrown).toBeInstanceOf(LockTimeoutError)
      expect(String(thrown)).toContain(`${guard} is held by pid ${holder.pid}`)
      expect(String(thrown)).not.toContain(`pid ${gone.pid}`)
      expect(Date.now() - t0).toBeLessThan(1000)
      expect(readFileSync(guard, 'utf8')).toBe(lockOf(holder.pid!))
      // A live owner past 10 minutes: its pid may name another program by now.
      const older = (Date.now() - 11 * 60_000) / 1000
      utimesSync(guard, older, older)
      expect(withFileLock(FILE(), () => 'ran', 300)).toBe('ran')
      expect(existsSync(guard)).toBe(false)
      writeFileSync(lockFile(), lockOf(gone.pid!))
      writeFileSync(guard, lockOf(gone.pid!))
      expect(withFileLock(FILE(), () => 'ran', 300)).toBe('ran')
      expect(existsSync(guard)).toBe(false)
    } finally {
      holder.kill()
    }
  })

  test('two waiters taking over one dead lock at once: one holds it at a time', async () => {
    seed()
    const log = join(dir, 'log')
    const script = join(dir, 'taker.mts')
    writeFileSync(
      script,
      `import { appendFileSync, readFileSync } from 'node:fs'
import { withFileLock } from ${JSON.stringify(join(SRC, 'lib/file-lock.ts'))}
const [file, log, start] = process.argv.slice(2)
while (Date.now() < Number(start)) {}
withFileLock(file, () => {
  const lock = JSON.parse(readFileSync(file + '.lock', 'utf8'))
  appendFileSync(log, 'in ' + process.pid + ' ' + (lock.pid === process.pid) + '\\n')
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 150)
  appendFileSync(log, 'out ' + process.pid + '\\n')
})
`,
    )
    for (let round = 0; round < 5; round++) {
      rmSync(log, { force: true })
      const gone = spawn('true')
      await new Promise((r) => gone.on('exit', r))
      writeFileSync(lockFile(), lockOf(gone.pid!))
      const start = String(Date.now() + 700)
      const takers = Array.from({ length: 3 }, () =>
        spawn(process.execPath, [...NODE_TS, script, FILE(), log, start], { stdio: 'ignore' }),
      )
      let codes: (number | null)[]
      try {
        codes = await Promise.all(
          takers.map((c) => new Promise<number | null>((r) => c.on('exit', r))),
        )
      } finally {
        for (const c of takers) c.kill('SIGKILL')
      }
      expect(codes).toEqual([0, 0, 0])
      const lines = readFileSync(log, 'utf8').trim().split('\n')
      // Strictly in, out, in, out: no two inside at once, and each saw its own lock.
      expect(lines.length).toBe(6)
      for (let i = 0; i < 6; i += 2) {
        const [, pid, own] = lines[i]!.split(' ')
        expect(own).toBe('true')
        expect(lines[i + 1]).toBe(`out ${pid}`)
      }
      expect(existsSync(lockFile())).toBe(false)
    }
  }, 60_000)

  test('a lock from another host is live however dead its pid looks, until it is very old', () => {
    seed()
    const gone = process.pid + 1_000_000
    writeFileSync(lockFile(), lockOf(gone, 'elsewhere.example'))
    expect(() => withFileLock(FILE(), () => 'ran', 100)).toThrow(LockTimeoutError)
    const old = (Date.now() - 11 * 60_000) / 1000
    utimesSync(lockFile(), old, old)
    expect(withFileLock(FILE(), () => 'ran', 100)).toBe('ran')
  })

  test('a lock without a readable owner is taken over only once it is a few seconds old', () => {
    seed()
    writeFileSync(lockFile(), '')
    expect(() => withFileLock(FILE(), () => 'ran', 100)).toThrow(LockTimeoutError)
    const old = (Date.now() - 10_000) / 1000
    utimesSync(lockFile(), old, old)
    expect(withFileLock(FILE(), () => 'ran', 100)).toBe('ran')
  })

  test('a holder removes the lock after only while it is still its own', () => {
    seed()
    const other = lockOf(process.pid, 'elsewhere.example')
    withFileLock(FILE(), () => {
      // As if this holder had been judged stale and another had taken the lock.
      rmSync(lockFile())
      writeFileSync(lockFile(), other)
    })
    expect(readFileSync(lockFile(), 'utf8')).toBe(other)
  })

  test('temp files left by a crash: removed on the next write once a minute old, and at server start', async () => {
    seed()
    const temp = (hex: string) => join(dir, `.demo.answers.json.${hex}.tmp`)
    const old = (Date.now() - 2 * 60_000) / 1000
    for (const hex of ['aaaaaaaaaaaa', 'bbbbbbbbbbbb']) writeFileSync(temp(hex), 'x')
    utimesSync(temp('aaaaaaaaaaaa'), old, old)
    updateAnswersFile(FILE(), 'demo', () => true)
    // A fresh one may be another writer's (one this lock did not stop): kept.
    expect(existsSync(temp('aaaaaaaaaaaa'))).toBe(false)
    expect(existsSync(temp('bbbbbbbbbbbb'))).toBe(true)
    utimesSync(temp('bbbbbbbbbbbb'), old, old)
    await serve()
    expect(existsSync(temp('bbbbbbbbbbbb'))).toBe(false)
  })
})

describe('the merge on the server', () => {
  const at = (s: number) => new Date(Date.parse(T0) + s * 1000)
  const c1 = { id: 'c1', node: 'p1', text: 'q', at: T0, sent: T0 }

  test('a follow-up sent twice (its 200 was lost) is stored once', () => {
    const follow: Message = { id: 'f1', from: 'reviewer', text: 'and?', at: T0, sent: T0 }
    const page = { ...emptyAnswers('demo'), comments: [{ ...c1, replies: [follow] }] }
    const once = recordAnswers(emptyAnswers('demo'), page, [], 1, at(1))
    const twice = recordAnswers(once, page, [], 1, at(2))
    expect(twice.comments[0]!.replies!.map((m) => m.id)).toEqual(['f1'])
  })

  test('an answer another tab replaces moments later is kept in history; the same tab coalesces', () => {
    const q = DOC.questions[0]! as Question
    const save = (prev: Answers, text: string, tab: string, s: number) =>
      recordAnswers(
        prev,
        { ...prev, choices: { why: { selected: [], note: text, at: T0, tab } } },
        [q],
        1,
        at(s),
      )
    const a = save(emptyAnswers('demo'), 'A', 'tabA', 1)
    const a2 = save(a, 'A2', 'tabA', 2)
    expect(a2.choices.why!.history ?? []).toEqual([])
    const b = save(a2, 'B', 'tabB', 3)
    expect(b.choices.why!.note).toBe('B')
    expect(b.choices.why!.history!.map((h) => h.note)).toEqual(['A2'])
  })

  test('a message without an id is refused, and the error says it needs an id', () => {
    const m = { from: 'agent', text: 'ok', at: T0 }
    const a = { ...emptyAnswers('demo'), comments: [{ ...c1, replies: [m] }] }
    expect(() => checkAnswersShape(a)).toThrow(/message 1 in the replies of "c1" needs an "id"/)
    const b = { ...emptyAnswers('demo'), choices: { why: { selected: [], at: T0, replies: [m] } } }
    expect(() => checkAnswersShape(b)).toThrow(/replies of "why" needs an "id"/)
    // A read mark and a reopen leave threads alone, so they do not check ids.
    expect(() => checkAnswersShape(a, false)).not.toThrow()
  })

  test('a file with an id-less message is refused on a reply, and left alone', async () => {
    const m = { from: 'agent', text: 'ok', at: T0 }
    const text = JSON.stringify({
      ...emptyAnswers('demo'),
      comments: [{ ...padded('c1'), replies: [m] }],
    })
    writeFileSync(FILE(), text)
    let thrown: unknown
    try {
      await sendAgentChange(dir, 'demo', { op: 'reply', to: 'c1', text: 'r', id: 'abc' }, () => 1)
    } catch (e) {
      thrown = e
    }
    expect(thrown).toBeInstanceOf(BrokenAnswersError)
    expect(String(thrown)).toContain('needs an "id"')
    expect(readFileSync(FILE(), 'utf8')).toBe(text)
  })

  test('a read mark never moves back', () => {
    const a = emptyAnswers('demo')
    applyAgentChange(a, { op: 'mark-read', at: '2026-10-16T00:00:02.000Z' }, 1, T0)
    applyAgentChange(a, { op: 'mark-read', at: '2026-10-16T00:00:01.000Z' }, 1, T0)
    expect(a.agentReadAt).toBe('2026-10-16T00:00:02.000Z')
  })
})
