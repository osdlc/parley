/**
 * Server fuzzer: starts the server on a scratch project and sends it hostile input.
 *
 *  - `PUT /a/demo` with every field of a valid answers body replaced by odd values, with
 *    prototype-named keys, with several random changes at once, and with raw junk, each sent with
 *    `If-Match` set to the ETag a `GET /a/demo` just gave, to an answers file it removed first. The
 *    answer must be 200 or 400, never anything else (a 409 or 428 means the fuzzer's own save
 *    was wrong).
 *  - `POST /a/demo` (an agent change) with each field of every valid change replaced by odd
 *    values, with random changes, and with raw junk, against an answers file that holds comment `c1`.
 *    The answer must be 200, a deliberate 400, or a 404 for a reply to an id it does not hold.
 *    After a 200 the answers file must pass the answers shape check, and the same body sent again must
 *    get 200; a reply with an id must leave the file as it was. Also: a change sent as another
 *    content type (415), and a change while another live process holds the lock (503).
 *  - A reply and a page save against a broken answers file (not JSON, not an object, a comment, a
 *    choice or a reply of the wrong type, or a choice without `selected`) must both get 500 naming
 *    it and leave the file as it is. Against an answers file without `comments` or `choices` both get 200.
 *  - After each body, `GET /`, `/d/demo` and `/a/demo` must not answer 5xx, and
 *    `parley answers` (plain and `--mark-read`) must exit 0 without throwing, on whatever answers file
 *    the body left.
 *  - A list of malformed and traversal URLs must not answer 5xx.
 *
 * `runs` counts PUT bodies; POST bodies get a fifth as many. The bodies are random (a mutation of
 * the valid body, a hand-written special body, or raw junk). With `fixed`, the field-by-field set
 * (about 500 PUT bodies and as many changes) runs first. The broken-file, lock and URL checks
 * are fixed and always run.
 */
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { hostname, tmpdir } from 'node:os'
import { join } from 'node:path'

import * as fc from 'fast-check'

import { main as answers } from '../src/commands/answers.ts'
import { answersProblem } from '../src/lib/answers-shape.ts'
import { type Server, startServer } from '../src/commands/serve.ts'
import { assertProperty, clip, errMsg, type Fuzzer, Problems } from './lib.ts'
import { allPaths, applyOps, opsArb, setAt } from './mutations.ts'

const AT = '2026-10-16T00:00:00.000Z'
const DOC = {
  id: 'demo',
  title: 'Demo',
  created: '2026-10-11',
  blocks: [{ type: 'prose', id: 'p1', text: 'Hello.' }],
  questions: [
    {
      id: 'q1',
      kind: 'single',
      prompt: 'Pick',
      options: [
        { id: 'a', title: 'A' },
        { id: 'b', title: 'B' },
      ],
    },
  ],
}
const valid = (): Record<string, any> => ({
  doc: 'demo',
  updated: AT,
  verdict: 'reviewing',
  comments: [
    {
      id: 'c1',
      node: 'p1',
      text: 'hi',
      at: AT,
      replies: [{ id: 'm1', from: 'agent', text: 'r', at: AT }],
    },
  ],
  choices: { q1: { selected: ['a'], at: AT, history: [{ selected: ['b'], at: AT }] } },
})
const WEIRD: unknown[] = [
  null,
  0,
  -1,
  1e308,
  '',
  'x',
  true,
  [],
  {},
  [1],
  { a: 1 },
  '__proto__',
  '\u0000',
  'a'.repeat(5000),
]
const SPECIAL: Record<string, any>[] = [
  { ...valid(), choices: JSON.parse('{"__proto__":{"selected":["a"],"at":"x"}}') },
  {
    ...valid(),
    choices: { constructor: { selected: ['a'], at: AT }, toString: { selected: [], at: AT } },
  },
  { ...valid(), seen: { constructor: 'x', __proto__: 'y' } },
  { ...valid(), seenReplies: { constructor: 'x', __proto__: 'y' } },
  {
    ...valid(),
    comments: [
      {
        id: 'c1',
        node: 'p1',
        text: 'hi',
        at: AT,
        selector: { type: 'TextQuoteSelector', exact: 1 },
      },
    ],
  },
  {
    ...valid(),
    comments: [
      {
        id: 'c1',
        node: 'p1',
        text: 'hi',
        at: AT,
        replies: [{ id: 'm1', from: 'agent', text: 'r', at: AT, sent: 5 }],
      },
    ],
  },
]
const RAW = ['', '{', '[]', '"x"', '{"doc":"demo"}', 'ÿþ', 'null']
const CHANGES = (): Record<string, any>[] => [
  { op: 'reply', to: 'c1', text: 'r', id: 'x1', action: 'answered', model: 'm', harness: 'h' },
  { op: 'reply', to: 'q1', text: 'r' },
  { op: 'reply', to: 'nope', text: 'r' },
  { op: 'new-round' },
  { op: 'mark-read', at: AT },
]
const BROKEN = 'the answers file is broken:'
const URLS = [
  '/%',
  '/d/%E0%A4%A',
  '/f/%2e%2e/etc/passwd',
  '/x/..%2f..%2fetc',
  '/a/demo/../../x',
  '//evil.com/',
  '/\\evil.com',
  '/f/' + 'a/'.repeat(3000),
  '/d/__proto__',
  '/a/constructor',
  '/w/%00',
  '/resolve?n=__proto__&n=constructor',
  '/x/%00.png',
]

export const server: Fuzzer = {
  name: 'server',
  about: 'the server and `parley answers` survive hostile bodies, answers files and URLs',
  runs: 1000,
  quickRuns: 30,
  async run({ runs, seed, fixed }) {
    const root = mkdtempSync(join(tmpdir(), 'parley-fuzz-server-'))
    let server: Server | undefined
    const docs = join(root, 'docs', 'parley')
    const answersPath = join(docs, 'demo.answers.json')
    let port = 0
    const url = (p: string) => `http://127.0.0.1:${port}${p}`
    const io = { stdout: () => {}, stderr: () => {} }

    /** Whether the body parses as JSON; a body that does not is a deliberate 400. */
    const isJson = (body: string) => {
      try {
        JSON.parse(body)
        return true
      } catch {
        return false
      }
    }

    /** What went wrong with this body, as `key :: detail` lines. */
    async function probe(body: string): Promise<string[]> {
      const bad: string[] = []
      rmSync(answersPath, { force: true })
      const version = (await fetch(url('/a/demo'))).headers.get('etag') ?? ''
      const r = await fetch(url('/a/demo'), {
        method: 'PUT',
        headers: { 'if-match': version },
        body,
      })
      if (r.status === 400) {
        // The server answers an unexpected exception in its handler with 400 too, so only the
        // rejections it sends on purpose count: a body that is not JSON, not an answers file,
        // or for another document. (A broken answers file is a 500; this probe removes it first.)
        const text = await r.text()
        if (isJson(body) && !text.startsWith('not an answers file:') && text !== 'doc id mismatch')
          bad.push(`PUT answered 400 :: not a deliberate rejection: ${text.slice(0, 80)}`)
      } else if (r.status !== 200) bad.push(`PUT answered ${r.status} :: expected 200 or 400`)
      return [...bad, ...(await after())]
    }

    /** As `probe`, for an agent change sent to an answers file that holds comment `c1`. */
    async function probePost(body: string): Promise<string[]> {
      const bad: string[] = []
      writeFileSync(answersPath, JSON.stringify(valid()))
      const r = await postChange(body)
      const text = await r.text()
      if (r.status === 200) {
        const stored = readFileSync(answersPath, 'utf8')
        const problem = answersProblem(JSON.parse(stored))
        if (problem) bad.push(`POST stored a bad answers file :: ${problem}`)
        const again = await postChange(body)
        if (again.status !== 200)
          bad.push(
            `POST sent again answered ${again.status} :: ${(await again.text()).slice(0, 80)}`,
          )
        const c = JSON.parse(body) as Record<string, unknown>
        if (
          c['op'] === 'reply' &&
          c['id'] !== undefined &&
          readFileSync(answersPath, 'utf8') !== stored
        )
          bad.push('POST sent again changed the answers file :: a reply with an id is stored once')
      } else if (r.status === 400) {
        if (isJson(body) && !text.startsWith('not an agent change:'))
          bad.push(`POST answered 400 :: not a deliberate rejection: ${text.slice(0, 80)}`)
      } else if (r.status !== 404 || !text.startsWith('no comment or question with id'))
        bad.push(`POST answered ${r.status} :: expected 200, 400 or a missing id's 404`)
      return [...bad, ...(await after())]
    }

    const postChange = (body: string, type = 'application/json') =>
      fetch(url('/a/demo'), { method: 'POST', headers: { 'content-type': type }, body })

    /** Changes the shape check cannot reach: content type, a broken answers file, a held lock. */
    async function postEdges(): Promise<string[]> {
      const problems = new Problems()
      const reply = JSON.stringify(CHANGES()[0])
      const expectAnswer = async (
        label: string,
        r: Response,
        status: number,
        starts: string | RegExp,
      ) => {
        const text = await r.text()
        const ok =
          r.status === status &&
          (typeof starts === 'string' ? text.startsWith(starts) : starts.test(text))
        if (!ok) problems.add(label, `${label} answered ${r.status} :: ${text.slice(0, 80)}`)
      }
      writeFileSync(answersPath, JSON.stringify(valid()))
      await expectAnswer('POST as text/plain', await postChange(reply, 'text/plain'), 415, '')
      const edits: [string, (d: any) => unknown, string][] = [
        ['replies "x"', (d) => (d.comments[0].replies = 'x'), 'c1'],
        ['replies [null]', (d) => (d.comments[0].replies = [null]), 'c1'],
        ['replies [1]', (d) => (d.comments[0].replies = [1]), 'c1'],
        ['comments "x"', (d) => (d.comments = 'x'), 'c1'],
        ['comments [null]', (d) => (d.comments = [null]), 'c1'],
        ['choices.q1 "x"', (d) => (d.choices.q1 = 'x'), 'q1'],
        ['choices null', (d) => (d.choices = null), 'q1'],
        ['choices []', (d) => (d.choices = []), 'q1'],
        ['a choice without selected', (d) => delete d.choices.q1.selected, 'q1'],
      ]
      const broken: [string, string, string][] = [
        ...edits.map(([what, edit, to]): [string, string, string] => {
          const d = valid()
          edit(d)
          return [`with ${what}`, JSON.stringify(d), to]
        }),
        ['that is a list', '[]', 'c1'],
        ['that is not JSON', '{"doc":"demo",', 'c1'],
        ['that is null', 'null', 'c1'],
      ]
      for (const [what, text, to] of broken) {
        // A change and a page save both refuse it, and neither touches it.
        writeFileSync(answersPath, text)
        const change = JSON.stringify({ ...CHANGES()[0], to, id: 'broken1' })
        await expectAnswer(`POST to an answers file ${what}`, await postChange(change), 500, BROKEN)
        const version = (await fetch(url('/a/demo'))).headers.get('etag') ?? ''
        const save = await fetch(url('/a/demo'), {
          method: 'PUT',
          headers: { 'if-match': version },
          body: JSON.stringify(valid()),
        })
        await expectAnswer(`PUT to an answers file ${what}`, save, 500, BROKEN)
        if (readFileSync(answersPath, 'utf8') !== text)
          problems.add(
            'broken answers file written',
            `an answers file ${what} was written :: a broken file must be left as it is\n${text}`,
          )
      }
      // A missing list counts as empty: a page save and a reply both go through.
      for (const [what, drop, to] of [
        ['comments', 'comments', 'q1'],
        ['choices', 'choices', 'c1'],
      ] as const) {
        const d = valid()
        delete d[drop]
        writeFileSync(answersPath, JSON.stringify(d))
        const change = JSON.stringify({ ...CHANGES()[0], to, id: 'missing1' })
        await expectAnswer(
          `POST to an answers file without ${what}`,
          await postChange(change),
          200,
          '',
        )
        writeFileSync(answersPath, JSON.stringify(d))
        const version = (await fetch(url('/a/demo'))).headers.get('etag') ?? ''
        const save = await fetch(url('/a/demo'), {
          method: 'PUT',
          headers: { 'if-match': version },
          body: JSON.stringify(valid()),
        })
        await expectAnswer(`PUT to an answers file without ${what}`, save, 200, '')
      }
      writeFileSync(answersPath, JSON.stringify(valid()))
      // This process is alive, so the server waits for the lock and gives up.
      writeFileSync(
        `${answersPath}.lock`,
        JSON.stringify({ pid: process.pid, host: hostname(), token: 'fuzz' }) + '\n',
      )
      try {
        await expectAnswer(
          'POST while the lock is held',
          await postChange(reply),
          503,
          /is held by pid/,
        )
      } finally {
        rmSync(`${answersPath}.lock`, { force: true })
      }
      return problems.list()
    }

    /** After any body: the pages and `parley answers` still work, whatever the answers file holds. */
    async function after(): Promise<string[]> {
      const bad: string[] = []
      for (const p of ['/', '/d/demo', '/a/demo']) {
        const g = await fetch(url(p))
        if (g.status >= 500)
          bad.push(`GET ${p} answered ${g.status} :: ${(await g.text()).slice(0, 80)}`)
      }
      for (const args of [[], ['--mark-read']]) {
        const name = args.length ? '`answers --mark-read`' : '`answers`'
        try {
          const c = await answers(['demo', docs, ...args], { io, cwd: root, env: {} } as any)
          if (c !== 0) bad.push(`${name} exited ${c} :: expected 0`)
        } catch (e) {
          bad.push(`${name} threw :: ${errMsg(e)}`)
        }
      }
      return bad
    }

    /** The body a property sends: what went wrong with it fails the case. */
    const hold =
      (what: string, send: (body: string) => Promise<string[]>) => async (body: string) => {
        const bad = await send(body)
        if (bad.length)
          throw new Error(`${bad.join('\n')}\n${what} /a/demo with body: ${clip(body, 1500)}`)
      }

    try {
      mkdirSync(docs, { recursive: true })
      writeFileSync(join(docs, 'demo.json'), JSON.stringify(DOC))
      server = startServer({ dir: docs, port: 0, root })
      port = await server.ready

      const putBody = fc.oneof(
        { weight: 1, arbitrary: fc.constantFrom(...RAW) },
        { weight: 1, arbitrary: fc.constantFrom(...SPECIAL.map((b) => JSON.stringify(b))) },
        {
          weight: 8,
          arbitrary: opsArb(4).map((ops) => JSON.stringify(applyOps(valid(), ops).doc)),
        },
      )
      const putExamples: [string][] = []
      const postExamples: [string][] = []
      if (fixed) {
        for (const p of allPaths(valid()))
          for (const w of WEIRD) {
            const d = valid()
            setAt(d, p, w)
            putExamples.push([JSON.stringify(d)])
          }
        for (const b of [...SPECIAL.map((b) => JSON.stringify(b)), ...RAW]) putExamples.push([b])
        for (const [i, c] of CHANGES().entries()) {
          postExamples.push([JSON.stringify(c)])
          for (const p of allPaths(c))
            for (const w of WEIRD) {
              const d = CHANGES()[i]!
              setAt(d, p, w)
              postExamples.push([JSON.stringify(d)])
            }
        }
        for (const b of RAW) postExamples.push([b])
      }
      await assertProperty(
        fc.asyncProperty(putBody, hold('PUT', probe)),
        { runs, seed },
        putExamples,
      )

      const postBody = fc.oneof(
        { weight: 1, arbitrary: fc.constantFrom(...RAW) },
        {
          weight: 9,
          arbitrary: fc
            .tuple(fc.nat(CHANGES().length - 1), opsArb(3))
            .map(([i, ops]) => JSON.stringify(applyOps(CHANGES()[i], ops).doc)),
        },
      )
      await assertProperty(
        fc.asyncProperty(postBody, hold('POST', probePost)),
        { runs: Math.max(1, Math.floor(runs / 5)), seed },
        postExamples,
      )

      const edgeProblems = await postEdges()
      for (const p of URLS) {
        const g = await fetch(url(p), { redirect: 'manual' }).catch((e) => ({
          status: -1,
          text: async () => String(e),
        }))
        if (g.status >= 500 || g.status < 0)
          edgeProblems.push(
            `GET ${clip(p, 200)} answered ${g.status} :: ${(await g.text()).slice(0, 60)}`,
          )
      }
      if (edgeProblems.length) throw new Error(edgeProblems.join('\n'))
    } finally {
      await server?.close()
      rmSync(root, { recursive: true, force: true })
    }
  },
}
