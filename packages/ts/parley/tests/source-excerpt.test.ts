/**
 * Source excerpts: the lines behind a step's `source` read from git at the pinned commit, the
 * `verbatim` copy check, and the warning for backticked repo paths with no `source`.
 */
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { type BytesCommandRunner, spawnRunnerBytes } from '@osdlc/command-seam'
import { afterAll, beforeAll, describe, expect, test } from 'vitest'

import { checkFile } from '../src/commands/check.ts'
import { type ParleyDoc, renderDoc } from '../src/lib/compose.ts'
import { type FileAt, gitFileAt, rangeLines, verbatimMismatch } from '../src/lib/excerpt.ts'
import { excerptProblems, unlinkedPaths } from '../src/lib/source-check.ts'

const FILE = ['// one', 'export function a() {', '  return 1', '}', '', '// five'].join('\n')
const COMMIT = 'abcdef1'
const at: FileAt = (rel, commit) => (rel === 'src/a.ts' && commit === COMMIT ? FILE : undefined)
const range = (a: number, b: number) => ({
  start: { line: a, character: 0 },
  end: { line: b, character: 0 },
})

function doc(step: Record<string, unknown>, text = 'export function a() {\n  return 1\n}') {
  return {
    id: 'd',
    title: 'D',
    created: '2026-10-21',
    repo: { remote: 'https://github.com/o/r', commit: COMMIT },
    blocks: [
      {
        type: 'annotated-text',
        id: 'b',
        language: 'ts',
        text,
        steps: [
          {
            id: 's',
            title: 'T',
            anchor: { type: 'TextQuoteSelector', exact: 'return 1' },
            summary: 'x',
            detail: 'y',
            source: { uri: 'src/a.ts', range: range(1, 4) },
            ...step,
          },
        ],
      },
    ],
  } as unknown as ParleyDoc
}

describe('rangeLines', () => {
  test('counts lines as the link does: end at character 0 is exclusive', () => {
    expect(rangeLines(FILE, range(1, 4))).toEqual({ first: 2, lines: FILE.split('\n').slice(1, 4) })
  })
  test('a range on one line is one line', () => {
    expect(rangeLines(FILE, range(0, 0))?.lines).toEqual(['// one'])
  })
  test('a range past the end of the file, or a malformed one, has no lines', () => {
    expect(rangeLines(FILE, range(40, 41))).toBeUndefined()
    expect(rangeLines(FILE, undefined)).toBeUndefined()
  })
})

describe('excerpt on the page', () => {
  test('a step shows its lines, collapsed, with numbers, next to the links', () => {
    const html = renderDoc(doc({}), undefined, { fileAt: at })
    expect(html).toContain('<details class="excerpt">')
    expect(html).not.toContain('<details class="excerpt" open')
    expect(html).toContain('Lines 2-4')
    // Each line number links to its line at the pinned commit; only the first is a tab stop.
    expect(html).toContain(
      `<a class="ex-ln ln" href="https://github.com/o/r/blob/${COMMIT}/src/a.ts#L2" target="_blank" rel="noopener" tabindex="0">2</a>`,
    )
    expect(html).toContain(`/src/a.ts#L3" target="_blank" rel="noopener" tabindex="-1">3</a>`)
    expect(html).toContain('<span class="tk-kw">export</span>')
    expect(html.indexOf('class="src-gh"')).toBeLessThan(html.indexOf('class="excerpt"'))
  })
  test('with no reader, no repo, no file or a bad range: the links only', () => {
    expect(renderDoc(doc({}))).not.toContain('class="excerpt"')
    expect(
      renderDoc({ ...doc({}), repo: undefined } as unknown as ParleyDoc, undefined, { fileAt: at }),
    ).not.toContain('class="excerpt"')
    expect(
      renderDoc(doc({ source: { uri: 'src/none.ts', range: range(1, 2) } }), undefined, {
        fileAt: at,
      }),
    ).not.toContain('class="excerpt"')
    expect(
      renderDoc(doc({ source: { uri: 'src/a.ts' } }), undefined, { fileAt: at }),
    ).not.toContain('class="excerpt"')
  })
  test('a long range is cut and says how many lines remain', () => {
    const long = Array.from({ length: 300 }, (_, i) => `l${i}`).join('\n')
    const html = renderDoc(doc({ source: { uri: 'src/a.ts', range: range(0, 300) } }), undefined, {
      fileAt: () => long,
    })
    expect(html).toContain('(300 lines)')
    expect(html).toContain('180 more lines in the file')
  })
  test('code in the file is escaped', () => {
    const html = renderDoc(doc({}), undefined, {
      fileAt: () => '&\n<script>alert(1)</script>\n&\n&',
    })
    expect(html).not.toContain('<script>alert(1)</script>')
    expect(html).toContain('&lt;')
    expect(html).toContain('alert')
  })
})

describe('verbatim', () => {
  const read = (step = {}, text?: string) => excerptProblems(doc(step, text), at)
  test('no problem when the copy matches, ignoring indent and trailing space', () => {
    const copy = 'export function a() {  \n  return 1\n}'
    expect(
      read(
        { verbatim: true, anchor: { type: 'TextPositionSelector', start: 0, end: copy.length } },
        copy,
      ),
    ).toEqual({ errors: [], warnings: [] })
    const indented = '    export function a() {\n      return 1\n    }'
    expect(
      read(
        {
          verbatim: true,
          anchor: { type: 'TextPositionSelector', start: 0, end: indented.length },
        },
        indented,
      ).errors,
    ).toEqual([])
  })
  test('a paraphrase or an edited line is an error naming the line', () => {
    const copy = 'export function a() {\n  return 2\n}'
    const r = read(
      { verbatim: true, anchor: { type: 'TextPositionSelector', start: 0, end: copy.length } },
      copy,
    )
    expect(r.errors).toHaveLength(1)
    expect(r.errors[0]).toContain('line 2 of the copy is "  return 2", the file has "  return 1"')
  })
  test('a missing last line is an error', () => {
    const copy = 'export function a() {\n  return 1'
    const r = read(
      { verbatim: true, anchor: { type: 'TextPositionSelector', start: 0, end: copy.length } },
      copy,
    )
    expect(r.errors[0]).toContain('the file has "}"')
  })
  test('a step not marked verbatim is not compared', () => {
    expect(read({ anchor: { type: 'TextQuoteSelector', exact: 'return 1' } }).errors).toEqual([])
  })
  test('an unreadable file or commit warns and does not fail', () => {
    const r = excerptProblems(doc({ verbatim: true }), () => undefined)
    expect(r.errors).toEqual([])
    expect(r.warnings.join('\n')).toContain('cannot be compared')
    expect(r.warnings.join('\n')).toContain('the page shows the links only')
  })
  test('without repo.commit nothing is read', () => {
    expect(excerptProblems({ ...doc({ verbatim: true }), repo: undefined }, at)).toEqual({
      errors: [],
      warnings: [],
    })
  })
  test('verbatim needs one repo path with a range', () => {
    const f = (source: unknown) => checkFileText(doc({ verbatim: true, source }))
    expect(f(undefined)).toContain('`verbatim` needs `source`')
    expect(f([{ uri: 'src/a.ts', range: range(1, 2) }])).toContain('`verbatim` needs `source`')
    expect(f({ uri: 'src/a.ts' })).toContain('`verbatim` needs `source`')
  })
  test('verbatimMismatch', () => {
    expect(verbatimMismatch('\n  a\n    b\n\n', ['a', '  b'])).toBeNull()
    expect(verbatimMismatch('a', ['a', 'b'])).toContain('nothing')
  })
})

import { checkDoc } from '../src/lib/compose.ts'
function checkFileText(d: ParleyDoc): string {
  return checkDoc(d).join('\n')
}

describe('unlinkedPaths', () => {
  const exists = (rel: string) => ['src/a.ts', 'README.md', 'docs/x.md'].includes(rel)
  const prose = (text: string, extra: Record<string, unknown> = {}) =>
    ({
      id: 'd',
      title: 'D',
      created: 'x',
      blocks: [{ type: 'prose', id: 'p', text }],
      ...extra,
    }) as unknown as ParleyDoc
  test('warns once for a backticked repo file with no source', () => {
    const w = unlinkedPaths(prose('See `src/a.ts` and `src/a.ts:12-14` and `README.md`.'), exists)
    expect(w).toHaveLength(1)
    expect(w[0]).toContain('`src/a.ts`')
    expect(w[0]).toContain('block p')
  })
  test('skips a bare file name with no folder', () => {
    expect(unlinkedPaths(prose('`README.md` and `package.json`'), exists)).toEqual([])
  })
  test('prints five, then a count', () => {
    const many = (n: number) => Array.from({ length: n }, (_, i) => `\`src/f${i}.ts\``).join(' ')
    const w = unlinkedPaths(prose(many(8)), () => true)
    expect(w).toHaveLength(6)
    expect(w[5]).toBe('and 3 more repo paths are named with no `source`')
  })
  test('stays quiet for a path some source points at', () => {
    const d = prose('See `src/a.ts`.')
    ;(d.blocks[0] as unknown as Record<string, unknown>).source = { uri: 'src/a.ts' }
    expect(unlinkedPaths(d, exists)).toEqual([])
  })
  test('stays quiet for URLs, unknown files, plain words and numbers', () => {
    expect(
      unlinkedPaths(
        prose('`https://github.com/o/r/blob/x/src/a.ts` `src/none.ts` `a/b` `v1.2` `foo`'),
        exists,
      ),
    ).toEqual([])
  })
  test('does not scan code, diff and code-flow blocks or annotated-text code', () => {
    const d = {
      id: 'd',
      title: 'D',
      created: 'x',
      blocks: [
        { type: 'code', id: 'c', code: '`src/a.ts`' },
        { type: 'diff', id: 'f', files: [{ path: 'x', hunks: '`src/a.ts`' }] },
        { type: 'code-flow', id: 'g', steps: [{ id: 'h', code: '`src/a.ts`' }] },
        { type: 'annotated-text', id: 'a', text: '`src/a.ts`', steps: [] },
      ],
    } as unknown as ParleyDoc
    expect(unlinkedPaths(d, exists)).toEqual([])
  })
})

describe('unreadable sources', () => {
  const many = () => {
    const d = doc({})
    const b = d.blocks[0] as unknown as { steps: Record<string, unknown>[]; source: unknown }
    b.source = { uri: 'src/own.ts', range: range(0, 2) }
    b.steps = Array.from({ length: 4 }, (_, i) => ({
      ...b.steps[0]!,
      id: `s${i}`,
      source: { uri: 'src/a.ts', range: range(i, i + 1) },
    }))
    return d
  }
  test('one warning per file and commit with a count; a block-level source is not read', () => {
    const w = excerptProblems(many(), () => undefined).warnings
    expect(w).toEqual([
      'cannot read the lines of src/a.ts at commit abcdef1 (4 sources); the page shows the links only',
    ])
  })
  test('one warning for the commit when the checkout does not have it', () => {
    const read: FileAt = () => undefined
    read.commitKnown = () => false
    const w = excerptProblems(many(), read).warnings
    expect(w).toHaveLength(1)
    expect(w[0]).toContain('commit abcdef1 is not in this checkout, so 4 sources cannot be read')
  })
})

describe('against a real repository', () => {
  let root = ''
  let commit = ''
  beforeAll(() => {
    root = mkdtempSync(join(tmpdir(), 'parley-excerpt-'))
    const git = (...a: string[]) => execFileSync('git', ['-C', root, ...a], { encoding: 'utf8' })
    git('init', '-q')
    mkdirSync(join(root, 'src'))
    writeFileSync(join(root, 'src/a.ts'), FILE)
    git('add', 'src/a.ts')
    git('-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-q', '-m', 'x')
    commit = git('rev-parse', 'HEAD').trim()
    // The working tree moves on; the excerpt must stay at the commit.
    writeFileSync(join(root, 'src/a.ts'), 'changed\n')
  })
  afterAll(() => rmSync(root, { recursive: true, force: true }))

  test('reads the file at the commit, not the working tree', () => {
    expect(gitFileAt(root)('src/a.ts', commit)).toBe(FILE)
  })
  test('a missing file, an unknown commit and a non-hex commit give undefined', () => {
    const read = gitFileAt(root)
    expect(read('src/none.ts', commit)).toBeUndefined()
    expect(read('src/a.ts', 'deadbee')).toBeUndefined()
    expect(read('src/a.ts', '--help')).toBeUndefined()
  })
  test('a folder path gives nothing, not a tree listing', () => {
    expect(gitFileAt(root)('src', commit)).toBeUndefined()
  })
  test('a failed read is retried after its expiry; a read that worked is kept', () => {
    const real = spawnRunnerBytes('git')
    let calls = 0
    const counting: BytesCommandRunner = {
      run: (argv, opts) => (calls++, real.run(argv, opts)),
    }
    const read = gitFileAt(root, counting, 0)
    expect(read('src/late.ts', commit)).toBeUndefined()
    writeFileSync(join(root, 'src/late.ts'), 'late\n')
    const git = (...a: string[]) => execFileSync('git', ['-C', root, ...a], { encoding: 'utf8' })
    git('add', 'src/late.ts')
    git('-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-q', '-m', 'late')
    const later = git('rev-parse', 'HEAD').trim()
    expect(read('src/late.ts', later)).toBe('late\n')
    const before = calls
    expect(read('src/late.ts', later)).toBe('late\n')
    expect(calls).toBe(before)
    // A failure inside its expiry is not retried.
    const slow = gitFileAt(root, counting, 60_000)
    slow('src/none.ts', commit)
    const n = calls
    slow('src/none.ts', commit)
    expect(calls).toBe(n)
  })
  test('prefetch reads many files, a folder and a missing path in one git process', () => {
    const real = spawnRunnerBytes('git')
    let calls = 0
    const counting: BytesCommandRunner = {
      run: (argv, opts) => (calls++, real.run(argv, opts)),
    }
    const read = gitFileAt(root, counting)
    read.prefetch!(commit, ['src', 'src/none.ts', 'src/a.ts', 'src/a.ts'])
    expect(calls).toBe(1)
    expect(read('src/a.ts', commit)).toBe(FILE)
    expect(read('src', commit)).toBeUndefined()
    expect(read('src/none.ts', commit)).toBeUndefined()
    expect(calls).toBe(1)
  })
  test('a render reads all its files with one git process', () => {
    const real = spawnRunnerBytes('git')
    let calls = 0
    const counting: BytesCommandRunner = {
      run: (argv, opts) => (calls++, real.run(argv, opts)),
    }
    const d = doc({})
    ;(d as unknown as { repo: unknown }).repo = { remote: 'https://github.com/o/r', commit }
    const b = d.blocks[0] as unknown as { steps: Record<string, unknown>[] }
    b.steps = Array.from({ length: 5 }, (_, i) => ({
      ...b.steps[0]!,
      id: `s${i}`,
      source: { uri: 'src/a.ts', range: range(i, i + 1) },
    }))
    const html = renderDoc(d, undefined, { fileAt: gitFileAt(root, counting) })
    expect(html.match(/class="excerpt"/g)).toHaveLength(5)
    expect(calls).toBe(1)
  })
  test('a folder that is not a repository gives undefined', () => {
    expect(gitFileAt(tmpdir())('src/a.ts', commit)).toBeUndefined()
  })
  test('parley check reports a mismatch and warns about the unlinked path', () => {
    const d = doc(
      { verbatim: true, anchor: { type: 'TextQuoteSelector', exact: 'return 1' } },
      'return 1',
    )
    ;(d as unknown as { repo: unknown }).repo = { remote: 'https://github.com/o/r', commit }
    ;(d.blocks[0] as unknown as { steps: { source: unknown }[] }).steps[0]!.source = {
      uri: 'src/a.ts',
      range: range(1, 4),
    }
    d.id = 'real'
    writeFileSync(join(root, 'real.json'), JSON.stringify(d))
    const r = checkFile(join(root, 'real.json'))
    expect(r.errors.join('\n')).toContain('marked `verbatim` but differs from src/a.ts')
  })
})
