/**
 * Row 3, the server stays up and responsive. A `parley serve` child process gets malformed Host
 * headers, malformed PUT requests and malformed answers files as PUT bodies over raw sockets; each
 * must get a 4xx, and the process must still run and serve `/` at the end. The server fuzzer then
 * runs with a fixed seed, and the suite's seven-tab test checks each tab saves within one second.
 * The temp folder and the child server are removed in a `finally`.
 */
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { connect } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import {
  runTests,
  counts,
  CLI,
  fuzz,
  FUZZ_SEED,
  type RowResult,
  SEE_OUTPUT,
  type ChildServer,
  serveChild,
  timed,
  whyFailed,
} from './lib.ts'

const DOC = {
  id: 'demo',
  title: 'Demo',
  created: '2026-10-18',
  blocks: [{ type: 'prose', id: 'p1', text: 'Hello.' }],
  questions: [
    {
      id: 'q1',
      prompt: 'Pick',
      kind: 'single',
      options: [
        { id: 'a', title: 'A' },
        { id: 'b', title: 'B' },
      ],
    },
  ],
}
const ANSWERS = { doc: 'demo', updated: 't', verdict: 'reviewing', comments: [], choices: {} }

/** Host header values that must be refused. `null` sends no Host header at all. */
const HOSTS: (string | null)[] = [
  null,
  '',
  'evil.example',
  'evil.example:4321',
  'localhost.evil.example',
  '127.0.0.1.evil.example',
  '127.0.0.2.nip.io',
  'user@localhost',
  '[::1',
  '[::2]',
  'local host',
  '%6Cocalhost',
  'x'.repeat(5000),
  'localhost\u0000',
]

/** Malformed answers files sent as a PUT body. */
const ANSWERS_FILES: unknown[] = [
  null,
  [],
  'text',
  0,
  { doc: 'demo' },
  { ...ANSWERS, doc: 'other' },
  { ...ANSWERS, comments: {} },
  { ...ANSWERS, comments: null, choices: [] },
  { ...ANSWERS, verdict: 'done' },
  { ...ANSWERS, choices: { q1: { at: 'x' } } },
  { ...ANSWERS, choices: { q1: { selected: [1], at: 'x' } } },
  { ...ANSWERS, choices: { q1: { selected: 'a', at: 'x' } } },
  { ...ANSWERS, comments: [{ id: 'c1', node: 'p1', text: 1, at: 't' }] },
  { ...ANSWERS, comments: [{ id: 'c1', node: 'p1', text: 'x', at: 't', replies: [{}] }] },
  { ...ANSWERS, comments: [{ node: 'p1', text: 'x', at: 't' }] },
  { ...ANSWERS, summary: 5 },
  { ...ANSWERS, updated: 5 },
  { ...ANSWERS, finished: 7 },
]

interface Raw {
  status: number
  etag?: string
}

/** Sends `head` and `body` as written over one socket and reads the status line. 0: no answer. */
function raw(port: number, head: string, body: Buffer | string = ''): Promise<Raw> {
  return new Promise((resolve) => {
    const s = connect(port, '127.0.0.1')
    let got = ''
    const done = () => {
      const status = Number(/^HTTP\/1\.[01] (\d{3})/.exec(got)?.[1] ?? 0)
      const etag = /^etag: *(.+?)\r?$/im.exec(got)?.[1]
      resolve(etag ? { status, etag } : { status })
      s.destroy()
    }
    const timer = setTimeout(done, 5000)
    s.on('data', (c) => {
      got += c.toString('latin1')
      if (/\r\n\r\n/.test(got)) {
        clearTimeout(timer)
        done()
      }
    })
    s.on('error', () => {
      clearTimeout(timer)
      done()
    })
    s.on('end', () => {
      clearTimeout(timer)
      done()
    })
    s.write(head)
    s.end(body)
  })
}

const request = (
  method: string,
  path: string,
  host: string | null,
  headers: string[],
  len: number,
) =>
  [
    `${method} ${path} HTTP/1.1`,
    ...(host === null ? [] : [`Host: ${host}`]),
    ...headers,
    `Content-Length: ${len}`,
    'Connection: close',
    '',
    '',
  ].join('\r\n')

/** The seven-tab test this row runs; it must run and pass. */
const SEVEN_TABS = 'AC-2: seven open tabs'
const SEVEN_TABS_TEST = `the page keeps every edit > ${SEVEN_TABS} each save an answer within one second`

export async function run(): Promise<RowResult> {
  const base = mkdtempSync(join(tmpdir(), 'parley-acceptance-server-'))
  const failures: string[] = []
  const output: string[] = []
  let sent = 0
  let server: ChildServer | undefined
  try {
    writeFileSync(join(base, 'demo.json'), JSON.stringify(DOC))
    const [[f, t], seconds] = await timed(async () => {
      server = await serveChild(process.execPath, CLI, base, base)
      const child = server
      const host = `127.0.0.1:${child.port}`
      const expect4xx = (what: string, r: Raw) => {
        sent++
        if (r.status < 400 || r.status > 499)
          failures.push(`${what}: got ${r.status || 'no answer'}`)
      }
      const get = (path: string, h: string | null = host) =>
        raw(child.port, request('GET', path, h, [], 0))
      /** A PUT with the document's current etag, or with `ifMatch` as the only If-Match when given. */
      const put = async (body: Buffer | string, path = '/a/demo', ifMatch?: string) => {
        const etag = ifMatch ?? (await get('/a/demo')).etag ?? '"none"'
        const b = typeof body === 'string' ? Buffer.from(body) : body
        return raw(
          child.port,
          request(
            'PUT',
            path,
            host,
            [`If-Match: ${etag}`, 'Content-Type: application/json'],
            b.length,
          ),
          b,
        )
      }

      for (const h of HOSTS)
        for (const path of ['/', '/d/demo', '/a/demo'])
          expect4xx(`GET ${path} with Host ${JSON.stringify(h)?.slice(0, 40)}`, await get(path, h))
      // A second, foreign Host header after a good one.
      expect4xx(
        'GET / with two Host headers',
        await raw(child.port, request('GET', '/', host, ['Host: evil.example'], 0)),
      )
      expect4xx('GET with a malformed percent escape', await get('/f/%E0%A4%A'))

      // Malformed PUT requests.
      const good = JSON.stringify(ANSWERS)
      expect4xx(
        'PUT with no If-Match',
        await raw(child.port, request('PUT', '/a/demo', host, [], good.length), good),
      )
      expect4xx('PUT with a stale If-Match', await put(good, '/a/demo', '"stale"'))
      expect4xx('PUT to a document that does not exist', await put(good, '/a/missing'))
      expect4xx('PUT to a path with ..', await put(good, '/a/../demo.json'))
      expect4xx('PUT to /d/', await put(good, '/d/demo'))
      expect4xx('PUT with a body that is not JSON', await put('{"doc": "demo",'))
      expect4xx('PUT with an empty body', await put(''))
      expect4xx(
        'PUT with invalid UTF-8',
        await put(Buffer.from([0x7b, 0x22, 0xff, 0xfe, 0x22, 0x7d])),
      )
      expect4xx('PUT with a prototype key', await put('{"__proto__": {"doc": "demo"}}'))
      expect4xx('PUT with a 20 MB body', await put(`"${'x'.repeat(20_000_000)}"`))
      for (const a of ANSWERS_FILES)
        expect4xx(
          `PUT answers file ${JSON.stringify(a).slice(0, 60)}`,
          await put(JSON.stringify(a)),
        )

      const died = !child.alive()
      if (died) failures.push('the server process exited')
      const after = await get('/')
      if (after.status !== 200) failures.push(`GET / after the fixtures: ${after.status}`)
      const out = await child.stop()
      if (died) output.push(out.stderr.slice(-1500))
      return [
        await fuzz(['server']),
        await runTests(['keep-edits.spec.ts'], [SEVEN_TABS_TEST]),
      ] as const
    })
    output.push(...f.output, ...t.tail)
    const ok = failures.length === 0 && f.ok && t.ok
    return {
      row: '3',
      title: 'The server stays up and responsive',
      status: ok ? 'pass' : 'fail',
      summary:
        `${sent - failures.filter((x) => x.includes(': got')).length} of ${sent} malformed Host, PUT and answers-file requests got a 4xx and the server stayed up. ` +
        `Server fuzzer: ${f.ok ? 'passed' : 'failed'}. Seven tabs each saved within one second: ${t.ok ? 'yes' : 'no'}.`,
      details: [
        `${HOSTS.length + 1} malformed Host headers on /, /d/demo and /a/demo; 10 malformed PUT requests; ${ANSWERS_FILES.length} malformed answers files as PUT bodies.`,
        'A Host that names localhost with a bad port (localhost:abc) is served, as tests/files.test.ts intends; it is not in this list.',
        `Server fuzzer (seed ${FUZZ_SEED}):`,
        ...f.lines.map((l) => `  ${l}`),
        `Seven-tab test (keep-edits.spec.ts ${SEVEN_TABS}): ${counts(t)}.`,
        ...failures,
        ...(t.ok ? [] : [`Seven-tab test: ${whyFailed(t)}.`]),
        ...(ok ? [] : [SEE_OUTPUT]),
      ],
      output,
      seconds,
    }
  } finally {
    await server?.stop().catch(() => undefined)
    rmSync(base, { recursive: true, force: true })
  }
}
