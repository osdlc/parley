/**
 * Ids named like properties of every object (`__proto__`, `constructor`, `toString`,
 * `hasOwnProperty`) in the answers file and in documents. The answers file takes them as keys like
 * any other; `check` rejects them as node ids, so a document never depends on them.
 */
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { request } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterAll, beforeAll, describe, expect, test } from 'vitest'
import { spawnRunner } from '@osdlc/command-seam'

import { startServer, type Server } from '../src/commands/serve.ts'
import { addReply, digest } from '../src/lib/answers.ts'
import { inspectDoc, renderDoc } from '../src/lib/compose.ts'
import type { Answers, Choice, Question } from '../src/lib/doc.ts'
import { questionState, recordAnswers } from '../src/lib/lifecycle.ts'
import { NODE_TS } from './node-ts.ts'

const KEYS = ['__proto__', 'constructor', 'toString', 'hasOwnProperty']
const AT = '2026-10-17T10:00:00.000Z'
const pick = (s: string): Choice => ({ selected: [s], at: AT })

/** An object whose own keys are exactly `keys`, `__proto__` included (as JSON.parse makes it). */
const keyed = <T>(keys: string[], value: (k: string) => T): Record<string, T> =>
  Object.fromEntries(keys.map((k) => [k, value(k)]))

const Q: Question = {
  id: 'q1',
  prompt: 'Pick',
  kind: 'single',
  options: [
    { id: 'a', title: 'A' },
    { id: 'b', title: 'B' },
  ],
}
const DOC = {
  id: 'demo',
  title: 'Demo',
  created: '2026-10-11',
  blocks: [{ type: 'prose', id: 'p1', text: 'hi' }],
  questions: [Q],
}
const base = (over: Partial<Answers> = {}): Answers => ({
  doc: 'demo',
  updated: AT,
  verdict: 'reviewing',
  comments: [],
  choices: {},
  ...over,
})

describe('answers keyed by reserved names', () => {
  test('recordAnswers stores each key as its own entry, with or without a previous save', () => {
    const next = base({
      choices: { q1: pick('a'), ...keyed(KEYS, () => pick('b')) },
      seen: keyed(KEYS, () => 'h'),
      seenReplies: keyed(KEYS, () => AT),
    })
    for (const prev of [base(), recordAnswers(base(), next, [Q], 1)]) {
      const out = recordAnswers(prev, next, [Q], 1)
      expect(Object.keys(out.choices).sort()).toEqual(['q1', ...KEYS].sort())
      for (const k of KEYS)
        expect(Object.getOwnPropertyDescriptor(out.choices, k)?.value.selected).toEqual(['b'])
      expect(Object.keys(out.seen!).sort()).toEqual([...KEYS].sort())
      expect(Object.keys(out.seenReplies!).sort()).toEqual([...KEYS].sort())
      expect(JSON.parse(JSON.stringify(out)).choices.constructor.selected).toEqual(['b'])
    }
  })

  test('a changed answer under a reserved key keeps the one it replaced as history', () => {
    const first = recordAnswers(
      base(),
      base({ choices: keyed(KEYS, () => pick('a')) }),
      [],
      1,
      new Date(AT),
    )
    const later = new Date(Date.parse(AT) + 3_600_000)
    const next = base({
      choices: keyed(KEYS, () => ({ selected: ['b'], at: later.toISOString() })),
    })
    const out = recordAnswers(first, next, [], 1, later)
    for (const k of KEYS)
      expect(Object.getOwnPropertyDescriptor(out.choices, k)?.value.history).toHaveLength(1)
  })

  test('reading a question or a reply target named like an object property finds nothing', () => {
    const a = base({ choices: { q1: pick('a') } })
    for (const k of KEYS) {
      const q: Question = { ...Q, id: k }
      expect(questionState(q, a, 1).status).toBe('open')
      expect(addReply(a, k, { id: 'm1', from: 'agent', text: 'x', at: AT })).toBe(false)
    }
    expect(
      digest(
        'demo',
        a,
        KEYS.map((k) => ({ ...Q, id: k })),
        1,
      ),
    ).toContain('constructor · Pick\n    open')
  })

  test('the digest prints a question answered under a reserved id', () => {
    const a = base({ choices: keyed(KEYS, () => pick('a')) })
    const text = digest(
      'demo',
      a,
      KEYS.map((k) => ({ ...Q, id: k })),
      1,
    )
    for (const k of KEYS) expect(text).toContain(`${k} · Pick\n    answered: A`)
  })
})

describe('the server with reserved keys in a PUT', () => {
  let dir: string
  let server: Server
  let port = 0
  beforeAll(async () => {
    dir = mkdtempSync(join(tmpdir(), 'parley-proto-'))
    writeFileSync(join(dir, 'demo.json'), JSON.stringify(DOC))
    server = startServer({ dir, port: 0, root: dir })
    port = await server.ready
  })
  afterAll(() => {
    server.close()
    rmSync(dir, { recursive: true, force: true })
  })
  const call = (method: string, body?: string, headers: Record<string, string> = {}) =>
    new Promise<{ status: number; body: string; etag: string }>((ok, fail) => {
      const req = request({ host: '127.0.0.1', port, path: '/a/demo', method, headers }, (res) => {
        let b = ''
        res.on('data', (c) => (b += c))
        res.on('end', () =>
          ok({ status: res.statusCode!, body: b, etag: String(res.headers.etag) }),
        )
      })
      req.on('error', fail)
      req.end(body)
    })
  const body = (extra: Partial<Answers>) => JSON.stringify(base(extra))

  test('is stored and read back, on the first save and on one that merges with it', async () => {
    const answers = {
      choices: { q1: pick('a'), ...keyed(KEYS, () => pick('b')) },
      seen: keyed(KEYS, () => 'h'),
      seenReplies: keyed(KEYS, () => AT),
      comments: [{ id: 'c1', node: 'constructor', text: 'x', at: AT }],
    }
    // JSON text with the keys, since a client sends a string.
    expect(body(answers)).toContain('"__proto__":{"selected":["b"]')
    for (let i = 0; i < 2; i++) {
      const { etag } = await call('GET')
      expect((await call('PUT', body(answers), { 'if-match': etag })).status).toBe(200)
      const got = JSON.parse((await call('GET')).body) as Answers
      expect(Object.keys(got.choices).sort()).toEqual(['q1', ...KEYS].sort())
      expect(got.choices.q1?.selected).toEqual(['a'])
      for (const k of KEYS)
        expect(Object.getOwnPropertyDescriptor(got.choices, k)?.value.selected).toEqual(['b'])
      expect(Object.keys(got.seen!).sort()).toEqual([...KEYS].sort())
      expect(Object.keys(got.seenReplies!).sort()).toEqual([...KEYS].sort())
      expect(readFileSync(join(dir, 'demo.answers.json'), 'utf8')).toContain('"__proto__"')
    }
    expect((await call('GET', undefined)).status).toBe(200)
  })

  test('the page for the document still renders', async () => {
    const page = await new Promise<number>((ok, fail) => {
      const req = request({ host: '127.0.0.1', port, path: '/d/demo', method: 'GET' }, (res) => {
        res.resume()
        res.on('end', () => ok(res.statusCode!))
      })
      req.on('error', fail)
      req.end()
    })
    expect(page).toBe(200)
  })
})

describe('check on reserved node ids', () => {
  const withBlock = (id: string) => ({
    ...DOC,
    blocks: [{ type: 'prose', id, text: 'x' }],
  })
  const withQuestion = (id: string) => ({ ...DOC, questions: [{ ...Q, id }] })

  test.each(KEYS)('rejects %s as a block id and as a question id, with a clear message', (k) => {
    for (const doc of [withBlock(k), withQuestion(k)]) {
      const { errors } = inspectDoc(doc)
      expect(errors.some((e) => e.includes(`id "${k}" is reserved`))).toBe(true)
    }
  })

  test('rejects a matrix column or a section named so', () => {
    const doc = {
      ...DOC,
      blocks: [
        {
          type: 'matrix',
          id: 'm1',
          rows: [{ id: 'r1', title: 'R' }],
          columns: [{ id: 'constructor', title: 'C' }],
          cells: [],
        },
      ],
    }
    expect(inspectDoc(doc).errors.join('\n')).toContain('id "constructor" is reserved')
  })

  test('a document without such ids is clean and renders', () => {
    expect(inspectDoc(DOC).errors).toEqual([])
    expect(renderDoc(DOC as never)).toContain('Pick')
  })
})

describe('parley answers --reply with a reserved id', () => {
  const ENTRY = join(import.meta.dirname, '../scripts/bundle-entry.ts')
  const node = spawnRunner(process.execPath)
  let dir: string
  beforeAll(() => {
    dir = mkdtempSync(join(tmpdir(), 'parley-proto-cli-'))
    writeFileSync(join(dir, 'demo.json'), JSON.stringify(DOC))
  })
  afterAll(() => rmSync(dir, { recursive: true, force: true }))
  const reply = (target: string, file: string) => {
    writeFileSync(join(dir, 'demo.answers.json'), file)
    const r = node.run(
      [...NODE_TS, ENTRY, 'answers', 'demo', dir, '--reply', target, '--text', 'ok'],
      {
        cwd: dir,
      },
    )
    return { status: r.exitCode, out: r.stdout, err: r.stderr }
  }
  // Written as text so `__proto__` is an own key once parsed, as in a hand-edited file.
  const file = (comments: string, choices: string) =>
    `{"doc":"demo","updated":"t","verdict":"reviewing","comments":[${comments}],"choices":${choices}}`
  const cmt = (id: string, node: string) =>
    `{"id":"${id}","node":"${node}","text":"Why?","at":"t","sent":"t"}`
  const saved = () => JSON.parse(readFileSync(join(dir, 'demo.answers.json'), 'utf8'))

  test('replies into a comment whose id is the reserved name', () => {
    for (const k of KEYS) {
      const r = reply(k, file(cmt(k, k), '{}'))
      expect(r.status).toBe(0)
      expect(r.out).toContain(`replied to ${k}`)
      expect(saved().comments[0].replies).toHaveLength(1)
    }
  })

  test('replies into a question answered under the reserved name', () => {
    for (const k of KEYS) {
      const r = reply(k, file(cmt('c1', k), `{"${k}":{"selected":["a"],"at":"t"}}`))
      expect(r.status).toBe(0)
      const out = saved()
      expect(Object.getOwnPropertyDescriptor(out.choices, k)?.value.replies).toHaveLength(1)
      expect(out.comments[0].replies).toBeUndefined()
    }
  })

  test('fails with a plain message when nothing has that id', () => {
    for (const k of KEYS) {
      const r = reply(k, file(cmt('c1', k), '{}'))
      expect(r.status).not.toBe(0)
      const want = `no comment or question with id "${k}"\n`
      expect(r.err.slice(0, want.length)).toBe(want)
    }
  })
})
