/**
 * `parley status`, `open` and `stop`, and the server records and waits-on rules under them.
 * Records are written by hand into the state directory the setup file points at; one test starts
 * a real `serve` as a child and drives all three commands against it.
 */
// Long-lived process management: the integration test runs `serve` until `stop` ends it.
import { type ChildProcess, spawn } from 'node:child_process'
import { createServer, type Server } from 'node:http'
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { hostname, tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'

import { afterEach, beforeEach, describe, expect, test } from 'vitest'
import type { CliContext } from '@osdlc/cli-tool'

import {
  listServers,
  removeServerInfo,
  runningServer,
  serverFile,
  serversDir,
  writeServerInfo,
} from '../src/lib/answers-file.ts'
import type { ParleyDoc } from '../src/lib/compose.ts'
import { emptyAnswers, type Answers } from '../src/lib/doc.ts'
import { serverBase } from '../src/lib/server-check.ts'
import { waitsOn } from '../src/lib/waits.ts'
import { open, status, stop } from '../src/commands/servers.ts'
import { main as parley } from '../src/cli.ts'
import { NODE_TS } from './node-ts.ts'

const ENTRY = join(import.meta.dirname, '../scripts/bundle-entry.ts')

type Cmd = (argv: readonly string[], ctx: CliContext) => number | Promise<number>
async function run(cmd: Cmd, args: string[], cwd: string, env: Record<string, string> = {}) {
  let out = ''
  let err = ''
  const ctx = {
    cwd,
    env,
    io: { stdout: (s: string) => (out += s), stderr: (s: string) => (err += s) },
  } as unknown as CliContext
  const code = await cmd(args, ctx)
  return { code, out, err }
}
const parse = (s: string) => JSON.parse(s) as Record<string, any>

const doc = (id: string, over: Partial<ParleyDoc> = {}): ParleyDoc =>
  ({
    id,
    title: `Title of ${id}`,
    created: '2026-10-21',
    blocks: [{ id: 'p', type: 'prose', text: 'Hi.' }],
    questions: [
      { id: 'q-a', kind: 'text', prompt: 'A?' },
      { id: 'q-b', kind: 'text', prompt: 'B?' },
    ],
    ...over,
  }) as ParleyDoc
const SENT = '2026-10-21T10:00:00Z'
const answers = (id: string, over: Partial<Answers> = {}): Answers => ({
  ...emptyAnswers(id),
  ...over,
})

describe('waitsOn', () => {
  const d = doc('x')
  test('the reviewer, with progress and whether an agent listens', () => {
    const a = answers('x', { choices: { 'q-a': { selected: [], note: 'yes', at: SENT } } })
    expect(waitsOn(d, a, true)).toMatchObject({
      on: 'reviewer',
      answered: 1,
      questions: 2,
      listening: true,
      unreplied: 0,
      detail: '1 of 2 answered · agent listening',
    })
    expect(waitsOn(d, a, false).detail).toBe('1 of 2 answered · no agent listening')
  })
  test('a document with no questions says so', () => {
    expect(waitsOn(doc('x', { questions: [] }), answers('x'), false).detail).toBe(
      'no questions · no agent listening',
    )
  })
  test('the agent, when a send has no reply', () => {
    const a = answers('x', {
      comments: [
        { id: 'c1', node: 'p', text: 'Why?', at: SENT, sent: SENT },
        { id: 'c2', node: 'p', text: 'And?', at: SENT, sent: SENT },
      ],
    })
    expect(waitsOn(d, a, true)).toMatchObject({
      on: 'agent',
      unreplied: 2,
      detail: '2 sends with no reply',
    })
  })
  test('a replied send waits on the reviewer again', () => {
    const a = answers('x', {
      comments: [
        {
          id: 'c1',
          node: 'p',
          text: 'Why?',
          at: SENT,
          sent: SENT,
          replies: [{ id: 'r1', from: 'agent', text: 'Because.', at: SENT }],
        },
      ],
    })
    expect(waitsOn(d, a, false).on).toBe('reviewer')
  })
  test('the agent, when changes are requested and no new round started', () => {
    const a = answers('x', { verdict: 'changes-requested', finished: SENT })
    expect(waitsOn(d, a, false)).toMatchObject({
      on: 'agent',
      unreplied: 0,
      verdict: 'changes-requested',
      detail: 'changes requested, no new round',
    })
  })
  test('finished, once approved', () => {
    const a = answers('x', { verdict: 'approved', finished: SENT })
    expect(waitsOn(d, a, false)).toMatchObject({ on: 'finished', detail: 'approved 2026-10-21' })
  })
  test('an unknown verdict reads as reviewing', () => {
    const a = answers('x', { verdict: 'bogus' as never })
    expect(waitsOn(d, a, false).on).toBe('reviewer')
  })
})

let root: string
let docs: string
const stateServers = () => serversDir()
beforeEach(() => {
  rmSync(stateServers(), { recursive: true, force: true })
  root = realpathSync(mkdtempSync(join(tmpdir(), 'parley-servers-')))
  mkdirSync(join(root, '.git'))
  docs = join(root, 'docs', 'parley')
  mkdirSync(docs, { recursive: true })
})
afterEach(async () => {
  for (const f of fakes.splice(0)) {
    f.closeAllConnections()
    await new Promise((done) => f.close(done))
  }
  rmSync(root, { recursive: true, force: true })
})

/** A port nothing listens on. */
async function closedPort(): Promise<number> {
  const s = createServer()
  await new Promise<void>((done) => s.listen(0, '127.0.0.1', done))
  const port = (s.address() as { port: number }).port
  await new Promise((done) => s.close(done))
  return port
}

const fakes: Server[] = []
/**
 * A stand-in for a parley server in this process: answers /whoami as one does, and is recorded
 * for `dir`. `who` overrides the answer; `status` makes it answer something else (404 is an older
 * server). Returns its port.
 */
async function fake(
  dir: string,
  opt: { who?: object; status?: number; token?: string; delayMs?: number } = {},
): Promise<number> {
  const real = realpathSync(dir)
  const server = createServer((req, res) => {
    const reply = () => {
      if (opt.status) {
        res.writeHead(opt.status)
        return res.end('no')
      }
      res.writeHead(200, { 'content-type': 'application/json' })
      res.end(JSON.stringify({ parley: 'server', pid: process.pid, dir: real, ...opt.who }))
    }
    if (req.url?.split('?')[0] !== '/whoami') {
      res.writeHead(404)
      return res.end()
    }
    if (opt.delayMs) setTimeout(reply, opt.delayMs).unref()
    else reply()
  })
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done))
  fakes.push(server)
  const port = (server.address() as { port: number }).port
  writeServerInfo(dir, { pid: process.pid, port, host: '127.0.0.1', token: opt.token })
  return port
}

const put = (id: string, d: ParleyDoc, a?: Answers, dir = docs) => {
  writeFileSync(join(dir, `${id}.json`), JSON.stringify(d))
  if (a) writeFileSync(join(dir, `${id}.answers.json`), JSON.stringify(a))
}
/** A pid that has exited. */
async function deadPid(): Promise<number> {
  const c = spawn(process.execPath, ['-e', ''], { stdio: 'ignore' })
  await new Promise((done) => c.once('exit', done))
  return c.pid!
}

describe('server records', () => {
  test('a record of a live process is listed; one of a dead process is removed', async () => {
    writeServerInfo(docs, { pid: process.pid, port: 4321, host: '127.0.0.1' })
    const gone = join(root, 'other')
    mkdirSync(gone)
    writeServerInfo(gone, { pid: await deadPid(), port: 4322, host: '127.0.0.1' })
    // Writing a record sweeps the stale ones, so write the dead one last by hand.
    const dead = {
      pid: await deadPid(),
      port: 4323,
      host: '127.0.0.1',
      machine: hostname(),
      dir: gone,
    }
    writeFileSync(join(stateServers(), 'deadbeefdeadbeef.json'), JSON.stringify(dead))
    const listed = listServers()
    expect(listed.map((s) => s.port)).toEqual([4321])
    expect(existsSync(join(stateServers(), 'deadbeefdeadbeef.json'))).toBe(false)
    expect(runningServer(gone)).toBeUndefined()
  })
  test('a record from another machine is neither listed nor removed', () => {
    mkdirSync(stateServers(), { recursive: true })
    const file = join(stateServers(), 'abcdabcdabcdabcd.json')
    const foreign = { pid: 999999, port: 4321, host: '127.0.0.1', dir: docs, machine: 'elsewhere' }
    writeFileSync(file, JSON.stringify(foreign))
    expect(listServers()).toEqual([])
    expect(runningServer(docs)).toBeUndefined()
    writeServerInfo(join(root, 'x'), { pid: process.pid, port: 1, host: '127.0.0.1' })
    expect(existsSync(file)).toBe(true)
  })
  test('a record with no machine is ignored', () => {
    mkdirSync(stateServers(), { recursive: true })
    const file = join(stateServers(), 'abcdabcdabcdabcd.json')
    writeFileSync(
      file,
      JSON.stringify({ pid: process.pid, port: 4321, host: '127.0.0.1', dir: docs }),
    )
    expect(listServers()).toEqual([])
    expect(runningServer(docs)).toBeUndefined()
    expect(existsSync(file)).toBe(true)
  })
  test('a record names its machine', () => {
    writeServerInfo(docs, { pid: process.pid, port: 4321, host: '127.0.0.1' })
    expect(listServers()[0]!.machine).toBe(hostname())
  })
  test('no state directory is an empty list', () => {
    rmSync(stateServers(), { recursive: true, force: true })
    expect(listServers()).toEqual([])
  })
  test('a record that is not a record is skipped, and kept', () => {
    mkdirSync(stateServers(), { recursive: true })
    writeFileSync(join(stateServers(), 'junk.json'), '{"pid":"x"}')
    writeFileSync(join(stateServers(), 'notes.txt'), 'hello')
    expect(listServers()).toEqual([])
    expect(existsSync(join(stateServers(), 'junk.json'))).toBe(true)
  })
  test('removeServerInfo leaves a record another server wrote since', () => {
    const mine = { pid: process.pid, port: 1, host: '127.0.0.1' }
    writeServerInfo(docs, { ...mine, port: 2 })
    removeServerInfo(docs, mine)
    expect(listServers()).toHaveLength(1)
  })
})

describe('parley status', () => {
  const serve = (dir = docs) => fake(dir)

  test('says so when no server runs, and hints serve', async () => {
    const r = await run(status, [], root)
    expect(r.code).toBe(0)
    expect(r.out).toBe('no parley server runs for this checkout\nnext: parley serve  start one\n')
  })
  test('lists the server, its documents and who each waits on', async () => {
    put(
      'orders-change',
      doc('orders-change'),
      answers('orders-change', {
        comments: [
          { id: 'c1', node: 'p', text: 'Why?', at: SENT, sent: SENT },
          { id: 'c2', node: 'p', text: 'And?', at: SENT, sent: SENT },
        ],
      }),
    )
    put('ux-directions', doc('ux-directions'))
    put(
      'share-rec',
      doc('share-rec'),
      answers('share-rec', { verdict: 'approved', finished: SENT }),
    )
    const port = await serve()
    const r = await run(status, [], root)
    expect(r.code).toBe(0)
    expect(r.out).toBe(
      [
        `http://127.0.0.1:${port}/  docs/parley  pid ${process.pid}`,
        '  orders-change  waits on agent     2 sends with no reply',
        '  share-rec      finished           approved 2026-10-21',
        '  ux-directions  waits on reviewer  0 of 2 answered · no agent listening',
        'next: parley answers orders-change         read the 2 sends and reply',
        "      parley answers ux-directions --wait  listen, or the reviewer's sends wait unseen",
        '',
      ].join('\n'),
    )
  })
  test('--json has the servers, documents and the same hints', async () => {
    put('a', doc('a'))
    const port = await serve()
    const r = await run(status, ['--json'], root)
    const j = parse(r.out)
    expect(j).toMatchObject({ v: 1, ok: true, command: 'status', scope: 'checkout' })
    expect(j.servers).toEqual([
      {
        url: `http://127.0.0.1:${port}/`,
        pid: process.pid,
        dir: docs,
        documents: [
          {
            id: 'a',
            title: 'Title of a',
            waitsOn: 'reviewer',
            detail: '0 of 2 answered · no agent listening',
            unreplied: 0,
            answered: 0,
            questions: 2,
            unread: 0,
            listening: false,
          },
        ],
      },
    ])
    expect(j.next[0].run).toBe('parley answers a --wait')
  })
  test('never prints the LAN token', async () => {
    const port = await fake(docs, { token: 'sekret' })
    const r = await run(status, ['--json'], root)
    expect(r.out).not.toContain('sekret')
    expect(r.out).toContain(`http://127.0.0.1:${port}/`)
  })
  test('a document that cannot be read is listed as such', async () => {
    put('broken', doc('broken'))
    writeFileSync(join(docs, 'broken.answers.json'), 'not json')
    await serve()
    const r = await run(status, [], root)
    expect(r.out).toMatch(/broken {2}unreadable +cannot be read: the answers file is broken/)
  })
  test('lists this checkout only; --machine lists the machine; a folder lists one', async () => {
    await serve(docs)
    const elsewhere = realpathSync(mkdtempSync(join(tmpdir(), 'parley-else-')))
    try {
      await serve(elsewhere)
      const mine = await run(status, ['--json'], root)
      expect(parse(mine.out).servers.map((s: any) => s.dir)).toEqual([docs])
      const all = await run(status, ['--machine', '--json'], root)
      expect(parse(all.out).scope).toBe('machine')
      expect(parse(mine.out).scope).toBe('checkout')
      expect(
        parse(all.out)
          .servers.map((s: any) => s.dir)
          .sort(),
      ).toEqual([docs, elsewhere].sort())
      const one = await run(status, [elsewhere, '--json'], root)
      expect(parse(one.out).servers.map((s: any) => s.dir)).toEqual([elsewhere])
      expect(parse(one.out).scope).toBe('folder')
      const text = await run(status, ['--machine'], root)
      expect(text.out).toContain(`${elsewhere}  pid`)
      // `--all` is this checkout, as it is for `stop`.
      const checkout = await run(status, ['--all', '--json'], root)
      expect(parse(checkout.out).scope).toBe('checkout')
      expect(parse(checkout.out).servers.map((s: any) => s.dir)).toEqual([docs])
    } finally {
      rmSync(elsewhere, { recursive: true, force: true })
    }
  })
  test('a record whose port is not a parley server is ignored, with a warning', async () => {
    put('a', doc('a'))
    await fake(docs, { who: { pid: process.pid + 1 } })
    const r = await run(status, ['--json'], root)
    const j = parse(r.out)
    expect(j.servers).toEqual([])
    expect(j.warnings[0]).toContain('is not a parley server')
  })
  test('a server that does not answer is listed, with a warning', async () => {
    put('a', doc('a'))
    await fake(docs, { delayMs: 2600 })
    const j = parse((await run(status, ['--json'], root)).out)
    expect(j.servers).toHaveLength(1)
    expect(j.warnings[0]).toContain('could not confirm')
  }, 15_000)
  test('hints come from the numbers: changes requested with no sends', async () => {
    put('a', doc('a'), answers('a', { verdict: 'changes-requested', finished: SENT }))
    await fake(docs)
    const j = parse((await run(status, ['--json'], root)).out)
    expect(j.servers[0].documents[0]).toMatchObject({ waitsOn: 'agent', unreplied: 0 })
    expect(j.next[0]).toEqual({
      run: 'parley answers a',
      why: 'changes requested: revise, then --new-round',
    })
  })
  test('names the scope on stderr; --all adds a note that it is this checkout', async () => {
    const plain = await run(status, [], root)
    expect(plain.err).toBe(`parley: scope: checkout ${root}\n`)
    const all = await run(status, ['--all'], root)
    expect(all.err).toContain(`parley: scope: checkout ${root}\n`)
    expect(all.err).toContain('--all now means this checkout')
    expect(all.err).toContain('--machine lists every server')
    expect((await run(status, ['--machine'], root)).err).toBe('parley: scope: machine\n')
    expect((await run(status, ['--all', '--json'], root)).err).toBe('')
  })
  test('--all or --machine with a folder is a usage error, and so are both together', async () => {
    for (const args of [
      ['--all', docs],
      ['--machine', docs],
      ['--all', '--machine'],
    ]) {
      const r = await run(status, [...args, '--json'], root)
      expect(r.code).toBe(2)
      expect(parse(r.out).error.code).toBe('usage')
    }
  })
  test('a folder with no server', async () => {
    const r = await run(status, ['docs/parley', '--json'], root)
    expect(parse(r.out)).toMatchObject({ ok: true, servers: [] })
    expect(parse(r.out).next[0].run).toBe('parley serve')
  })
  test('is in the review group and in bare parley', async () => {
    const r = await run(parley, [], root)
    expect(r.out).toMatch(/^review +serve · open · status · stop · answers · kept · me$/m)
  })
})

describe('parley open', () => {
  test('prints the page link for the document on the running server', async () => {
    put('review', doc('review'))
    const port = await fake(docs)
    const r = await run(open, ['review'], root)
    expect(r.code).toBe(0)
    expect(r.out).toBe(
      `http://127.0.0.1:${port}/d/review\n` +
        'next: parley answers review --wait  listen for the reviewer\n',
    )
  })
  test('carries the token of a LAN server and takes a path', async () => {
    put('review', doc('review'))
    const port = await fake(docs, { token: 'tk' })
    const r = await run(open, ['docs/parley/review.json', '--json'], root)
    expect(parse(r.out)).toMatchObject({
      ok: true,
      command: 'open',
      doc: 'review',
      url: `http://127.0.0.1:${port}/d/review?t=tk`,
      launched: false,
    })
  })
  test('with no server, says so and hints serve', async () => {
    put('review', doc('review'))
    const r = await run(open, ['review'], root)
    expect(r.code).toBe(1)
    expect(r.out).toBe('')
    expect(r.err).toBe(
      'parley open: no parley server runs for docs/parley\nnext: parley serve  start one\n',
    )
    const j = parse((await run(open, ['review', '--json'], root)).out)
    expect(j.error.code).toBe('no-server')
    expect(j.next[0].run).toBe('parley serve')
  })
  test('no such document', async () => {
    const r = await run(open, ['nope', '--json'], root)
    expect(r.code).toBe(1)
    expect(parse(r.out).error.code).toBe('no-document')
  })
  test('a document that waits on a listener hints status', async () => {
    put('review', doc('review'))
    await fake(docs)
    const { startHeartbeat } = await import('../src/lib/listener.ts')
    const beat = startHeartbeat(docs, 'review')
    try {
      const j = parse((await run(open, ['review', '--json'], root)).out)
      expect(j.next[0].run).toBe('parley status')
    } finally {
      beat.stop()
    }
  })
  test.skipIf(process.platform === 'win32')(
    '--launch runs the system opener with the link',
    async () => {
      put('review', doc('review'))
      const port = await fake(docs)
      const bin = join(root, 'bin')
      mkdirSync(bin)
      const log = join(root, 'opened.txt')
      for (const name of ['open', 'xdg-open']) {
        writeFileSync(join(bin, name), `#!/bin/sh\necho "$@" > '${log}'\n`)
        chmodSync(join(bin, name), 0o755)
      }
      const path = process.env['PATH']
      process.env['PATH'] = `${bin}:${path}`
      try {
        const r = await run(open, ['review', '--launch', '--json'], root)
        expect(parse(r.out)).toMatchObject({ ok: true, launched: true })
        expect(readFileSync(log, 'utf8').trim()).toBe(`http://127.0.0.1:${port}/d/review`)
      } finally {
        process.env['PATH'] = path
      }
    },
  )
  test.skipIf(process.platform === 'win32')(
    '--launch that fails still prints the link',
    async () => {
      put('review', doc('review'))
      const port = await fake(docs)
      const bin = join(root, 'bin')
      mkdirSync(bin)
      for (const name of ['open', 'xdg-open']) {
        writeFileSync(join(bin, name), '#!/bin/sh\nexit 3\n')
        chmodSync(join(bin, name), 0o755)
      }
      const path = process.env['PATH']
      process.env['PATH'] = `${bin}:${path}`
      try {
        const r = await run(open, ['review', '--launch'], root)
        expect(r.code).toBe(0)
        expect(r.out).toContain(`http://127.0.0.1:${port}/d/review\n`)
        expect(r.err).toContain('could not open a browser')
      } finally {
        process.env['PATH'] = path
      }
    },
  )
  test('a record whose port answers as something else is no server', async () => {
    put('review', doc('review'))
    await fake(docs, { who: { pid: process.pid + 1 } })
    const r = await run(open, ['review', '--json'], root)
    expect(r.code).toBe(1)
    expect(parse(r.out).error.code).toBe('no-server')
  })
  test('a record whose port refuses is no server', async () => {
    put('review', doc('review'))
    await fake(docs)
    for (const f of fakes.splice(0)) await new Promise((done) => f.close(done))
    expect((await run(open, ['review', '--json'], root)).code).toBe(1)
  })
  test('a server that does not answer in time still gets its link, with a warning', async () => {
    put('review', doc('review'))
    const port = await fake(docs, { delayMs: 2600 })
    const r = await run(open, ['review', '--json'], root)
    expect(r.code).toBe(0)
    const j = parse(r.out)
    expect(j.url).toBe(`http://127.0.0.1:${port}/d/review`)
    expect(j.warnings[0]).toContain('could not confirm')
  }, 15_000)
  test('serverBase brackets an IPv6 host', () => {
    expect(serverBase({ pid: 1, port: 9, host: '::1' })).toBe('http://[::1]:9')
  })
})

describe('parley stop', () => {
  test('with no server, says so and exits 0', async () => {
    const r = await run(stop, [], root)
    expect(r.code).toBe(0)
    expect(r.out).toBe(
      'no parley server runs for docs/parley; nothing to stop\nnext: parley status --machine  which servers run\n',
    )
    expect(parse((await run(stop, ['--json'], root)).out)).toMatchObject({ ok: true, stopped: [] })
  })
  test('a stale pid is not signalled: exit 0, a warning, the record removed', async () => {
    const other = spawn('sleep', ['30'], { stdio: 'ignore' })
    try {
      // Nothing listens on the port; the pid is somebody else's.
      writeServerInfo(docs, { pid: other.pid!, port: await closedPort(), host: '127.0.0.1' })
      const r = await run(stop, ['--json'], root)
      expect(r.code).toBe(0)
      const j = parse(r.out)
      expect(j).toMatchObject({ ok: true, stopped: [] })
      expect(j.warnings[0]).toContain('is not a parley server')
      expect(other.exitCode).toBeNull()
      expect(() => process.kill(other.pid!, 0)).not.toThrow()
      expect(listServers()).toEqual([])
      const text = await run(stop, [], root)
      expect(text.code).toBe(0)
    } finally {
      other.kill()
    }
  })
  test('a port that answers as another process is not signalled either', async () => {
    const other = spawn('sleep', ['30'], { stdio: 'ignore' })
    try {
      await fake(docs, { who: { pid: other.pid! + 1 } })
      const r = await run(stop, [], root)
      expect(r.code).toBe(0)
      expect(r.err).toContain('is not a parley server')
      expect(() => process.kill(other.pid!, 0)).not.toThrow()
    } finally {
      other.kill()
    }
  })
  test('when the port cannot say, nothing is signalled or removed, and it says so', async () => {
    await fake(docs, { delayMs: 2600 })
    const r = await run(stop, ['--json'], root)
    expect(r.code).toBe(1)
    const j = parse(r.out)
    expect(j.error.code).toBe('not-stopped')
    expect(j.error.message).toContain('cannot tell')
    expect(listServers()).toHaveLength(1)
    expect(() => process.kill(process.pid, 0)).not.toThrow()
  }, 15_000)
  test('an older server (404 on /whoami) is judged by its command line', async () => {
    // This test process is not a parley serve, so ps says no: nothing is signalled.
    await fake(docs, { status: 404 })
    const r = await run(stop, ['--json'], root)
    expect(r.code).toBe(0)
    expect(parse(r.out).warnings[0]).toContain('is not a parley server')
  })
  test('a partial failure under --all keeps the servers that did stop', async () => {
    const { child, url } = await startServe(root, docs)
    const other = join(root, 'other')
    mkdirSync(other)
    try {
      await fake(other, { delayMs: 2600 })
      const exited = new Promise((done) => child.once('exit', done))
      const r = await run(stop, ['--all', '--json'], root)
      expect(r.code).toBe(1)
      const j = parse(r.out)
      expect(j.stopped).toEqual([{ url, pid: child.pid, dir: docs }])
      expect(j.error.message).toContain('cannot tell')
      await exited
    } finally {
      child.kill()
    }
  }, 30_000)
  test('--all or --machine with a folder is a usage error, and so are both together', async () => {
    for (const args of [
      ['--all', docs],
      ['--machine', docs],
      ['--all', '--machine'],
    ])
      expect((await run(stop, args, root)).code).toBe(2)
  })

  describe('scope', () => {
    // Records whose port answers as another process: stop touches them (removes the record,
    // warns) but signals nothing, so it shows which servers a scope reaches without a real one.
    let elsewhere: string
    beforeEach(async () => {
      elsewhere = realpathSync(mkdtempSync(join(tmpdir(), 'parley-else-')))
      mkdirSync(join(elsewhere, '.git'))
      mkdirSync(join(root, 'sub'))
      await fake(docs, { who: { pid: process.pid + 1 } })
      await fake(join(root, 'sub'), { who: { pid: process.pid + 1 } })
      await fake(elsewhere, { who: { pid: process.pid + 1 } })
    })
    afterEach(() => rmSync(elsewhere, { recursive: true, force: true }))

    test('--all reaches this checkout and leaves another checkout alone', async () => {
      const r = await run(stop, ['--all', '--json'], root)
      expect(r.code).toBe(0)
      const j = parse(r.out)
      expect(j.scope).toBe('checkout')
      expect(j.warnings).toHaveLength(2)
      expect(listServers().map((s) => s.dir)).toEqual([elsewhere])
    })
    test('--all from a folder inside the checkout uses the same checkout', async () => {
      await run(stop, ['--all', '--json'], docs)
      expect(listServers().map((s) => s.dir)).toEqual([elsewhere])
    })
    test('--all leaves a nested worktree alone, and so does status', async () => {
      // A linked worktree has a `.git` file, not a directory.
      const wt = join(root, '.claude', 'worktrees', 'wt')
      mkdirSync(wt, { recursive: true })
      writeFileSync(join(wt, '.git'), 'gitdir: /elsewhere\n')
      await fake(wt, { who: { pid: process.pid + 1 } })
      const st = parse((await run(status, ['--json'], root)).out)
      expect(st.servers.map((x: any) => x.dir)).not.toContain(wt)
      const r = parse((await run(stop, ['--all', '--json'], root)).out)
      expect(r.warnings).toHaveLength(2)
      expect(listServers().map((x) => x.dir)).toContain(wt)
    })
    test('with no git root, --all reaches only the working directory, not nested repos', async () => {
      const plain = realpathSync(mkdtempSync(join(tmpdir(), 'parley-plain-')))
      const inner = join(plain, 'inner')
      mkdirSync(join(inner, '.git'), { recursive: true })
      try {
        await fake(plain, { who: { pid: process.pid + 1 } })
        await fake(inner, { who: { pid: process.pid + 1 } })
        const st = parse((await run(status, ['--json'], plain)).out)
        expect(st.servers.map((x: any) => x.dir)).toEqual([])
        const r = parse((await run(stop, ['--all', '--json'], plain)).out)
        expect(r.warnings).toHaveLength(1)
        expect(listServers().map((x) => x.dir)).toContain(inner)
        expect(listServers().map((x) => x.dir)).not.toContain(plain)
      } finally {
        rmSync(plain, { recursive: true, force: true })
      }
    })
    test('text output names the scope on stderr; --json does not', async () => {
      const text = await run(stop, ['--all'], root)
      expect(text.err).toContain(`parley: scope: checkout ${root}\n`)
      expect(text.out).not.toContain('scope')
      expect((await run(stop, ['--machine'], root)).err).toContain('parley: scope: machine\n')
      expect((await run(stop, ['--all', '--json'], root)).err).not.toContain('scope:')
    })
    test('--machine reaches every checkout', async () => {
      const j = parse((await run(stop, ['--machine', '--json'], root)).out)
      expect(j.scope).toBe('machine')
      expect(j.warnings).toHaveLength(3)
      expect(listServers()).toEqual([])
    })
    test('with no folder it reaches docs/parley alone', async () => {
      const j = parse((await run(stop, ['--json'], root)).out)
      expect(j.scope).toBe('folder')
      expect(j.warnings).toHaveLength(1)
      expect(listServers()).toHaveLength(2)
    })
    test('--all with nothing in this checkout says so and names the scope', async () => {
      const bare = realpathSync(mkdtempSync(join(tmpdir(), 'parley-bare-')))
      mkdirSync(join(bare, '.git'))
      try {
        const r = await run(stop, ['--all'], bare)
        expect(r.out).toBe(
          'no parley server runs for this checkout; nothing to stop\nnext: parley status --machine  which servers run\n',
        )
        expect(listServers()).toHaveLength(3)
      } finally {
        rmSync(bare, { recursive: true, force: true })
      }
    })
  })
})

/** Start `parley serve` as a child and wait for its json line. */
async function startServe(cwd: string, dir: string) {
  const child = spawn(
    process.execPath,
    [...NODE_TS, ENTRY, 'serve', dir, '--port', '0', '--json'],
    {
      cwd,
      stdio: ['ignore', 'pipe', 'pipe'],
    },
  )
  let out = ''
  await new Promise<void>((resolve, reject) => {
    const t = setTimeout(() => reject(new Error(`no output: ${out}`)), 15_000)
    child.stdout.on('data', (d) => {
      out += d
      if (out.includes('\n')) {
        clearTimeout(t)
        resolve()
      }
    })
  })
  return { child, url: parse(out.split('\n')[0]!).url as string }
}

describe('a real serve', () => {
  test('a second serve on the same folder reuses the first and prints its link', async () => {
    put('review', doc('review'))
    const first = await startServe(root, docs)
    try {
      const second = await new Promise<{ code: number | null; out: string }>((done) => {
        const c = spawn(
          process.execPath,
          [...NODE_TS, ENTRY, 'serve', docs, '--port', '0', '--json'],
          {
            cwd: root,
            stdio: ['ignore', 'pipe', 'ignore'],
          },
        )
        let out = ''
        c.stdout.on('data', (d) => (out += d))
        c.on('exit', (code) => done({ code, out }))
      })
      expect(second.code).toBe(0)
      const j = parse(second.out.split('\n')[0]!)
      expect(j.reused).toBe(true)
      expect(j.url).toBe(first.url)
      // The first is still the one on record, and answers.
      expect(listServers()).toHaveLength(1)
      expect((await fetch(first.url)).status).toBe(200)
    } finally {
      first.child.kill()
    }
  }, 60_000)

  test('serve notes the config of the folder it is given, not the working directory', async () => {
    const project = mkdtempSync(join(tmpdir(), 'parley-serve-cfg-'))
    try {
      mkdirSync(join(project, '.git'))
      writeFileSync(join(project, 'parley.config.json'), '{}')
      mkdirSync(join(project, 'docs'))
      writeFileSync(join(project, 'docs/review.json'), JSON.stringify(doc('review')))
      const child = spawn(
        process.execPath,
        [...NODE_TS, ENTRY, 'serve', join(project, 'docs'), '--port', '0', '--json'],
        { cwd: root, stdio: ['ignore', 'pipe', 'pipe'] },
      )
      let err = ''
      child.stderr.on('data', (d) => (err += d))
      try {
        await new Promise<void>((done, fail) => {
          const t = setTimeout(() => fail(new Error('no output')), 15_000)
          child.stdout.on('data', () => {
            clearTimeout(t)
            done()
          })
        })
        expect(err).toContain(`not loading ${realpathSync(project)}/parley.config.json (`)
      } finally {
        child.kill()
      }
    } finally {
      rmSync(project, { recursive: true, force: true })
    }
  }, 60_000)

  /** Run `parley serve` to its first output line (it exits when it reuses a server). */
  const serveOnce = (...args: string[]) =>
    new Promise<{ code: number | null; out: string; err: string }>((done) => {
      const c = spawn(process.execPath, [...NODE_TS, ENTRY, 'serve', docs, '--json', ...args], {
        cwd: root,
        stdio: ['ignore', 'pipe', 'pipe'],
      })
      let out = ''
      let err = ''
      c.stdout.on('data', (d) => (out += d))
      c.stderr.on('data', (d) => (err += d))
      c.on('exit', (code) => done({ code, out, err }))
    })

  test('a reused serve warns on every flag it drops', async () => {
    put('review', doc('review'))
    const first = await startServe(root, docs)
    try {
      const second = await serveOnce(
        '--port',
        '0',
        '--host',
        '127.0.0.1',
        '--root',
        root,
        '--storybook=http://localhost:6006',
      )
      expect(second.code).toBe(0)
      const w = parse(second.out.split('\n')[0]!).warnings as string[]
      expect(w.map((x) => x.split(' ')[0])).toEqual(['--port', '--host', '--root', '--storybook'])
    } finally {
      first.child.kill()
    }
  }, 60_000)

  test('a server of another build is not reused: the error says how to replace it', async () => {
    put('review', doc('review'))
    const first = await startServe(root, docs)
    try {
      const rec = serverFile(docs)
      const record = JSON.parse(readFileSync(rec, 'utf8'))
      writeFileSync(rec, JSON.stringify({ ...record, build: 'an-older-build' }))
      const second = await serveOnce('--port', '0')
      expect(second.code).toBe(1)
      const j = parse(second.out.split('\n')[0]!)
      expect(j.error.code).toBe('already-running')
      expect(j.error.message).toContain('another build')
      expect(j.next[0].run).toBe('parley stop')
    } finally {
      first.child.kill()
    }
  }, 60_000)

  test('two serve commands started together start one server', async () => {
    put('review', doc('review'))
    const kids: ChildProcess[] = []
    const start = () =>
      new Promise<string>((done) => {
        const c = spawn(
          process.execPath,
          [...NODE_TS, ENTRY, 'serve', docs, '--port', '0', '--json'],
          {
            cwd: root,
            stdio: ['ignore', 'pipe', 'ignore'],
          },
        )
        kids.push(c)
        let out = ''
        c.stdout.on('data', (d) => {
          out += d
          if (out.includes('\n')) done(out.split('\n')[0]!)
        })
      })
    try {
      const lines = (await Promise.all([start(), start()])).map((l) => parse(l))
      expect(lines.filter((l) => l.reused === true)).toHaveLength(1)
      expect(lines[0]!.url).toBe(lines[1]!.url)
      expect(listServers()).toHaveLength(1)
    } finally {
      for (const k of kids) k.kill()
    }
  }, 60_000)

  test('shows in status, gives a link from open, and stops with stop', async () => {
    put('review', doc('review'))
    const { child, url } = await startServe(root, docs)
    try {
      const st = parse((await run(status, ['--json'], root)).out)
      expect(st.servers).toHaveLength(1)
      expect(st.servers[0]).toMatchObject({ url, pid: child.pid, dir: docs })
      expect(st.servers[0].documents[0]).toMatchObject({ id: 'review', waitsOn: 'reviewer' })

      const op = await run(open, ['review', '--json'], root)
      const page = parse(op.out).url as string
      expect(page).toBe(`${url}d/review`)
      expect((await fetch(page)).status).toBe(200)

      const exited = new Promise((done) => child.once('exit', done))
      const sp = await run(stop, ['--json'], root)
      expect(sp.code).toBe(0)
      expect(parse(sp.out).stopped).toEqual([{ url, pid: child.pid, dir: docs }])
      await exited
      expect(listServers()).toEqual([])
      expect((await run(status, [], root)).out).toContain('no parley server runs')
      await expect(fetch(page)).rejects.toThrow()
    } finally {
      child.kill()
      await sleep(0)
    }
  }, 60_000)
})

describe('stop scope with real servers in two checkouts', () => {
  test('--all stops this checkout only; --machine stops both', async () => {
    const other = realpathSync(mkdtempSync(join(tmpdir(), 'parley-other-')))
    mkdirSync(join(other, '.git'))
    const otherDocs = join(other, 'docs', 'parley')
    mkdirSync(otherDocs, { recursive: true })
    const kids: ChildProcess[] = []
    try {
      const mine = await startServe(root, docs)
      const theirs = await startServe(other, otherDocs)
      kids.push(mine.child, theirs.child)
      const exits = (c: ChildProcess) => new Promise((done) => c.once('exit', done))
      const mineExited = exits(mine.child)
      const theirsExited = exits(theirs.child)

      const r = await run(stop, ['--all', '--json'], root)
      expect(r.code).toBe(0)
      expect(parse(r.out)).toMatchObject({
        scope: 'checkout',
        stopped: [{ url: mine.url, pid: mine.child.pid, dir: docs }],
      })
      await mineExited
      expect(theirs.child.exitCode).toBeNull()
      expect((await fetch(theirs.url)).status).toBe(200)
      expect(listServers().map((s) => s.dir)).toEqual([otherDocs])

      const all = await run(stop, ['--machine', '--json'], root)
      expect(parse(all.out)).toMatchObject({
        scope: 'machine',
        stopped: [{ url: theirs.url, pid: theirs.child.pid, dir: otherDocs }],
      })
      await theirsExited
      expect(listServers()).toEqual([])
    } finally {
      for (const k of kids) k.kill()
      rmSync(other, { recursive: true, force: true })
    }
  }, 60_000)
})

describe('edit commands hint open when a server runs', () => {
  test('set hints open with the document argument', async () => {
    put('review', doc('review'))
    writeServerInfo(docs, { pid: process.pid, port: 4321, host: '127.0.0.1' })
    const { set } = await import('../src/commands/edit.ts')
    const r = await run(set, ['review', 'p', 'text=Changed.', '--json'], root)
    expect(r.code).toBe(0)
    expect(parse(r.out).next[1].run).toBe('parley open review')
  })
})
