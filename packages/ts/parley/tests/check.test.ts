/**
 * `check` is the agent's feedback loop: it names the field in every message, never throws, prints
 * warnings with errors, and never passes a document that render cannot draw.
 */
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterAll, describe, expect, test } from 'vitest'
import type { CliContext } from '@osdlc/cli-tool'

import { BLOCK_TYPES, BLOCKS } from '../src/blocks/index.ts'
import { checkFile, main as checkMain } from '../src/commands/check.ts'
import { main as renderMain } from '../src/commands/render.ts'
import { compose, inspectDoc, type ParleyDoc, renderDoc } from '../src/lib/compose.ts'
import { didYouMean } from '../src/lib/guard.ts'
import { renderMarkdown } from '../src/lib/markdown.ts'
import { noIds } from './md-ids.ts'

const HERE = import.meta.dirname
const INPUTS = join(HERE, 'check-inputs')
const EXAMPLES = join(HERE, '..', 'examples')

function cli(cwd: string): { ctx: CliContext; out: () => string; err: () => string } {
  let out = ''
  let err = ''
  const ctx = {
    cwd,
    env: {},
    io: { stdout: (s: string) => (out += s), stderr: (s: string) => (err += s) },
  } as unknown as CliContext
  return { ctx, out: () => out, err: () => err }
}

const examples = readdirSync(EXAMPLES, { recursive: true })
  .map(String)
  .filter((f) => f.endsWith('.json') && !f.endsWith('.answers.json'))
  .map((f) => join(EXAMPLES, f))

const doc = (blocks: unknown[], over: Record<string, unknown> = {}): ParleyDoc =>
  ({ id: 'd', title: 'D', created: '2026-10-17', blocks, ...over }) as ParleyDoc

describe('check inputs', () => {
  const expected = JSON.parse(readFileSync(join(INPUTS, 'expected.json'), 'utf8')) as Record<
    string,
    { errors: string[]; warnings: string[] }
  >
  const files = readdirSync(INPUTS).filter((f) => f.endsWith('.json') && f !== 'expected.json')

  test('every input has an expected report', () => {
    expect(files.sort()).toEqual(Object.keys(expected).sort())
  })

  for (const f of files)
    test(`${f} gives its expected messages`, () => {
      expect(checkFile(join(INPUTS, f))).toEqual(expected[f]!)
    })

  test('one run over every input reports each file, with no stack trace', () => {
    const run = cli(INPUTS)
    const code = checkMain(['nope.json', ...files.sort()], run.ctx)
    expect(code).toBe(1)
    expect(run.err()).toBe('')
    const out = run.out()
    expect(out).toMatch(/^nope\.json: 1 problem\n {2}- file not found\n/)
    for (const f of files) expect(out).toContain(`${f}: `)
    expect(out).not.toMatch(/is not a function|is not iterable|undefined is not|\n\s+at /)
  })

  test('warnings print beside the errors of the same file', () => {
    const run = cli(INPUTS)
    checkMain(['errors-and-warnings.json'], run.ctx)
    expect(run.out()).toBe(
      'errors-and-warnings.json: 1 problem\n' +
        '  - blocks[0] (prose p1): `text` is required\n' +
        '  warning: questions[0] (id q1).options[0] (id a): `title` "A (recommended)" says "recommended"; use `recommended`\n' +
        'next: parley get errors-and-warnings.json p1  the item it names\n' +
        '      parley block prose                      the fields of the prose that failed\n',
    )
  })
})

describe('field messages', () => {
  test('an unknown key suggests the field it is close to', () => {
    expect(didYouMean('col', ['row', 'column', 'state'])).toBe('column')
    expect(didYouMean('body', ['id', 'text'])).toBe('text')
    expect(didYouMean('operations', ['id', 'title', 'ops'])).toBe('ops')
    expect(didYouMean('titel', ['id', 'title'])).toBe('title')
    expect(didYouMean('label', ['id', 'title', 'outcome'])).toBe('title')
    expect(didYouMean('extra', ['id', 'text'])).toBeUndefined()
  })

  test('an unknown key on the document is a warning', () => {
    const r = inspectDoc(doc([{ type: 'prose', id: 'p', text: 'x' }], { extra: 1 }))
    expect(r.errors).toEqual([])
    expect(r.warnings).toEqual([
      'unknown field `extra`; known fields: id, title, summary, created, author, repo, questions, revision, storybook, storybookStart, keep, layout, blocks',
    ])
  })

  test('`layout` is linear or canvas, and the page carries it', () => {
    const blocks = [{ type: 'prose', id: 'p', text: 'x' }]
    expect(inspectDoc(doc(blocks, { layout: 'canvas' })).errors).toEqual([])
    expect(inspectDoc(doc(blocks, { layout: 'grid' })).errors).toEqual([
      '`layout` must be linear or canvas',
    ])
    expect(renderDoc(doc(blocks, { layout: 'canvas' }))).toContain('<body data-layout="canvas"')
    expect(renderDoc(doc(blocks))).toContain('<body data-layout="linear"')
  })

  test('an unknown type names the valid ones', () => {
    expect(inspectDoc(doc([{ type: 'constructor', id: 'p' }])).errors).toEqual([
      `blocks[0] (constructor p): unknown type "constructor"; use one of: ${BLOCK_TYPES.join(', ')}`,
    ])
  })

  test('nested fields and list items are named', () => {
    const errors = inspectDoc(
      doc([
        {
          type: 'annotated-text',
          id: 'at',
          text: 'select 1',
          steps: [
            { id: 's1', title: 'T', summary: 'S', detail: 'D', anchor: { type: 'Quote' } },
            {
              id: 's2',
              title: 'T',
              summary: 'S',
              detail: 'D',
              anchor: { type: 'TextQuoteSelector' },
            },
          ],
        },
      ]),
    ).errors
    expect(errors).toEqual([
      'blocks[0] (annotated-text at).steps[0] (id s1).anchor: `type` must be one of TextQuoteSelector, TextPositionSelector',
      'blocks[0] (annotated-text at).steps[1] (id s2).anchor: `exact` is required',
    ])
  })

  test('a range inside the text that keeps an emoji whole passes', () => {
    const block = {
      type: 'annotated-text',
      id: 'at',
      text: 'ship it 🚀 now',
      steps: [
        {
          id: 's1',
          title: 'Rocket',
          summary: 'S',
          detail: 'D',
          anchor: { type: 'TextPositionSelector', start: 8, end: 10 },
        },
      ],
    }
    expect(inspectDoc(doc([block])).errors).toEqual([])
  })
})

describe('check passes only what render can draw', () => {
  test('a schema default of 0 or false, and a matrix with no cells, render to HTML and markdown', () => {
    for (const f of ['schema-default-zero.json', 'matrix-no-cells.json']) {
      const d = JSON.parse(readFileSync(join(INPUTS, f), 'utf8')) as ParleyDoc
      expect(inspectDoc(d).errors).toEqual([])
      expect(() => renderDoc(d)).not.toThrow()
      expect(() => renderMarkdown(d)).not.toThrow()
    }
    const d = JSON.parse(
      readFileSync(join(INPUTS, 'schema-default-zero.json'), 'utf8'),
    ) as ParleyDoc
    expect(renderDoc(d)).toContain('= 0</span>')
    expect(noIds(renderMarkdown(d))).toContain('| `paid` | boolean | not null | false |')
  })

  test('every example checks with no error and no warning', () => {
    expect(examples.length).toBeGreaterThan(5)
    for (const f of examples) {
      const r = checkFile(f)
      // An example names an imaginary repo, so its sources cannot be read at its commit.
      const warnings = r.warnings.filter((w) => !/the page shows the links only/.test(w))
      expect({ f, errors: r.errors, warnings }).toEqual({ f, errors: [], warnings: [] })
    }
  })

  test('a source path from the home folder fails check, saying why', () => {
    const r = inspectDoc(doc([{ type: 'prose', id: 'p', text: 'x', source: { uri: '~/r/a.ts' } }]))
    expect(r.errors).toEqual([
      'blocks[0] (prose p): `source.uri` "~/r/a.ts" starts with `~`, which a link cannot resolve; write a path from the repository root, e.g. `src/app.ts`, or an absolute path',
    ])
  })

  test('an absolute or file:// source passes check', () => {
    for (const uri of ['/home/me/r/src/a.ts', 'file:///home/me/r/src/a.ts', 'C:\\r\\a.ts'])
      expect(
        inspectDoc(doc([{ type: 'prose', id: 'p', text: 'x', source: { uri } }])).errors,
      ).toEqual([])
  })

  test('a source ending in / names a folder and fails check', () => {
    for (const uri of ['/', 'src/', 'file:///home/me/r/', 'C:\\r\\'])
      expect(
        inspectDoc(doc([{ type: 'prose', id: 'p', text: 'x', source: { uri } }])).errors,
      ).toEqual([
        `blocks[0] (prose p): \`source.uri\` "${uri}" ends with \`/\`, so it names a folder; a source names a file, e.g. \`src/app.ts\``,
      ])
  })

  test('a source with a control or text-direction character fails check', () => {
    for (const uri of [
      '/x/a\n\n# H.ts',
      'src/a\u0000.ts',
      'src/\u202Ests.exe',
      'src/a\r.ts',
      'a\u2028b.ts',
      'a\u2029b.ts',
      'a\u200bb.ts',
      'a\u200cb.ts',
      'a\u200db.ts',
      'a\ufeffb.ts',
    ]) {
      const errors = inspectDoc(
        doc([{ type: 'prose', id: 'p', text: 'x', source: { uri } }]),
      ).errors
      expect(errors).toEqual([
        `blocks[0] (prose p): \`source.uri\` ${JSON.stringify(uri)} holds a control or text-direction character; write the path as plain text`,
      ])
    }
  })

  test('a source on a network host fails check', () => {
    for (const uri of ['file://host/share/a.ts', '//host/share/a.ts', '\\\\host\\share\\a.ts'])
      expect(
        inspectDoc(doc([{ type: 'prose', id: 'p', text: 'x', source: { uri } }])).errors,
      ).toEqual([
        `blocks[0] (prose p): \`source.uri\` "${uri}" names a network host, which a link would reach over the network; write a path from the repository root or a local absolute path`,
      ])
    expect(
      inspectDoc(
        doc([{ type: 'prose', id: 'p', text: 'x', source: { uri: 'file://localhost/a.ts' } }]),
      ).errors,
    ).toEqual([])
  })

  test('a rendered example page holds no absolute local path', () => {
    const local = /(?:href="(?:file|vscode):|data-path="|"\/(?:Users|home)\/)/
    for (const f of examples) {
      const html = renderDoc(JSON.parse(readFileSync(f, 'utf8')) as ParleyDoc)
      expect({ f, local: local.exec(html)?.[0] }).toEqual({ f, local: undefined })
    }
  })

  test('an absolute source shows only its file name; the path is only in data-path', () => {
    const html = renderDoc(
      doc([
        {
          type: 'prose',
          id: 'p',
          text: 'x',
          source: {
            uri: '/home/me/r/src/a.ts',
            range: { start: { line: 2, character: 0 }, end: { line: 2, character: 0 } },
          },
        },
      ]),
    )
    expect(html).toContain(
      '<a class="src-abs" data-path="/home/me/r/src/a.ts" data-line="3">a.ts:3</a>',
    )
    expect(html.split('/home/me').length - 1).toBe(1)
  })

  // A small seeded generator, so a failure names a case that reproduces.
  function rng(seed: number) {
    return () => {
      seed = (seed + 0x6d2b79f5) | 0
      let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296
    }
  }
  const WRONG: unknown[] = [
    undefined,
    null,
    true,
    0,
    -1,
    1.5,
    1e300,
    '',
    ' ',
    'x',
    '__proto__',
    'constructor',
    '\ud83d',
    '```',
    [],
    [null],
    [1],
    ['x'],
    {},
    { id: 1 },
    { id: 'constructor' },
    { toString: 1 },
    { type: 'TextPositionSelector', start: 0, end: 1e9 },
    { table: 'x', column: 'y' },
    { to: 'nope' },
  ]
  const KEYS = ['__proto__', 'constructor', 'toString', 'hasOwnProperty', 'extra', 'colum', 'body']
  // Blocks no example has, so every type is mutated: a figure, a story with shots, a question block.
  const EXTRA = [
    { type: 'figure', id: 'fz', src: 'x/a.png', alt: 'A', caption: 'c', href: 'https://e.com' },
    {
      type: 'story',
      id: 'sz',
      stories: ['a-b--c', { id: 'x-y--z', width: 800, title: 'L' }],
      shots: ['x/s.png', { path: 'docs/a.png', caption: 'c' }],
    },
    {
      type: 'question',
      id: 'qz',
      questions: [
        {
          id: 'qz1',
          prompt: 'P?',
          kind: 'single',
          options: [
            { id: 'oz1', title: 'A', shots: ['x/z.png'] },
            { id: 'oz2', title: 'B' },
          ],
          recommended: 'oz1',
        },
      ],
    },
  ]

  type Path = (string | number)[]
  /** Every path to a value inside `v`: object keys and array indexes. */
  function paths(v: unknown, at: Path = [], out: Path[] = []) {
    const entries: [string | number, unknown][] = Array.isArray(v)
      ? v.map((x, i) => [i, x])
      : v && typeof v === 'object'
        ? Object.entries(v)
        : []
    for (const [k, x] of entries) {
      out.push([...at, k])
      paths(x, [...at, k], out)
    }
    return out
  }
  const get = (d: unknown, p: Path) =>
    p.reduce<unknown>((o, k) => (o && typeof o === 'object' ? (o as never)[k] : undefined), d)

  /** One random change to `d`, in place: a wrong value, an added key, a duplicated item or a crossed id. */
  function mutate(d: Record<string, unknown>, random: () => number): string {
    const pick = <T>(a: T[]) => a[Math.floor(random() * a.length)]!
    const all = paths(d)
    const p = pick(all)
    const parent = get(d, p.slice(0, -1)) as Record<string | number, unknown>
    const last = p[p.length - 1]!
    const r = random()
    if (r < 0.15) {
      const target = get(d, p)
      const o = target && typeof target === 'object' && !Array.isArray(target) ? target : parent
      if (!o || typeof o !== 'object' || Array.isArray(o)) return 'none'
      const key = pick(KEYS)
      Object.defineProperty(o, key, {
        value: pick(WRONG) ?? 1,
        enumerable: true,
        writable: true,
        configurable: true,
      })
      return `${p.join('.')} +${key}`
    }
    if (r < 0.25 && Array.isArray(parent)) {
      parent.push(structuredClone(parent[last as number]))
      return `${p.join('.')} duplicated`
    }
    if (r < 0.32) {
      const ids = all.filter((q) => q[q.length - 1] === 'id').map((q) => get(d, q))
      parent[last] = pick(ids)
      return `${p.join('.')} = another id`
    }
    const v = pick(WRONG)
    if (v === undefined && !Array.isArray(parent)) delete parent[last]
    else parent[last] = structuredClone(v)
    return `${p.join('.')} = ${JSON.stringify(v)}`
  }

  test('random changes to any field never make check throw, and what passes renders', () => {
    const random = rng(2026)
    const dir = mkdtempSync(join(tmpdir(), 'parley-fuzz-'))
    let passed = 0
    let cases = 0
    try {
      for (const f of examples) {
        const base = JSON.parse(readFileSync(f, 'utf8')) as ParleyDoc
        base.blocks.push(...(structuredClone(EXTRA) as ParleyDoc['blocks']))
        for (let i = 0; i < 120; i++) {
          const d = structuredClone(base) as unknown as Record<string, unknown>
          const n = 1 + Math.floor(random() * 4)
          const changes = Array.from({ length: n }, () => mutate(d, random))
          // Through JSON, as check reads a file: `__proto__` becomes an own key again.
          const text = JSON.stringify(d)
          const json = JSON.parse(text) as ParleyDoc
          const name = `${f.split('/examples/')[1]} ${changes.join('; ')}`
          cases += 1
          let report
          try {
            report = inspectDoc(json)
            // Every tenth case goes through checkFile on a real file, disk pass included.
            if (i % 10 === 0) {
              const path = join(dir, `${typeof json.id === 'string' ? json.id : 'doc'}.json`)
              writeFileSync(path, text)
              const fromFile = checkFile(path)
              expect(fromFile.errors.some((e) => e.startsWith('check failed'))).toBe(false)
            }
          } catch (e) {
            throw new Error(`check threw on ${name}: ${String(e)}`)
          }
          if (report.errors.length) continue
          passed += 1
          try {
            renderDoc(json)
            renderMarkdown(json)
            renderDoc(json, [{ href: '/x', label: 'x' }], { storybook: 'http://localhost:6006' })
          } catch (e) {
            throw new Error(`check passed ${name}, but render threw: ${String(e)}`)
          }
        }
      }
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
    expect(cases).toBeGreaterThan(1000)
    // Some changes are harmless (an empty optional list, a string for a string); they must render.
    expect(passed).toBeGreaterThan(0)
    // The cases take tens of seconds alone and timed out at 60 s in a full run under load.
  }, 180_000)

  test('placement warnings render each block a fixed number of times, not once per question', () => {
    const renders = (n: number) => {
      const columns = Array.from({ length: 10 }, (_, i) => ({ id: `c${i}`, title: `C${i}` }))
      const rows = [{ id: 'r0', title: 'R0' }]
      const questions = Array.from({ length: n }, (_, i) => ({
        id: `q${i}`,
        kind: 'text',
        prompt: 'Why?',
        about: 'sc',
      }))
      const tables = [
        { id: 't0', name: 't0', purpose: 'P.', columns: [{ name: 'id', type: 'int' }] },
        { id: 't1', name: 't1', purpose: 'P.', columns: [{ name: 'id', type: 'int' }] },
      ]
      const d = doc(
        [
          { type: 'schema', id: 'sc', tables },
          { type: 'matrix', id: 'mx', rows, columns },
        ],
        { questions },
      )
      // The block modules are frozen namespaces; swap the registry entries for counting copies.
      const originals = { schema: BLOCKS.schema!, matrix: BLOCKS.matrix! }
      let count = 0
      for (const [t, mod] of Object.entries(originals))
        BLOCKS[t] = {
          ...mod,
          render: (...a: Parameters<typeof mod.render>) => (count++, mod.render(...a)),
        }
      try {
        const r = inspectDoc(d)
        expect(r.errors).toEqual([])
        expect(r.warnings).toHaveLength(n)
      } finally {
        Object.assign(BLOCKS, originals)
      }
      return count
    }
    const few = renders(20)
    expect(few).toBeLessThan(15)
    expect(renders(200)).toBe(few)
  })
})

describe('messages name one place and no engine error', () => {
  const q = (over: Record<string, unknown> = {}) => ({
    id: 'q1',
    kind: 'single',
    prompt: 'P',
    options: [{ id: 'a', title: 'A' }],
    ...over,
  })

  test('a duplicate id inside one block names both copies by path', () => {
    const rows = [
      { id: 'r', title: 'R' },
      { id: 'r', title: 'R2' },
    ]
    const d = doc([{ type: 'matrix', id: 'mx', rows, columns: [{ id: 'c', title: 'C' }] }])
    expect(inspectDoc(d).errors).toEqual([
      'blocks[0] (matrix mx).rows[1] (id r): id "r" is already used at blocks[0] (matrix mx).rows[0] (id r)',
    ])
  })

  test('a duplicate id across blocks locates the copy inside its block', () => {
    const d = doc([
      {
        type: 'matrix',
        id: 'mx',
        rows: [{ id: 'r', title: 'R' }],
        columns: [{ id: 'c', title: 'C' }],
      },
      { type: 'prose', id: 'c', text: 'x' },
    ])
    expect(inspectDoc(d).errors).toEqual([
      'blocks[1] (prose c): id "c" is already used at blocks[0] (matrix mx).columns[0] (id c)',
    ])
  })

  test('a non-object option is reported once', () => {
    const options = [{ id: 'a', title: 'A' }, null]
    expect(
      inspectDoc(doc([{ type: 'prose', id: 'p', text: 'x' }], { questions: [q({ options })] }))
        .errors,
    ).toEqual(['questions[0] (id q1): `options[1]` must be an object'])
  })

  test('a bad field in a question block is reported without a render error', () => {
    const block = {
      type: 'question',
      id: 'qb',
      questions: [q({ prompt: { a: 1 }, options: [null] })],
    }
    const errors = inspectDoc(doc([block])).errors
    expect(errors.some((e) => e.includes('cannot be drawn'))).toBe(false)
    expect(errors).toEqual([
      'blocks[0] (question qb).questions[0] (id q1): `prompt` must be a string',
      'blocks[0] (question qb).questions[0] (id q1): `options[0]` must be an object',
    ])
  })

  test('a bad source is reported without a render error', () => {
    const errors = inspectDoc(
      doc([{ type: 'prose', id: 'p', text: 'x', source: { range: 1 } }]),
    ).errors
    expect(errors.some((e) => e.includes('cannot be drawn'))).toBe(false)
    expect(errors).toHaveLength(2)
  })

  test('a lone surrogate in a figure src or shot path names the field', () => {
    const bad = 'x/\ud83d.png'
    expect(inspectDoc(doc([{ type: 'figure', id: 'f', src: bad, alt: 'a' }])).errors).toEqual([
      'blocks[0] (figure f): `src` must be x/<file> beside the document or a path from the repository root',
    ])
    const r = inspectDoc(
      doc([{ type: 'prose', id: 'p', text: 'x' }], {
        questions: [q({ shots: [{ id: 's', path: bad }] })],
      }),
    )
    expect(r.errors.join('\n')).toContain('`path`')
    expect(r.errors.join('\n')).not.toContain('cannot be drawn')
  })

  test('a lone surrogate elsewhere gets a plain message, not engine text', () => {
    const r = inspectDoc(doc([{ type: 'prose', id: 'p', text: 'x \ud83d' }]))
    for (const e of r.errors) expect(e).not.toContain('illegal UTF-16')
  })

  test('a misspelt node id does not add an about error per question', () => {
    const columns = [{ idd: 'c0', title: 'C' }]
    const questions = [q({ about: 'c0' }), q({ id: 'q2', about: 'c0' })]
    const errors = inspectDoc(
      doc([{ type: 'matrix', id: 'mx', rows: [{ id: 'r', title: 'R' }], columns }], { questions }),
    ).errors
    expect(errors.some((e) => e.includes('names no node'))).toBe(false)
    expect(errors.length).toBeGreaterThan(0)
  })
})

describe('figure src takes the form of a shot', () => {
  const dir = mkdtempSync(join(tmpdir(), 'parley-figure-'))
  mkdirSync(join(dir, '.git'))
  mkdirSync(join(dir, 'docs', 'x'), { recursive: true })
  mkdirSync(join(dir, 'shots'))
  writeFileSync(join(dir, 'docs', 'x', 'shot.png'), '')
  writeFileSync(join(dir, 'shots', 'home.png'), '')
  afterAll(() => rmSync(dir, { recursive: true, force: true }))
  const fig = (src: string) => doc([{ type: 'figure', id: 'fig', src, alt: 'Mockup' }])
  const write = (d: ParleyDoc) => {
    const path = join(dir, 'docs', 'd.json')
    writeFileSync(path, JSON.stringify(d))
    return path
  }

  test('x/<file> renders one x/ in HTML and markdown, and passes', () => {
    const d = fig('x/shot.png')
    expect(checkFile(write(d))).toEqual({ errors: [], warnings: [] })
    expect(renderDoc(d)).toContain('<img src="x/shot.png"')
    expect(renderDoc(d)).not.toContain('x/x/')
    expect(renderMarkdown(d)).toContain('![Mockup](x/shot.png)')
  })

  test('a repo path goes through /f/ and passes when the file exists', () => {
    const d = fig('shots/home.png')
    expect(checkFile(write(d))).toEqual({ errors: [], warnings: [] })
    expect(renderDoc(d)).toContain('<img src="/f/shots/home.png"')
  })

  test('a missing file is an error; the old bare form gets a hint', () => {
    expect(checkFile(write(fig('x/missing.png'))).errors).toEqual([
      'blocks[0] (figure fig): `src` x/missing.png does not exist',
    ])
    expect(checkFile(write(fig('shot.png'))).errors).toEqual([
      'blocks[0] (figure fig): `src` shot.png does not exist; it is in x/ beside the document, so write x/shot.png',
    ])
  })
})

describe('question placement', () => {
  const matrix = JSON.parse(readFileSync(join(INPUTS, 'question-about-matrix.json'), 'utf8'))
    .blocks[0] as unknown

  test('a question about a matrix row sits under it, with no warning', () => {
    const q = {
      id: 'q',
      kind: 'text',
      prompt: 'Why?',
      about: 'r-web',
    }
    const d = doc([matrix], { questions: [q] })
    expect(inspectDoc(d)).toEqual({ errors: [], warnings: [] })
    expect(compose(d).questions[0]).toMatchObject({ place: 'section', section: 'r-web' })
  })

  test('a schema column resolves to its table, whatever its id', () => {
    const d = doc(
      [
        {
          type: 'schema',
          id: 'sc',
          tables: [
            {
              id: 't-orders',
              name: 'orders',
              purpose: 'Orders.',
              columns: [
                { name: 'id', type: 'bigint' },
                { id: 'col-status', name: 'status', type: 'text' },
              ],
            },
          ],
        },
      ],
      {
        questions: [
          { id: 'q1', kind: 'text', prompt: 'Why?', about: 't-orders.id' },
          { id: 'q2', kind: 'text', prompt: 'Why?', about: 'col-status' },
        ],
      },
    )
    expect(inspectDoc(d)).toEqual({ errors: [], warnings: [] })
    expect(compose(d).questions.map((p) => [p.place, p.place === 'section' && p.section])).toEqual([
      ['section', 't-orders'],
      ['section', 't-orders'],
    ])
  })

  test('a missing or non-list `blocks` gives one error, not one per question', () => {
    const questions = [
      { id: 'q1', kind: 'text', prompt: 'Why?', about: 'x' },
      { id: 'q2', kind: 'text', prompt: 'Why?', about: 'y' },
    ]
    const { blocks, ...rest } = doc([], { questions })
    for (const d of [
      { ...rest, block: blocks },
      { ...rest, blocks: 'nope' },
    ]) {
      const r = inspectDoc(d as unknown as ParleyDoc)
      expect(r.errors).toHaveLength(1)
      expect(r.errors[0]).toContain('blocks')
    }
  })

  test('an empty `blocks` still reports a question whose `about` names no node', () => {
    const r = inspectDoc(
      doc([], { questions: [{ id: 'q1', kind: 'text', prompt: 'Why?', about: 'x' }] }),
    )
    expect(r.errors.some((e) => e.includes('`blocks` must be a non-empty list'))).toBe(true)
    expect(r.errors.some((e) => e.includes('names no node'))).toBe(true)
  })
})

describe('render', () => {
  test('a document render cannot draw prints what check finds, not a stack trace', () => {
    const run = cli(INPUTS)
    expect(renderMain(['prose-body.json'], run.ctx)).toBe(1)
    expect(run.out()).toBe('')
    expect(run.err()).toBe(
      'parley render: prose-body.json cannot be drawn:\n  - blocks[0] (prose p1): `text` is required; found `body`, rename it to `text`\n' +
        'next: parley check prose-body.json  what to fix\n',
    )
  })
})

describe('question priority', () => {
  const q = (priority?: unknown) => ({
    id: 'q1',
    prompt: 'Pick',
    kind: 'text',
    ...(priority === undefined ? {} : { priority }),
  })
  const errors = (priority?: unknown) =>
    inspectDoc(doc([{ type: 'prose', id: 'p', text: 'x' }], { questions: [q(priority)] })).errors

  test('blocking, high, normal and low pass, and so does no priority', () => {
    for (const p of [undefined, 'blocking', 'high', 'normal', 'low']) expect(errors(p)).toEqual([])
  })

  test('another value is an error that names the field and the choices', () => {
    expect(errors('urgent')).toEqual([
      'questions[0] (id q1): `priority` must be blocking, high, normal or low',
    ])
  })

  test('a value that is not a string fails the shape check', () => {
    expect(errors(2).join('\n')).toContain('priority')
  })

  test('a question block takes it too', () => {
    const d = doc([{ id: 'b', type: 'question', questions: [q('high')] }])
    expect(inspectDoc(d).errors).toEqual([])
  })
})
