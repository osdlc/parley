/** `parley get` and `parley new`, run in process against a temp checkout. */
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterAll, beforeAll, describe, expect, test } from 'vitest'
import type { CliContext } from '@osdlc/cli-tool'

import { main as get } from '../src/commands/get.ts'
import { main as create } from '../src/commands/new.ts'
import { agentLine, authorLine } from '../src/lib/agent-line.ts'
import { inspectDoc } from '../src/lib/compose.ts'

async function run(
  cmd: (argv: readonly string[], ctx: CliContext) => number | Promise<number>,
  args: string[],
  cwd: string,
  env: Record<string, string | undefined> = {},
) {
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
      language: 'sql',
      text: 'SELECT * FROM orders WHERE status = $1 ORDER BY id LIMIT 10',
      steps: [
        {
          id: 'scan',
          title: 'Scan orders',
          summary: 'Reads the table.',
          detail: 'All of it.',
          anchor: { type: 'TextQuoteSelector', exact: 'FROM orders' },
        },
        {
          id: 'filter',
          title: 'Filter by status',
          summary: 'Keeps pending rows.',
          anchor: { type: 'TextQuoteSelector', exact: 'WHERE status = $1' },
          detail: 'x'.repeat(312),
        },
        {
          id: 'sort',
          title: 'Sort',
          summary: 'Orders by id.',
          detail: 'Ascending.',
          anchor: { type: 'TextQuoteSelector', exact: 'ORDER BY id' },
        },
        {
          id: 'limit',
          title: 'Limit',
          summary: 'Ten rows.',
          detail: 'A page.',
          anchor: { type: 'TextQuoteSelector', exact: 'LIMIT 10' },
        },
      ],
    },
  ],
  questions: [
    {
      id: 'q-store',
      prompt: 'Where?',
      kind: 'single',
      options: [
        { id: 'db', title: 'Database' },
        { id: 'mem', title: 'Memory' },
      ],
    },
  ],
}

let dir: string
let docs: string
beforeAll(() => {
  dir = realpathSync(mkdtempSync(join(tmpdir(), 'parley-get-')))
  docs = join(dir, 'docs', 'parley')
  mkdirSync(docs, { recursive: true })
  writeFileSync(join(docs, 'review.json'), JSON.stringify(DOC))
  writeFileSync(
    join(docs, 'review.answers.json'),
    JSON.stringify({
      doc: 'review',
      updated: 't',
      verdict: 'reviewing',
      choices: {},
      comments: [
        {
          id: 't-4',
          node: 'filter',
          text: 'Why pending only?',
          at: 't',
          sent: '2026-10-21T00:00:00Z',
        },
        { id: 't-5', node: 'scan', text: 'Fine.', at: 't', sent: '2026-10-21T00:00:01Z' },
      ],
    }),
  )
})
afterAll(() => rmSync(dir, { recursive: true, force: true }))

test('the document passes check', () => {
  expect(inspectDoc(DOC, 'review').errors).toEqual([])
})

describe('get', () => {
  test('with no item prints the outline; a bare id is a document in docs/parley', async () => {
    const r = await run(get, ['review'], dir)
    expect(r.code).toBe(0)
    expect(r.out).toBe(
      'review · "Orders change" · 2 blocks · 1 question (1 open)\n' +
        '  problem  prose           Why\n' +
        '  query    annotated-text  4 steps\n' +
        'next: parley get review problem                                    the first block\n' +
        '      parley add review --in review type=prose title=... text=...  add a block\n',
    )
    const j = parse((await run(get, ['review', '--json'], dir)).out)
    expect(j).toMatchObject({
      ok: true,
      command: 'get',
      doc: { id: 'review', title: 'Orders change' },
      questions: { total: 1, open: 1 },
    })
    expect(j.blocks[1]).toMatchObject({ id: 'query', type: 'annotated-text', items: '4 steps' })
  })

  test('--depth opens the blocks in the outline', async () => {
    const r = await run(get, ['docs/parley/review.json', '--depth', '2'], dir)
    expect(r.out).toMatch(/^ {4}filter +step +Filter by status$/m)
  })

  test('one item: fields, parent, siblings and threads', async () => {
    const r = await run(get, ['review', 'filter'], dir)
    expect(r.code).toBe(0)
    expect(r.out).toContain('filter · step in query (annotated-text) · blocks[1].steps[1]\n')
    expect(r.out).toMatch(/^ {2}title +Filter by status$/m)
    expect(r.out).toMatch(/^ {2}detail +\(312 chars; --field detail prints it\)$/m)
    expect(r.out).toMatch(/^parent +query$/m)
    expect(r.out).toMatch(/^siblings +before: scan · after: sort, limit$/m)
    expect(r.out).toMatch(/^threads +1 of 1 waiting for a reply$/m)
    expect(r.out).toContain('next: parley get review filter --threads')
  })

  test('--json returns the item, parent, children, siblings and threads', async () => {
    const j = parse((await run(get, ['review', 'filter', '--json'], dir)).out)
    expect(j.item).toMatchObject({
      id: 'filter',
      kind: 'step',
      block: 'query',
      path: 'blocks[1].steps[1]',
    })
    expect(j.item.fields.title).toBe('Filter by status')
    expect(j.item.fields.id).toBeUndefined()
    expect(j.parent).toEqual({ id: 'query', kind: 'block' })
    expect(j.siblings.before.map((s: any) => s.id)).toEqual(['scan'])
    expect(j.siblings.after.map((s: any) => s.id)).toEqual(['sort', 'limit'])
    expect(j.threads).toHaveLength(1)
    expect(j.threads[0]).toMatchObject({ id: 't-4', replied: false })
  })

  test('a block lists its children; its steps are not repeated as a field', async () => {
    const r = await run(get, ['review', 'query'], dir)
    expect(r.out).toMatch(/^children\n {2}scan +step +Scan orders$/m)
    expect(r.out).not.toMatch(/^ {2}steps /m)
    expect(r.out).not.toMatch(/^ {2}type /m)
    const shallow = await run(get, ['review', 'query', '--depth', '0'], dir)
    expect(shallow.out).toMatch(/^children +scan, filter, sort, limit$/m)
  })

  test('--around lists the siblings with their summaries', async () => {
    const r = await run(get, ['review', 'filter', '--around', '1'], dir)
    expect(r.out).toMatch(/^before\n {2}scan +Scan orders · Reads the table\.$/m)
    expect(r.out).toMatch(/^after\n {2}sort +Sort · Orders by id\.$/m)
    expect(r.out).not.toContain('limit')
  })

  test('--threads prints the threads as the digest does', async () => {
    const r = await run(get, ['review', 'filter', '--threads'], dir)
    expect(r.out).toContain('[comment] t-4 on filter')
    expect(r.out).toContain('Why pending only?')
    expect(r.out).not.toContain('t-5')
  })

  test('--field prints one field as plain text, the hint on stderr', async () => {
    const r = await run(get, ['review', 'filter', '--field', 'anchor.exact'], dir)
    expect(r.out).toBe('WHERE status = $1\n')
    expect(r.err).toContain('next: parley get review filter')
    const d = await run(get, ['review', 'filter.detail'], dir)
    expect(d.out).toBe(`${'x'.repeat(312)}\n`)
    const o = await run(get, ['review', 'q-store.options[db].title', '--json'], dir)
    expect(parse(o.out)).toMatchObject({
      item: 'q-store',
      field: 'options[db].title',
      path: 'questions[0].options[0].title',
      value: 'Database',
    })
  })

  test('<doc>#<item> names both', async () => {
    const r = await run(get, ['review#sort'], dir)
    expect(r.out).toContain('sort · step in query')
  })

  test('an unknown item fails and names the closest', async () => {
    const r = await run(get, ['review', 'filtr'], dir)
    expect(r.code).toBe(1)
    expect(r.err).toContain('no item "filtr" in review')
    expect(r.err).toContain('next: parley get review filter  did you mean')
    const j = parse((await run(get, ['review', 'filtr', '--json'], dir)).out)
    expect(j).toMatchObject({ ok: false, error: { code: 'unknown-item', candidates: ['filter'] } })
  })

  test('an unknown field fails', async () => {
    const r = await run(get, ['review', 'filter', '--field', 'nope'], dir)
    expect(r.code).toBe(1)
    expect(r.err).toContain('filter: no field "nope"')
  })

  test('a document with no id fails with a message, not a crash', async () => {
    writeFileSync(join(dir, 'noid.json'), JSON.stringify({ blocks: [] }))
    for (const args of [['noid.json'], ['noid.json', '--field', 'title'], ['noid.json', 'x']]) {
      const r = await run(get, args, dir)
      expect(r.code, args.join(' ')).toBe(1)
      expect(r.err).toContain('noid.json: has no string `id`')
      expect(r.err).toContain('next: parley check')
    }
    const j = parse((await run(get, ['noid.json', '--json'], dir)).out)
    expect(j).toMatchObject({ ok: false, error: { code: 'not-a-document' } })
  })

  test('an address that ends in . after an item fails', async () => {
    const r = await run(get, ['review', 'filter.'], dir)
    expect(r.code).toBe(1)
    expect(r.err).toContain('"filter." ends in .')
    expect((await run(get, ['review', 'filter.anchor.'], dir)).err).toContain('ends in .')
  })

  test('a missing document points to new; a bad number is a usage error', async () => {
    const r = await run(get, ['nothing'], dir)
    expect(r.code).toBe(1)
    expect(r.err).toContain('next: parley new nothing')
    expect((await run(get, ['review', '--depth', 'x'], dir)).code).toBe(2)
  })
})

describe('new', () => {
  test('writes the smallest document that passes check', async () => {
    const r = await run(create, ['pick-a-cache', '--title', 'Pick a cache'], dir)
    expect(r.code).toBe(0)
    expect(r.out).toContain('created docs/parley/pick-a-cache.json · check ok\n')
    expect(r.out).toContain('next: parley blocks')
    expect(r.out).toContain('parley serve ')
    const doc = JSON.parse(readFileSync(join(docs, 'pick-a-cache.json'), 'utf8'))
    expect(doc).toMatchObject({ id: 'pick-a-cache', title: 'Pick a cache' })
    expect(doc.created).toMatch(/^\d{4}-\d{2}-\d{2}$/)
    expect(inspectDoc(doc, 'pick-a-cache')).toEqual({ errors: [], warnings: [] })
  })

  test('writes into a folder, makes it, and titles from the id', async () => {
    const j = parse((await run(create, ['orders-change', 'notes', '--json'], dir)).out)
    expect(j).toMatchObject({
      ok: true,
      command: 'new',
      id: 'orders-change',
      file: 'notes/orders-change.json',
    })
    expect(j.doc.title).toBe('Orders change')
    expect(existsSync(join(dir, 'notes', 'orders-change.json'))).toBe(true)
  })

  test('never overwrites a document', async () => {
    const before = readFileSync(join(docs, 'review.json'), 'utf8')
    const r = await run(create, ['review'], dir)
    expect(r.code).toBe(1)
    expect(r.err).toContain('docs/parley/review.json already exists')
    expect(readFileSync(join(docs, 'review.json'), 'utf8')).toBe(before)
  })

  test('an id that is not a document id is a usage error', async () => {
    const r = await run(create, ['Bad_Id', '--json'], dir)
    expect(r.code).toBe(2)
    expect(parse(r.out)).toMatchObject({ ok: false, error: { code: 'usage' } })
  })
})

describe('the author of a document', () => {
  const written = async (args: string[], env: Record<string, string>) => {
    const cwd = mkdtempSync(join(tmpdir(), 'parley-author-'))
    try {
      expect((await run(create, ['fresh', ...args], cwd, env)).code).toBe(0)
      const doc = parse(readFileSync(join(cwd, 'docs/parley/fresh.json'), 'utf8'))
      expect(inspectDoc(doc, 'fresh').errors).toEqual([])
      return doc.author
    } finally {
      rmSync(cwd, { recursive: true, force: true })
    }
  }

  test('`new` writes the model from --model or PARLEY_MODEL, and the harness from the environment', async () => {
    expect(await written(['--model', 'sample-1'], { CODEX_THREAD_ID: '1' })).toEqual({
      model: 'sample-1',
      harness: 'codex',
    })
    expect(await written([], { PARLEY_MODEL: 'sample-2' })).toEqual({ model: 'sample-2' })
    expect(
      await written(['--harness', 'house-runner'], { PARLEY_MODEL: 'x', CODEX_THREAD_ID: '1' }),
    ).toEqual({ model: 'x', harness: 'house-runner' })
    expect(await written([], {})).toBeUndefined()
    // Stored by id, however it is spelled; the library's own id for one is `claude`.
    for (const said of ['claude', 'Claude Code', 'claude-code'])
      expect(await written(['--harness', said], {})).toEqual({ harness: 'claude-code' })
  })

  test('a model is shown as given, a known harness by its name', () => {
    expect(agentLine({ model: 'sample-1', harness: 'codex' })).toBe('sample-1 · Codex')
    expect(agentLine({ harness: 'constructor' })).toBe('constructor')
    expect(agentLine({ harness: 'claude' })).toBe(agentLine({ harness: 'claude-code' }))
    expect(agentLine({ model: 'sample-1' })).toBe('sample-1')
    expect(agentLine(undefined)).toBe('')
    // Documents from before `model` give only `agent`; it may repeat the model.
    expect(authorLine({ agent: 'release-agent' })).toBe('release-agent')
    expect(authorLine({ agent: 'sample-1', model: 'sample-1', harness: 'codex' })).toBe(
      'sample-1 · Codex',
    )
    expect(authorLine({ agent: 'planner', model: 'sample-1' })).toBe('planner · sample-1')
  })
})
