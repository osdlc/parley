/**
 * The block catalogue and the discovery commands `parley blocks` and `parley block`. A block type
 * cannot skip the catalogue: each needs a category, known tags, a summary and an example that
 * passes `check`. The commands are run in process, in text and with `--json`.
 */
import { describe, expect, test } from 'vitest'
import { captureContext } from '@osdlc/cli-tool'

import { BLOCK_TYPES, BLOCKS } from '../src/blocks/index.ts'
import { main as block } from '../src/commands/block.ts'
import { main as blocks } from '../src/commands/blocks.ts'
import { CATALOGUE, CATEGORIES, TAGS, typesIn } from '../src/lib/catalogue.ts'
import { checkDoc } from '../src/lib/compose.ts'
import { envelope, hintLines } from '../src/lib/envelope.ts'
import { exampleDoc } from '../src/lib/reference-md.ts'

const EXAMPLES: Record<string, any> = Object.fromEntries(
  Object.values(BLOCKS).map((d) => [d.type, d.example]),
)

async function run(
  cmd: typeof block,
  args: string[],
  env: Record<string, string | undefined> = {},
) {
  const ctx = captureContext({ env })
  const code = await cmd(args, ctx)
  return { code, out: ctx.io.out, err: ctx.io.err }
}
const parse = (s: string) => JSON.parse(s) as Record<string, any>

describe('every registered block is in the catalogue', () => {
  test('the catalogue has exactly the registered types', () => {
    expect(Object.keys(CATALOGUE).sort()).toEqual([...BLOCK_TYPES].sort())
  })
  for (const type of BLOCK_TYPES) {
    test(type, () => {
      const e = CATALOGUE[type]!
      expect(Object.keys(CATEGORIES)).toContain(e.category)
      expect(e.tags.length).toBeGreaterThan(0)
      for (const t of e.tags) expect(TAGS as readonly string[]).toContain(t)
      expect(e.summary.length).toBeGreaterThan(5)
      expect(e.summary).not.toContain('\n')
      const doc = exampleDoc(EXAMPLES[type]!)
      expect(checkDoc(doc)).toEqual([])
    })
  }
  test('no category is empty or shares a name with a type', () => {
    for (const c of Object.keys(CATEGORIES)) {
      expect(typesIn(c as keyof typeof CATEGORIES).length).toBeGreaterThan(0)
      expect(BLOCK_TYPES).not.toContain(c)
    }
  })
})

describe('envelope', () => {
  const ctx = captureContext({ env: {} })
  test('reserved keys come first and a clash throws', () => {
    const e = envelope(ctx, { command: 'x', a: 1 })
    expect(Object.keys(e)).toEqual(['v', 'ok', 'command', 'warnings', 'next', 'a'])
    for (const k of ['v', 'ok', 'error'])
      expect(() => envelope(ctx, { command: 'x', [k]: 1 })).toThrow()
  })
  test('an error sets ok false', () => {
    const e = envelope(ctx, { command: 'x' }, { code: 'c', message: 'm' })
    expect(e.ok).toBe(false)
    expect(e.error).toEqual({ code: 'c', message: 'm' })
  })
  test('hints align and stop at three', () => {
    const h = (run: string) => ({ run, why: 'w' })
    expect(hintLines([h('a'), h('bbb')])).toBe('next: a    w\n      bbb  w\n')
    expect(
      envelope(ctx, { command: 'x', next: [h('1'), h('2'), h('3'), h('4')] }).next,
    ).toHaveLength(3)
  })
  test('PARLEY_HINTS=0 empties the hints', () => {
    const off = captureContext({ env: { PARLEY_HINTS: '0' } })
    expect(envelope(off, { command: 'x', next: [{ run: 'a', why: 'b' }] }).next).toEqual([])
  })
})

describe('parley blocks', () => {
  test('lists every category with its types and ends with next:', async () => {
    const r = await run(blocks, [])
    expect(r.code).toBe(0)
    const lines = r.out.trimEnd().split('\n')
    expect(lines.filter((l) => !l.startsWith('next:') && !l.startsWith('      ')).length).toBe(8)
    expect(lines[0]).toMatch(/^writing\s+prose, heading, code, annotated-text$/)
    expect(r.out).toContain('next: parley blocks writing')
    expect(r.err).toBe('')
  })
  test('PARLEY_HINTS=0 drops next:', async () => {
    const r = await run(blocks, [], { PARLEY_HINTS: '0' })
    expect(r.out).not.toContain('next:')
  })
  test('--json', async () => {
    const j = parse((await run(blocks, ['--json'])).out)
    expect(j).toMatchObject({ v: 1, ok: true, command: 'blocks', warnings: [] })
    expect(j.categories).toHaveLength(8)
    expect(j.categories[0]).toMatchObject({
      name: 'writing',
      types: ['prose', 'heading', 'code', 'annotated-text'],
    })
    expect(j.next[0].run).toBe('parley blocks writing')
  })
  test('a category lists its types one line each', async () => {
    const r = await run(blocks, ['logic'])
    expect(r.out).toMatch(/\nworkflow\s+A process as a flowchart with lanes\.\n/)
    expect(r.out).toContain('next: parley block workflow')
  })
  test('a category --json', async () => {
    const j = parse((await run(blocks, ['changes', '--json'])).out)
    expect(j.category).toBe('changes')
    expect(j.types.map((t: any) => t.type)).toEqual(['diff', 'finding', 'operations'])
  })
  test('an unknown category fails with a suggestion', async () => {
    const r = await run(blocks, ['dat'])
    expect(r.code).toBe(1)
    expect(r.out).toBe('')
    expect(r.err).toContain('no category "dat"')
    expect(r.err).toContain('next: parley blocks data')
    const j = parse((await run(blocks, ['dat', '--json'])).out)
    expect(j).toMatchObject({
      ok: false,
      error: { code: 'unknown-category', candidates: ['data'] },
    })
  })
  test('search by words ranks the name first', async () => {
    const r = await run(blocks, ['search', 'diff'])
    expect(r.out.split('\n')[0]).toMatch(/^diff\s/)
    expect(r.out).toContain('next: parley block diff')
  })
  test('search by tag: and --tag agree', async () => {
    const a = parse((await run(blocks, ['search', 'tag:sql', '--json'])).out)
    const b = parse((await run(blocks, ['search', '--tag', 'sql', '--json'])).out)
    expect(a.results).toEqual(b.results)
    expect(a.results.map((t: any) => t.type).sort()).toEqual([
      'annotated-text',
      'operations',
      'schema',
      'tree',
    ])
  })
  test('search combines words and a tag', async () => {
    const j = parse((await run(blocks, ['search', 'risk', 'tag:sql', '--json'])).out)
    expect(j.results.map((t: any) => t.type)).toEqual(['operations'])
  })
  test('search with no match still succeeds and points at the categories', async () => {
    const r = await run(blocks, ['search', 'zzzz'])
    expect(r.code).toBe(0)
    expect(r.out).toContain('no block type matches')
    expect(r.out).toContain('next: parley blocks')
  })
  test('an unknown tag fails', async () => {
    const r = await run(blocks, ['search', 'tag:nope', '--json'])
    expect(r.code).toBe(1)
    expect(parse(r.out).error.code).toBe('unknown-tag')
  })
  test('usage errors exit 2', async () => {
    expect((await run(blocks, ['search'])).code).toBe(2)
    expect((await run(blocks, ['--tag', 'sql'])).code).toBe(2)
    expect((await run(blocks, ['data', 'extra'])).code).toBe(2)
  })
})

describe('parley block', () => {
  test('shows purpose, fields and a minimal example', async () => {
    const r = await run(block, ['matrix'])
    expect(r.code).toBe(0)
    expect(r.out).toMatch(/^matrix · data · tags: status, comparison, compat\n/)
    expect(r.out).toContain('Rows by columns, each cell a state.')
    expect(r.out).toMatch(/\n {2}rows\s+list of objects\s+yes\s/)
    expect(r.out).toContain('{"id":"support","type":"matrix"')
    expect(r.out.split('\n').length).toBeLessThan(20)
    expect(r.out).toMatch(/next: parley block matrix --field \w+/)
    expect(r.err).toBe('')
  })
  test('a block that names a question shows it', async () => {
    expect((await run(block, ['tradeoffs'])).out).toContain('its question is defined')
  })
  test('--json', async () => {
    const j = parse((await run(block, ['matrix', '--json'])).out)
    expect(j).toMatchObject({ v: 1, ok: true, command: 'block', type: 'matrix', category: 'data' })
    expect(j.fields.find((f: any) => f.path === 'rows')).toMatchObject({ required: true })
    expect(j.example.type).toBe('matrix')
    expect(checkDoc(exampleDoc(j.example))).toEqual([])
  })
  test('--field explains one field and its inner fields', async () => {
    const r = await run(block, ['matrix', '--field', 'cells'])
    expect(r.out).toMatch(/^matrix\.cells · list of objects · optional\n/)
    expect(r.out).toContain('inside it: ')
    expect(r.out).not.toContain('cells[].')
    const dotted = await run(block, ['matrix', '--field', 'cells.state'])
    expect(dotted.out).toContain('allowed: valid, warn, error, skip')
    const j = parse((await run(block, ['matrix', '--field', 'cells[].state', '--json'])).out)
    expect(j.field.allowed).toEqual(['valid', 'warn', 'error', 'skip'])
  })
  test('--field shows one level and hints at the next', async () => {
    const r = await run(block, ['plan', '--field', 'phases'])
    expect(r.out).toContain('inside it: ')
    expect(r.out).not.toContain('tasks')
    expect(r.out.split('\n').length).toBeLessThan(8)
    expect(r.out).toContain('next: parley block plan --field phases.workstreams')
    const deeper = await run(block, ['plan', '--field', 'phases.workstreams'])
    expect(deeper.out).toContain('tasks')
    expect(deeper.out).toContain('--field phases.workstreams.tasks')
  })
  test('--example prints the full example, hint on stderr', async () => {
    const r = await run(block, ['matrix', '--example'])
    expect(parse(r.out).type).toBe('matrix')
    expect(r.out).toContain('\n  ')
    expect(r.err).toContain('next: parley block matrix')
  })
  test('text and JSON carry the same content', async () => {
    const t = (await run(block, ['prose'])).out
    const j = parse((await run(block, ['prose', '--json'])).out)
    expect(j.about).toBeUndefined()
    expect(t).toContain(j.summary)
    for (const f of j.fields) expect(t).toContain(f.path)
  })
  test('usage errors honor --json', async () => {
    const r = await run(blocks, ['search', '--json'])
    expect(r.code).toBe(2)
    expect(parse(r.out)).toMatchObject({ ok: false, error: { code: 'usage' } })
    const b = await run(block, ['--json'])
    expect(b.code).toBe(2)
    expect(parse(b.out).ok).toBe(false)
    expect((await run(blocks, ['search'])).err).toContain('search needs words')
  })
  test('unknown-type lists types in catalogue order', async () => {
    expect((await run(block, ['zzz'])).err).toContain(
      'types: prose, heading, code, annotated-text, figure',
    )
  })
  test('unknown-tag is short and names the nearest', async () => {
    const r = await run(blocks, ['search', 'tag:sq'])
    expect(r.err).toContain('did you mean: sql')
    expect(r.err.split('\n')[0]!.length).toBeLessThan(120)
  })
  test('an unknown field fails and names the fields', async () => {
    const r = await run(block, ['matrix', '--field', 'cell'])
    expect(r.code).toBe(1)
    expect(r.err).toContain('no field "cell"')
    expect(r.err).toContain('cells')
  })
  test('--schema prints the JSON Schema, hints on stderr', async () => {
    const r = await run(block, ['matrix', '--schema'])
    expect(r.code).toBe(0)
    expect(parse(r.out).title).toBe('matrix block')
    expect(r.err).toContain('next: parley block matrix')
    expect(r.out).not.toContain('next:')
    const j = parse((await run(block, ['matrix', '--schema', '--json'])).out)
    expect(j.schema.title).toBe('matrix block')
  })
  test('PARLEY_HINTS=0 silences the stderr hint', async () => {
    expect((await run(block, ['matrix', '--schema'], { PARLEY_HINTS: '0' })).err).toBe('')
  })
  test('an unknown type fails with a suggestion', async () => {
    const r = await run(block, ['matirx'])
    expect(r.code).toBe(1)
    expect(r.err).toContain('next: parley block matrix')
    const j = parse((await run(block, ['matirx', '--json'])).out)
    expect(j).toMatchObject({ ok: false, error: { code: 'unknown-type', candidates: ['matrix'] } })
  })
  test('--field with --schema exits 2', async () => {
    expect((await run(block, ['matrix', '--field', 'rows', '--schema'])).code).toBe(2)
  })
  for (const type of BLOCK_TYPES)
    test(`${type} prints in both forms`, async () => {
      expect((await run(block, [type])).code).toBe(0)
      expect(parse((await run(block, [type, '--json'])).out).ok).toBe(true)
    })
})
