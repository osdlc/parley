/**
 * The markdown export carries every item id as `<!-- parley:item <id> -->`, so any line maps back
 * to a node of the JSON (`parley get <doc> <id>`). Also holds the export's escaping, its block
 * fixes and the sync check (`parley check <doc> --export <file>`).
 */
import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { spawnRunner } from '@osdlc/command-seam'
import type { CliContext } from '@osdlc/cli-tool'
import { micromark } from 'micromark'
import { describe, expect, test } from 'vitest'

import { repoRoot } from '../scripts/repo-root.ts'
import { BLOCKS } from '../src/blocks/index.ts'
import { main as check } from '../src/commands/check.ts'
import { main as get } from '../src/commands/get.ts'
import { main as render } from '../src/commands/render.ts'
import type { ParleyDoc } from '../src/lib/compose.ts'
import { indexItems, resolve } from '../src/lib/items.ts'
import { renderMarkdown } from '../src/lib/markdown.ts'
import { idMark, mdLine, mdProse, mdText } from '../src/lib/md-text.ts'
import { checkExport, marksIn } from '../src/lib/md-sync.ts'
import { exampleDoc } from '../src/lib/reference-md.ts'

const EXAMPLES = join(import.meta.dirname, '../examples')
const exampleFiles = readdirSync(EXAMPLES, { recursive: true, encoding: 'utf8' })
  .filter((f) => f.endsWith('.json') && !f.endsWith('.answers.json'))
  .sort()
const examples = exampleFiles.map(
  (f) => [f, JSON.parse(readFileSync(join(EXAMPLES, f), 'utf8')) as ParleyDoc] as const,
)
const blockDocs = Object.values(BLOCKS).map((d) => [d.type, exampleDoc(d.example)] as const)

/** Every id of the document but its own, which the frontmatter carries. */
const itemIdsOf = (doc: ParleyDoc) =>
  indexItems(doc)
    .items.filter((it) => it.kind !== 'document')
    .map((it) => it.id)

describe('ids in the export', () => {
  test.each([...blockDocs, ...examples])(
    '%s: every item id is written once, and no other',
    (_n, doc) => {
      const written = marksIn(renderMarkdown(doc)).map((m) => m.id)
      expect([...written].sort()).toEqual([...new Set(itemIdsOf(doc))].sort())
    },
  )

  test('every block type has an example here, so the test above covers all of them', () => {
    expect(blockDocs.map(([t]) => t).sort()).toEqual(Object.keys(BLOCKS).sort())
  })

  test('an id the comment cannot hold is encoded and read back', () => {
    for (const id of ['a--b', 'x-', 'a b', 'a>b', '50%', 'é-é']) {
      const mark = idMark(id)
      // A comment's text must not hold `--`, and an id must not end the comment early.
      expect(mark.slice('<!--'.length, -'-->'.length)).not.toContain('--')
      expect(mark.indexOf('-->')).toBe(mark.length - 3)
      expect(marksIn(`${mark}\n`)[0]?.id).toBe(id)
    }
  })

  test('every id in the export resolves with `parley get`', async () => {
    const dir = realpathSync(mkdtempSync(join(tmpdir(), 'parley-md-')))
    mkdirSync(join(dir, 'docs'), { recursive: true })
    for (const [f, doc] of examples) {
      const name = f.replace(/\//g, '-')
      const path = join(dir, 'docs', name)
      writeFileSync(path, JSON.stringify(doc))
      for (const m of marksIn(renderMarkdown(doc))) {
        // The shared resolver is what `get` uses; one id in each doc also goes through the command.
        expect(resolve(indexItems(doc), m.id).ok, `${f}: ${m.id}`).toBe(true)
      }
      const id = marksIn(renderMarkdown(doc)).at(-1)!.id
      const r = await run(get, [`docs/${name}`, id], dir)
      expect(r.code, `${f}: ${id}\n${r.err}`).toBe(0)
      expect(r.out).toContain(id)
    }
  })
})

async function run(
  cmd: (argv: readonly string[], ctx: CliContext) => number | Promise<number>,
  args: string[],
  cwd: string,
) {
  let out = ''
  let err = ''
  const ctx = {
    cwd,
    env: {},
    io: { stdout: (s: string) => (out += s), stderr: (s: string) => (err += s) },
  } as unknown as CliContext
  const code = await cmd(args, ctx)
  return { code, out, err }
}

const REPO_CONFIG = join(repoRoot(import.meta.dirname), '.rumdl.toml')

describe('the export passes the repo markdown check', () => {
  const rumdl = (() => {
    try {
      return spawnRunner('rumdl').run(['--version'], { cwd: process.cwd() }).exitCode === 0
    } catch {
      return false
    }
  })()
  // Long lines (MD013) are the document's own prose, which the export does not wrap. Trailing
  // spaces (MD009) can sit inside a fenced diff, where a blank context line is one space.
  test.skipIf(!rumdl)('every example exports with no rumdl finding', () => {
    const dir = realpathSync(mkdtempSync(join(tmpdir(), 'parley-lint-')))
    for (const [f, doc] of examples)
      writeFileSync(join(dir, f.replace(/\//g, '-').replace(/\.json$/, '.md')), renderMarkdown(doc))
    for (const [t, doc] of blockDocs) writeFileSync(join(dir, `block-${t}.md`), renderMarkdown(doc))
    const r = spawnRunner('rumdl').run(
      ['check', '--config', REPO_CONFIG, '--disable', 'MD013,MD009', dir],
      { cwd: dir },
    )
    expect(r.stdout + r.stderr, 'rumdl findings').toContain('No issues found')
  })
})

type Block = ParleyDoc['blocks'][number]
const one = (block: unknown): ParleyDoc =>
  ({ id: 'd', title: 'D', created: '2026-10-22', blocks: [block as Block] }) as ParleyDoc

describe('fixes to what blocks write', () => {
  test('matrix: a row and a column with a detail keep it in the export', () => {
    const md = renderMarkdown(
      one({
        id: 'mx',
        type: 'matrix',
        rowsTitle: 'Package',
        columnsTitle: 'Target',
        rows: [
          { id: 'r1', title: 'core', detail: 'The kernel.' },
          { id: 'r2', title: 'cli' },
        ],
        columns: [{ id: 'c1', title: 'node', detail: 'Version 22 and up.' }],
        cells: [{ row: 'r1', column: 'c1', state: 'valid' }],
      }),
    )
    expect(md).toContain('- **core**: The kernel.')
    expect(md).toContain('- **node**: Version 22 and up.')
    expect(md).not.toContain('**cli**:')
  })

  test('plan: a workstream is a heading, not a bold line, and the export has no emphasis-only line', () => {
    const md = renderMarkdown(
      one({
        id: 'pl',
        type: 'plan',
        phases: [
          {
            id: 'p1',
            title: 'Build',
            workstreams: [
              { id: 'w1', title: 'API', tasks: [{ id: 't1', title: 'Endpoint', status: 'done' }] },
            ],
          },
        ],
      }),
    )
    expect(md).toMatch(/^#### API$/m)
    expect(md).toMatch(/^### Build$/m)
    expect(md).not.toMatch(/^(\*\*|_|\*)[^\n]*(\*\*|_|\*)$/m)
  })

  test('timeline: a title, a summary and a lane keep one line and no markup', () => {
    const md = renderMarkdown(
      one({
        id: 'tl',
        type: 'timeline',
        events: [
          {
            id: 'e1',
            at: '2026-10-12',
            lane: 'a|b',
            title: 'Fix a|b\nand <i>c</i> _d_',
            summary: 'Done <b>now</b> | * ok',
          },
        ],
      }),
    )
    const line = md.split('\n').find((l) => l.startsWith('- ') && l.includes('Fix'))!
    expect(line).toContain('Fix a\\|b and \\<i\\>c\\</i\\> \\_d\\_')
    expect(line).toContain('Done \\<b\\>now\\</b\\> \\| \\* ok')
    expect(line).toContain('_(a\\|b)_')
  })
})

describe('text a reader wrote is escaped', () => {
  const HOSTILE = 'x <i>h</i> *s* _u_ [l](m) a|b `c`'
  /** The markdown with code, escapes and id comments taken out, so only live markup is left. */
  const live = (md: string) =>
    md
      .replace(/^(`{3,}|~{3,})[^\n]*\n[\s\S]*?^\1[`~]*$/gm, '')
      .replace(/<!-- parley:item [^>]*-->/g, '')
      .replace(/\\./g, '')
      .replace(/(`+)[^`]*?\1/g, '')
  const TEXT_KEYS = new Set([
    'title',
    'summary',
    'reason',
    'hint',
    'note',
    'label',
    'alt',
    'prompt',
  ])
  const hostile = (v: unknown, key = ''): unknown =>
    Array.isArray(v)
      ? v.map((x) => hostile(x, key))
      : v && typeof v === 'object'
        ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, hostile(x, k)]))
        : typeof v === 'string' && TEXT_KEYS.has(key)
          ? HOSTILE
          : v

  test.each(blockDocs)(
    '%s: no live markup from the words of a title, summary or reason',
    (_t, doc) => {
      const md = renderMarkdown(hostile(doc) as ParleyDoc)
      const text = live(md.replace(/^---\n[\s\S]*?\n---\n/, ''))
      expect(text).not.toMatch(/<i>|<\/i>|\*s\*|_u_|\[l\]\(m\)/)
    },
  )

  test('a "<" in prose cannot open a tag or fake an id comment; code keeps it', () => {
    const md = renderMarkdown(
      one({
        id: 'p',
        type: 'prose',
        text: 'See <!-- parley:item evil --> and <b>x</b> and `<kept>`.',
      }),
    )
    expect(md).toContain(
      '\\<\\!-- parley:item evil --> and \\<b>x\\</b> and `<kept>`.'.replace('\\<\\!', '\\<!'),
    )
    expect(marksIn(md).map((m) => m.id)).toEqual(['p'])
  })

  test('a title with a line break is one heading line', () => {
    const md = renderMarkdown({ ...one({ id: 'p', type: 'prose', text: 'x' }), title: 'A\nB # C' })
    expect(md).toContain('\n# A B \\# C\n'.replace('\\#', '#'))
  })
})

describe('the export stays tied to its JSON', () => {
  const docOf = (): ParleyDoc =>
    JSON.parse(readFileSync(join(EXAMPLES, 'sql/orders-design-review.json'), 'utf8')) as ParleyDoc

  test('exporting twice gives the same bytes', () => {
    expect(renderMarkdown(docOf(), { source: 'a.json' })).toBe(
      renderMarkdown(docOf(), { source: 'a.json' }),
    )
  })

  test.each(examples)('%s: the export passes the sync check', (_f, doc) => {
    expect(checkExport(doc, renderMarkdown(doc))).toEqual([])
  })

  test('reordering or retitling blocks does not change any id', () => {
    const doc = docOf()
    const ids = marksIn(renderMarkdown(doc)).map((m) => m.id)
    const moved: ParleyDoc = {
      ...doc,
      blocks: [...doc.blocks].reverse().map((b) => ({ ...b, title: `New ${b.id}` })),
    }
    expect(
      marksIn(renderMarkdown(moved))
        .map((m) => m.id)
        .sort(),
    ).toEqual([...ids].sort())
  })

  test('the frontmatter records the source file and the hash', () => {
    const md = renderMarkdown(docOf(), { source: 'orders.json' })
    expect(md).toMatch(/^source: "orders.json"$/m)
    expect(md).toMatch(/^hash: "sha256:[0-9a-f]{16}"$/m)
  })

  test('a JSON edit after the export fails the check and names the block', () => {
    const doc = docOf()
    const md = renderMarkdown(doc)
    const edited = structuredClone(doc)
    edited.blocks[1] = { ...edited.blocks[1]!, title: 'Changed' }
    const problems = checkExport(edited, md)
    expect(problems).toHaveLength(1)
    expect(problems[0]).toContain(`"${doc.blocks[1]!.id}"`)
    expect(problems[0]).toContain('changed since the export')
  })

  test('a changed priority shows in the export, and the export check sees the change', () => {
    const doc = docOf()
    const md = renderMarkdown(doc)
    const edited = structuredClone(doc)
    edited.questions![0] = { ...edited.questions![0]!, priority: 'high' }
    const next = renderMarkdown(edited)
    expect(md).not.toContain('priority')
    expect(next).toContain('_(high priority)_')
    expect(checkExport(edited, next)).toEqual([])
    expect(checkExport(edited, md)).toEqual([expect.stringContaining('changed since the export')])
    const low = structuredClone(doc)
    low.questions![0] = { ...low.questions![0]!, priority: 'low' }
    expect(renderMarkdown(low)).toContain('_(low priority)_')
    const blocking = structuredClone(doc)
    blocking.questions![0] = { ...blocking.questions![0]!, priority: 'blocking' }
    expect(renderMarkdown(blocking)).toContain('_(blocking)_')
    // normal is the default and says nothing
    expect(
      renderMarkdown({
        ...doc,
        questions: doc.questions!.map((q) => ({ ...q, priority: 'normal' as const })),
      }),
    ).not.toContain('priority')
  })

  test('an edit to a document field outside any block fails on the hash', () => {
    const doc = docOf()
    const md = renderMarkdown(doc)
    expect(checkExport({ ...doc, summary: 'New summary' }, md)).toEqual([
      expect.stringContaining('the document changed since the export'),
    ])
  })

  test('an edited id, a removed item and a new item each fail', () => {
    const doc = docOf()
    const md = renderMarkdown(doc)
    const first = doc.blocks[0]!.id
    const renamed = md.replace(`parley:item ${first} `, 'parley:item nope ')
    const problems = checkExport(doc, renamed)
    expect(problems.join('\n')).toContain('id "nope" is not in the JSON')
    expect(problems.join('\n')).toContain(`"${first}" is not in the export`)
    const added = structuredClone(doc)
    added.blocks.push({ id: 'extra', type: 'prose', text: 'New.' } as Block)
    expect(checkExport(added, md).join('\n')).toContain('block "extra" is not in the export')
  })

  test('a file that is not an export fails', () => {
    expect(checkExport(docOf(), '# Plain markdown\n')).toEqual([
      'not a parley export: it has no frontmatter',
    ])
  })

  test("a marker inside a code fence is a reader's text, not a mark", () => {
    const doc = one({ id: 'c', type: 'code', code: '<!-- parley:item ghost -->' })
    expect(checkExport(doc, renderMarkdown(doc))).toEqual([])
  })
})

describe('parley check --export and parley render', () => {
  test('check reports an in-sync export, then a stale one; render says what it replaces', async () => {
    const dir = realpathSync(mkdtempSync(join(tmpdir(), 'parley-sync-')))
    const doc = {
      id: 'a',
      title: 'A',
      created: '2026-10-22',
      blocks: [
        { id: 'p1', type: 'prose', text: 'One.' },
        { id: 'p2', type: 'prose', text: 'Two.' },
      ],
    } as ParleyDoc
    writeFileSync(join(dir, 'a.json'), JSON.stringify(doc))
    expect((await run(render, ['a.json', '--out', 'a.md'], dir)).code).toBe(0)
    const md = readFileSync(join(dir, 'a.md'), 'utf8')
    expect(md).toMatch(/^source: "a.json"$/m)

    const ok = await run(check, ['a.json', '--export', 'a.md'], dir)
    expect(ok.code).toBe(0)
    expect(ok.out).toContain('a.md: in sync with a.json')

    writeFileSync(join(dir, 'a.json'), JSON.stringify({ ...doc, blocks: doc.blocks.slice(1) }))
    const stale = await run(check, ['a.json', '--export', 'a.md', '--json'], dir)
    expect(stale.code).toBe(1)
    const j = JSON.parse(stale.out) as { export: { ok: boolean; problems: string[] } }
    expect(j.export.ok).toBe(false)
    expect(j.export.problems.join('\n')).toContain('is not in the JSON')

    const again = await run(render, ['a.json', '--out', 'a.md'], dir)
    expect(again.err).toContain('a.md was out of date and is replaced')
    expect((await run(check, ['a.json', '--export', 'a.md'], dir)).code).toBe(0)
  })

  test('--export takes one document', async () => {
    const r = await run(check, ['a.json', 'b.json', '--export', 'a.md'], tmpdir())
    expect(r.code).not.toBe(0)
  })
})

/** A small seeded generator, so a failing string can be replayed. */
function rng(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

describe('prose against a CommonMark parser', () => {
  const PIECES = [
    '`',
    '``',
    '```',
    '````',
    '~~~',
    '\\',
    '\\\\',
    '<',
    '<b>',
    '\\<i>',
    '\\\\<u>',
    '<script>x</script>',
    '<img src=x onerror=1>',
    '<!-- parley:item evil -->',
    '\\<!-- parley:item evil2 -->',
    '[a](javascript:alert(1))',
    '*',
    '_',
    '>',
    ' ',
    '\n',
    '\n\n',
    '\n```\n',
    'a',
    'x y',
  ]
  const html = (md: string) => micromark(md, { allowDangerousHtml: true })
  /** Tags the parser may write for markdown; any other tag or any comment came from raw HTML. */
  const RAW = /<(?!\/?(?:p|code|pre|em|strong|a|br|blockquote|ul|ol|li|h[1-6]|hr)[\s>/])[a-z!/]/i

  test('2000 seeded strings: no live HTML, no live id comment, the next block is not swallowed', () => {
    const next = idMark('real')
    const rand = rng(20261022)
    for (let n = 0; n < 2000; n++) {
      const s = Array.from(
        { length: 1 + Math.floor(rand() * 10) },
        () => PIECES[Math.floor(rand() * PIECES.length)],
      ).join('')
      for (const [name, out] of [
        ['mdProse', mdProse(s)],
        ['mdLine', mdLine(s)],
      ] as const) {
        const page = html(`${out}\n\n${next}\n`)
        const why = `${name} of ${JSON.stringify(s)} -> ${JSON.stringify(out)}`
        expect(page.replace(/<!-- parley:item real -->/, '').match(RAW), why).toBeNull()
        expect(page, why).toContain(next)
        expect(
          marksIn(`${out}\n\n${next}\n`).map((m) => m.id),
          why,
        ).toEqual(['real'])
      }
    }
  })

  test('mdText: no live HTML, and it starts no heading, list or quote at a line start', () => {
    const rand = rng(7)
    const BITS = [
      '#',
      '-',
      '+',
      '>',
      '1.',
      '2)',
      ' ',
      'a',
      '<b>',
      '*',
      '_',
      '`',
      '\\',
      '[x](y)',
      '|',
    ]
    for (let n = 0; n < 1000; n++) {
      const s = Array.from(
        { length: 1 + Math.floor(rand() * 6) },
        () => BITS[Math.floor(rand() * BITS.length)],
      ).join('')
      const page = html(mdText(s))
      const why = `${JSON.stringify(s)} -> ${JSON.stringify(mdText(s))}`
      expect(page.match(RAW), why).toBeNull()
      expect(page, why).not.toMatch(/<(h[1-6]|ul|ol|blockquote|hr)/)
      expect(page, why).not.toContain('<em>')
      expect(page, why).not.toContain('<strong>')
      expect(page, why).not.toContain('<code>')
      expect(page, why).not.toContain('<a ')
    }
  })

  test('the cases the review found', () => {
    expect(mdProse('x \\<img src=x onerror=alert(1)> y')).toBe('x \\<img src=x onerror=alert(1)> y')
    expect(html(mdProse('x \\<img src=x onerror=alert(1)> y'))).not.toContain('<img')
    expect(html(mdProse('x \\\\<img src=x>'))).not.toContain('<img')
    expect(marksIn(mdProse('\\<!-- parley:item x -->'))).toEqual([])
    expect(marksIn(mdProse('\\\\<!-- parley:item x -->'))).toEqual([])
    const tricky = 'x `` <!-- parley:item evil --> ```` z'
    expect(marksIn(mdProse(tricky))).toEqual([])
    expect(html(mdProse(tricky))).not.toContain('<!--')
    expect(mdProse('a `<kept>` b')).toBe('a `<kept>` b')
    expect(mdProse('```\n<kept>\n```')).toBe('```\n<kept>\n```')
  })

  test('a link to a script is dropped to its text; a web link stays', () => {
    expect(mdProse('see [here](javascript:alert(1)) and [docs](https://x.test)')).toBe(
      'see here and [docs](https://x.test)',
    )
  })

  test('an open fence is closed', () => {
    expect(mdProse('a\n```\ncode')).toBe('a\n```\ncode\n```')
  })

  test('_ is escaped at a word edge only; * and a leading marker always', () => {
    expect(mdText('fulfillment_status _x_ a*b')).toBe('fulfillment_status \\_x\\_ a\\*b')
    expect(mdText('- x')).toBe('\\- x')
    expect(mdText('# Head')).toBe('\\# Head')
    expect(mdText('> q')).toBe('\\> q')
    expect(mdText('1. one')).toBe('1\\. one')
    expect(mdText('+6 s')).toBe('+6 s')
    expect(mdText('12.4 s')).toBe('12.4 s')
  })
})

describe('review fixes', () => {
  const doc = () =>
    JSON.parse(readFileSync(join(EXAMPLES, 'sql/orders-design-review.json'), 'utf8')) as ParleyDoc

  test('CRLF line ends and a byte-order mark do not make an export stale', () => {
    const d = doc()
    const md = renderMarkdown(d)
    expect(checkExport(d, md.replace(/\n/g, '\r\n'))).toEqual([])
    expect(checkExport(d, '﻿' + md)).toEqual([])
    expect(checkExport(d, '﻿' + md.replace(/\n/g, '\r\n'))).toEqual([])
  })

  test('the same document in another key order has the same hashes', () => {
    const d = doc()
    const rev = (v: unknown): unknown =>
      Array.isArray(v)
        ? v.map(rev)
        : v && typeof v === 'object'
          ? Object.fromEntries(
              Object.entries(v)
                .reverse()
                .map(([k, x]) => [k, rev(x)]),
            )
          : v
    const md = renderMarkdown(d)
    expect(checkExport(rev(d) as ParleyDoc, md)).toEqual([])
    expect(renderMarkdown(rev(d) as ParleyDoc).replace(/\n/g, '')).toContain('hash:')
  })

  test('ids with a pipe, a backtick or a backslash survive a table row and a code span', () => {
    for (const id of ['a|b', 'a`b', 'a\\b', '`', '|', '\\']) {
      const mark = idMark(id)
      expect(mark).not.toMatch(/[|`\\]/)
      expect(marksIn(`| ${mark} |\n`)[0]?.id).toBe(id)
    }
    const d = {
      id: 'd',
      title: 'D',
      created: '2026-10-22',
      blocks: [
        {
          id: 'mx',
          type: 'matrix',
          rows: [
            { id: 'a|b', title: 'r' },
            { id: 'a`b', title: 'q' },
          ],
          columns: [{ id: 'c\\d', title: 'c' }],
        },
      ],
    } as unknown as ParleyDoc
    expect(checkExport(d, renderMarkdown(d))).toEqual([])
  })

  test('table cell ids are listed at the end of the block, once, not in every cell', () => {
    const d = examples.find(([f]) => f === 'process/pr-checks.json')![1]
    const md = renderMarkdown(d)
    const rows = md.split('\n').filter((l) => l.startsWith('| '))
    expect(rows.length).toBeGreaterThan(2)
    for (const l of rows) expect((l.match(/parley:item/g) ?? []).length).toBeLessThanOrEqual(1)
  })

  test('code caption keeps its inline code; rollback is code; risk and mermaid labels are plain', () => {
    expect(
      renderMarkdown(one({ id: 'c', type: 'code', code: 'x', caption: 'Run `dryRun` first' })),
    ).toContain('Run `dryRun` first')
    const ops = renderMarkdown(
      one({
        id: 'o',
        type: 'operations',
        operations: [
          {
            id: 'op1',
            kind: 'drop',
            title: 'Drop',
            detail: 'd',
            risk: 'high*',
            reversible: true,
            rollback: 'ADD COLUMN fulfillment_status;',
          },
        ],
      }),
    )
    expect(ops).toContain('Rollback: `ADD COLUMN fulfillment_status;`')
    expect(ops).toContain('risk high\\*')
    const wf = renderMarkdown(
      one({
        id: 'w',
        type: 'workflow',
        lanes: [{ id: 'l', title: 'Lane\nTwo' }],
        steps: [
          { id: 's1', title: 'Open\nA --> B', lane: 'l', summary: 's' },
          { id: 's2', title: 'End', lane: 'l', summary: 's' },
        ],
      }),
    )
    const fence = /```mermaid\n([\s\S]*?)\n```/.exec(wf)![1]!
    expect(fence).not.toMatch(/Open\n/)
    expect(fence).toContain('Open A')
  })

  test('an identifier with an underscore reads as written', () => {
    const md = renderMarkdown(
      one({
        id: 'tr',
        type: 'trace',
        steps: [{ id: 's', title: 'tracking_no', outcome: 'ok', reason: 'fulfillment_status set' }],
      }),
    )
    expect(md).toContain('tracking_no')
    expect(md).toContain('fulfillment_status set')
  })
})
