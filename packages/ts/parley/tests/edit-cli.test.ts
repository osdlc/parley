/**
 * `parley set`, `add`, `remove`, `move` and `apply`, run in process against a temp checkout, in
 * text and with --json. `apply -` reads stdin, so that case runs the CLI as a child.
 */
import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { hostname, tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'

import { afterAll, beforeEach, describe, expect, test } from 'vitest'
import type { CliContext } from '@osdlc/cli-tool'
import { runChecked, spawnRunner, spawnRunnerAsync } from '@osdlc/command-seam'

import { add, apply, move, remove, set } from '../src/commands/edit.ts'
import { main as get } from '../src/commands/get.ts'
import { main as parley } from '../src/cli.ts'
import { parsePair } from '../src/commands/edit.ts'
import { NODE_TS } from './node-ts.ts'

type Cmd = (argv: readonly string[], ctx: CliContext) => number | Promise<number>

async function run(cmd: Cmd, args: string[], env: Record<string, string | undefined> = {}) {
  let out = ''
  let err = ''
  const ctx = {
    cwd: dir,
    env,
    io: { stdout: (s: string) => (out += s), stderr: (s: string) => (err += s) },
  } as unknown as CliContext
  const code = await cmd(args, ctx)
  return { code, out, err }
}
const parse = (s: string) => JSON.parse(s) as Record<string, any>

const DOC = {
  id: 'review',
  title: 'Orders change',
  created: '2026-10-21',
  blocks: [
    { id: 'problem', type: 'prose', title: 'Why', text: 'Reads are slow.' },
    {
      id: 'query',
      type: 'annotated-text',
      title: 'The query',
      text: 'SELECT * FROM orders ORDER BY id',
      steps: [
        {
          id: 'scan',
          title: 'Scan',
          summary: 'Reads the table.',
          detail: 'All of it.',
          anchor: { type: 'TextQuoteSelector', exact: 'FROM orders' },
        },
        {
          id: 'sort',
          title: 'Sort',
          summary: 'By id.',
          detail: 'Ascending.',
          anchor: { type: 'TextQuoteSelector', exact: 'ORDER BY id' },
        },
      ],
    },
  ],
  questions: [{ id: 'q-store', prompt: 'Where?', kind: 'text' }],
}

const ANSWERS = {
  doc: 'review',
  updated: 't',
  verdict: 'reviewing',
  choices: { 'q-store': { selected: [], note: 'Postgres' } },
  comments: [{ id: 't-1', node: 'scan', text: 'Why all?', at: 't', sent: '2026-10-21T00:00:00Z' }],
}

let dir: string
let docs: string
const file = () => join(docs, 'review.json')
const read = () => JSON.parse(readFileSync(file(), 'utf8')) as typeof DOC
beforeEach(() => {
  dir = realpathSync(mkdtempSync(join(tmpdir(), 'parley-edit-')))
  docs = join(dir, 'docs', 'parley')
  mkdirSync(docs, { recursive: true })
  writeFileSync(file(), JSON.stringify(DOC))
  writeFileSync(join(docs, 'review.answers.json'), JSON.stringify(ANSWERS))
})
const made: string[] = []
beforeEach(() => void made.push(dir))
afterAll(() => {
  for (const d of made) rmSync(d, { recursive: true, force: true })
})

test('parsePair: = is text, := is JSON', () => {
  expect(parsePair('title=a=b')).toEqual({ path: 'title', value: 'a=b' })
  expect(parsePair('n:=3')).toEqual({ path: 'n', value: 3 })
  expect(parsePair('tags:=["a"]')).toEqual({ path: 'tags', value: ['a'] })
  expect(parsePair('x:=nope')).toMatch(/not JSON/)
  expect(parsePair('=x')).toMatch(/not <path>=<text>/)
})

describe('set', () => {
  test('text: sets fields, checks, writes and hints', async () => {
    const r = await run(set, ['review', 'scan', 'summary=Reads every row.', 'detail:="Whole."'])
    expect(r.code).toBe(0)
    expect(r.out).toBe(
      'set scan summary\nset scan detail\ncheck ok · docs/parley/review.json written\n' +
        'next: parley get review scan  read it back\n' +
        '      parley serve            show it to the reviewer\n',
    )
    expect(read().blocks[1]!.steps![0]).toMatchObject({
      summary: 'Reads every row.',
      detail: 'Whole.',
    })
    expect(readFileSync(file(), 'utf8')).toMatch(/^\{\n {2}"id": "review",/)
    expect(readdirSync(docs).filter((f) => f.endsWith('.tmp'))).toEqual([])
  })

  test('a question takes priority like any field, and a bad value is refused', async () => {
    const ok = await run(set, ['review', 'q-store', 'priority=blocking'])
    expect(ok.code).toBe(0)
    expect((read() as { questions: { priority?: string }[] }).questions[0]!.priority).toBe(
      'blocking',
    )
    const bad = await run(set, ['review', 'q-store', 'priority=urgent'])
    expect(bad.code).not.toBe(0)
    expect(bad.out + bad.err).toContain('`priority` must be blocking, high, normal or low')
    expect((read() as { questions: { priority?: string }[] }).questions[0]!.priority).toBe(
      'blocking',
    )
  })

  test('--json: the envelope with each op result', async () => {
    const r = await run(set, ['review', 'review', 'title=New', '--json'])
    expect(r.code).toBe(0)
    expect(parse(r.out)).toMatchObject({
      v: 1,
      ok: true,
      command: 'set',
      file: 'docs/parley/review.json',
      results: [{ kind: 'doc.set', item: 'review', at: 'title' }],
      next: [{ run: 'parley get review', why: 'the outline' }, { run: 'parley serve' }],
    })
  })

  test('refusals write nothing: an id, an unknown item, a failed check, bad JSON', async () => {
    const before = readFileSync(file(), 'utf8')
    let r = await run(set, ['review', 'scan', 'id=x'])
    expect(r.code).toBe(1)
    expect(r.err).toContain('ids are permanent')
    r = await run(set, ['review', 'scam', 'title=x', '--json'])
    expect(parse(r.out)).toMatchObject({
      ok: false,
      error: { code: 'unknown-item', candidates: ['scan'] },
      next: [{ run: 'parley get review scan', why: 'did you mean' }],
    })
    r = await run(set, ['review', 'sort', 'anchor.exact=GROUP BY', '--json'])
    expect(r.code).toBe(1)
    expect(parse(r.out).error.code).toBe('check-failed')
    expect(parse(r.out).error.errors.length).toBeGreaterThan(0)
    r = await run(set, ['review', 'scan', 'tags:=[1'])
    expect(r.code).toBe(2)
    expect(readFileSync(file(), 'utf8')).toBe(before)
  })

  test('a missing document names parley new', async () => {
    const r = await run(set, ['nope', 'x', 'a=b', '--json'])
    expect(parse(r.out)).toMatchObject({
      ok: false,
      error: { code: 'not-found' },
      next: [{ run: 'parley new nope' }],
    })
  })
})

describe('add', () => {
  test('a block from pairs, its id made from the title', async () => {
    const r = await run(add, [
      'review',
      '--in',
      'review',
      '--after',
      'problem',
      'type=prose',
      'title=The fix',
      'text=Add an index.',
    ])
    expect(r.code).toBe(0)
    expect(r.out.split('\n')[0]).toBe('added the-fix (prose) after problem')
    expect(read().blocks.map((b) => b.id)).toEqual(['problem', 'the-fix', 'query'])
  })

  test('a step --from a file, with --json; nested pairs; a question', async () => {
    writeFileSync(
      join(dir, 'step.json'),
      JSON.stringify({
        id: 'pick',
        title: 'Pick',
        summary: 'All columns.',
        detail: 'Star.',
        anchor: { type: 'TextQuoteSelector', exact: 'SELECT *' },
      }),
    )
    let r = await run(add, [
      'review',
      '--in',
      'query',
      '--before',
      'scan',
      '--from',
      'step.json',
      '--json',
    ])
    expect(parse(r.out)).toMatchObject({
      ok: true,
      command: 'add',
      results: [{ kind: 'doc.add', item: 'pick', at: 'blocks[1].steps[0]' }],
    })
    r = await run(add, [
      'review',
      '--in',
      'query',
      'title=Order',
      'summary=By id.',
      'detail=Again.',
      'anchor.type=TextQuoteSelector',
      'anchor.exact=BY id',
    ])
    expect(r.code).toBe(0)
    expect(read().blocks[1]!.steps!.map((s) => s.id)).toEqual(['pick', 'scan', 'sort', 'order'])
    r = await run(add, ['review', '--in', 'review', 'prompt=Ship it?', 'kind=text'])
    expect(r.out.split('\n')[0]).toBe('added ship-it (question) in review')
  })

  test('usage and refusals', async () => {
    expect((await run(add, ['review', 'title=x'])).code).toBe(2)
    expect((await run(add, ['review', '--in', 'review'])).code).toBe(2)
    expect(
      (await run(add, ['review', '--in', 'review', '--after', 'a', '--before', 'b', 'x=1'])).code,
    ).toBe(2)
    let r = await run(add, ['review', '--in', 'review', 'type=prose', 'text=x'])
    expect(r.err).toContain('needs an id')
    r = await run(add, ['review', '--in', 'review', 'type=tabel', 'title=T', '--json'])
    expect(parse(r.out)).toMatchObject({
      ok: false,
      error: { code: 'check-failed' },
      next: [{ run: 'parley get review' }, { run: 'parley block tabel', why: 'its fields' }],
    })
    r = await run(add, ['review', '--in', 'problem', 'title=x'])
    expect(r.err).toContain('has no list of items')
  })
})

describe('remove', () => {
  test('removes an item with nothing on it', async () => {
    const r = await run(remove, ['review', 'sort'])
    expect(r.code).toBe(0)
    expect(r.out.split('\n')[0]).toBe('removed sort')
    expect(read().blocks[1]!.steps!.map((s) => s.id)).toEqual(['scan'])
  })

  test('refuses an item with comments or answers, or one inside it, unless --force', async () => {
    let r = await run(remove, ['review', 'query', '--json'])
    expect(parse(r.out)).toMatchObject({
      ok: false,
      error: { code: 'has-threads', candidates: ['scan'] },
      next: [{ run: 'parley get review scan --threads' }],
    })
    r = await run(remove, ['review', 'q-store'])
    expect(r.code).toBe(1)
    expect(r.err).toContain('q-store has comments or answers')
    r = await run(remove, ['review', 'query', '--force', '--json'])
    expect(parse(r.out)).toMatchObject({
      ok: true,
      results: [{ kind: 'doc.del', item: 'query', removed: ['query', 'scan', 'sort'] }],
    })
  })
})

describe('move', () => {
  test('text and --json', async () => {
    let r = await run(move, ['review', 'sort', '--before', 'scan'])
    expect(r.out.split('\n')[0]).toBe('moved sort (step) before scan')
    r = await run(move, ['review', 'problem', '--after', 'query', '--json'])
    expect(parse(r.out).results).toEqual([{ kind: 'doc.move', item: 'problem', at: 'blocks[1]' }])
    expect(read().blocks.map((b) => b.id)).toEqual(['query', 'problem'])
  })

  test('takes exactly one place', async () => {
    expect((await run(move, ['review', 'sort'])).code).toBe(2)
    expect((await run(move, ['review', 'sort', '--after', 'scan', '--in', 'query'])).code).toBe(2)
  })
})

describe('apply', () => {
  const OPS = [
    { kind: 'doc.set', item: 'query', path: 'text', value: 'SELECT * FROM orders GROUP BY id' },
    { kind: 'doc.set', item: 'sort', path: 'anchor.exact', value: 'GROUP BY id' },
  ]

  test('edits that pass check only together, from a file', async () => {
    writeFileSync(join(dir, 'ops.json'), JSON.stringify(OPS))
    const r = await run(apply, ['review', 'ops.json'])
    expect(r.code).toBe(0)
    expect(r.out.split('\n').slice(0, 3)).toEqual([
      'set query text',
      'set sort anchor.exact',
      'check ok · docs/parley/review.json written',
    ])
  })

  test('a failing op names its index and writes nothing; not a list is usage', async () => {
    writeFileSync(join(dir, 'ops.json'), JSON.stringify([OPS[0], { kind: 'doc.del', item: 'x' }]))
    const before = readFileSync(file(), 'utf8')
    const r = await run(apply, ['review', 'ops.json', '--json'])
    expect(parse(r.out).error).toMatchObject({ op: 1, code: 'unknown-item' })
    expect(readFileSync(file(), 'utf8')).toBe(before)
    writeFileSync(join(dir, 'ops.json'), '{}')
    expect((await run(apply, ['review', 'ops.json'])).code).toBe(2)
    expect((await run(apply, ['review', 'missing.json', '--json'])).code).toBe(1)
  })

  test('- reads the ops from stdin', () => {
    const entry = join(import.meta.dirname, '../scripts/bundle-entry.ts')
    const out = runChecked(
      spawnRunner('node'),
      [...NODE_TS, entry, 'apply', 'review', '-', '--json'],
      {
        cwd: dir,
        input: JSON.stringify(OPS),
      },
    )
    expect(JSON.parse(out.stdout)).toMatchObject({ ok: true, command: 'apply' })
  }, 30_000)
})

describe('wiring', () => {
  test('bare parley lists the edit verbs in the write group', async () => {
    const r = await run(parley, [])
    expect(r.out).toContain(
      'write   new · get · set · add · remove · move · apply · check · render',
    )
  })

  test('get hints at set for an item and add for the outline', async () => {
    let r = await run(get, ['review', 'scan', '--json'])
    expect(parse(r.out).next).toContainEqual({
      run: "parley set review scan summary='...'",
      why: 'change a field',
    })
    r = await run(get, ['review', '--json'])
    expect(parse(r.out).next[1]).toEqual({
      run: 'parley add review --in review type=prose title=... text=...',
      why: 'add a block',
    })
  })
})

describe('review fixes', () => {
  test('an answers file that does not read refuses remove and add, unless --force', async () => {
    writeFileSync(join(docs, 'review.answers.json'), '{bad')
    let r = await run(remove, ['review', 'problem', '--json'])
    expect(parse(r.out).error.code).toBe('answers-unreadable')
    r = await run(add, ['review', '--in', 'review', 'type=prose', 'title=New', 'text=x'])
    expect(r.code).toBe(1)
    expect(r.err).toContain('does not read')
    // A set adds and removes no id, so it needs no answers.
    expect((await run(set, ['review', 'problem', 'text=Still slow.'])).code).toBe(0)
    expect((await run(remove, ['review', 'problem', '--force'])).code).toBe(0)
  })

  test('add refuses an id the answers file still holds, unless --force; a made id skips it', async () => {
    expect((await run(remove, ['review', 'query', '--force'])).code).toBe(0)
    const step = JSON.stringify({ id: 'scan', type: 'prose', text: 'A new scan.' })
    writeFileSync(join(dir, 'scan.json'), step)
    let r = await run(add, ['review', '--in', 'review', '--from', 'scan.json', '--json'])
    expect(parse(r.out).error).toMatchObject({ code: 'id-held', candidates: ['scan'] })
    r = await run(add, ['review', '--in', 'review', 'type=prose', 'title=Scan', 'text=x'])
    expect(r.out.split('\n')[0]).toBe('added scan-2 (prose) in review')
    r = await run(add, ['review', '--in', 'review', '--from', 'scan.json', '--force'])
    expect(r.code).toBe(0)
  })

  test('set refuses a field check does not know, unless --force', async () => {
    let r = await run(set, ['review', 'problem', 'summary=hello', '--json'])
    expect(parse(r.out).error.code).toBe('unknown-field')
    expect(parse(r.out).error.message).toContain('--force writes it anyway')
    expect(read().blocks[0]).not.toHaveProperty('summary')
    r = await run(set, ['review', 'problem', 'summary=hello', '--force'])
    expect(r.code).toBe(0)
    expect(r.out).toContain('warning:')
    // The warning is the document's now; the next edit does not repeat it.
    r = await run(set, ['review', 'problem', 'text=Reads take 900 ms.'])
    expect(r.out).not.toContain('warning:')
  })

  test('__proto__ and constructor are not fields', async () => {
    const r = await run(add, [
      'review',
      '--in',
      'review',
      'type=prose',
      'title=P',
      '__proto__.polluted=1',
    ])
    expect(r.code).toBe(2)
    expect(({} as Record<string, unknown>).polluted).toBeUndefined()
    expect((await run(set, ['review', 'problem', 'constructor=x'])).code).toBe(1)
  })

  test('text names the op that failed in a batch; a refused question hints the question block', async () => {
    writeFileSync(
      join(dir, 'ops.json'),
      JSON.stringify([
        { kind: 'doc.set', item: 'problem', path: 'text', value: 'x' },
        { kind: 'doc.del', item: 'nope' },
      ]),
    )
    let r = await run(apply, ['review', 'ops.json'])
    expect(r.err).toContain('ops[1] (doc.del nope): no item "nope"')
    r = await run(add, ['review', '--in', 'review', 'prompt=Ship?', '--json'])
    expect(parse(r.out).next).toContainEqual({ run: 'parley block question', why: 'its fields' })
  })

  test('a held lock makes a command wait, and report when the wait runs out', async () => {
    const lock = `${file()}.lock`
    writeFileSync(lock, JSON.stringify({ pid: process.pid, host: hostname(), token: 't' }) + '\n')
    const r = await run(set, ['review', 'problem', 'text=x', '--json'], { PARLEY_LOCK_MS: '200' })
    expect(parse(r.out).error.code).toBe('locked')
    rmSync(lock)
  })

  test('two edit commands at once both land: each reads under the lock', async () => {
    const lock = `${file()}.lock`
    writeFileSync(lock, JSON.stringify({ pid: process.pid, host: hostname(), token: 't' }) + '\n')
    const node = spawnRunnerAsync(process.execPath)
    const entry = join(import.meta.dirname, '../scripts/bundle-entry.ts')
    const edit = (...args: string[]) => node.run([...NODE_TS, entry, ...args], { cwd: dir })
    const a = edit('set', 'review', 'problem', 'text=From A.')
    const b = edit('set', 'review', 'scan', 'summary=From B.')
    // Both start and wait on the lock; an edit lands meanwhile, as another writer's would.
    await sleep(2500)
    const doc = read()
    expect(doc.blocks[0]!.text).toBe('Reads are slow.') // neither wrote while the lock was held
    doc.title = 'From C'
    writeFileSync(file(), JSON.stringify(doc))
    rmSync(lock)
    const [ra, rb] = await Promise.all([a, b])
    expect([ra.exitCode, rb.exitCode]).toEqual([0, 0])
    const out = read()
    expect(out.title).toBe('From C')
    expect(out.blocks[0]!.text).toBe('From A.')
    expect(out.blocks[1]!.steps![0]!.summary).toBe('From B.')
  }, 30_000)
})
