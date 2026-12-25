/**
 * The parley `diff` block: the unified-diff parser, the checker's anchoring rules, and a render
 * smoke test.
 */
import { describe, expect, test } from 'vitest'

import { markdown, render } from '../src/blocks/diff.ts'
import type { DiffBlock } from '../src/blocks/types.ts'
import { checkBlock } from '../src/lib/compose.ts'
import { lineInHunk, parseUnifiedDiff, unquote } from '../src/lib/unified-diff.ts'
import { noIds } from './md-ids.ts'

const MODIFIED = `diff --git a/src/a.ts b/src/a.ts
index 1..2 100644
--- a/src/a.ts
+++ b/src/a.ts
@@ -1,4 +1,5 @@ function head
 one
-two
+TWO
+two and a half
 three
 four
@@ -20,2 +21,2 @@
 twenty
-old
+new
`

/** A diff block's errors as `check` reports them: its shape, then its own checks. */
const check = (b: DiffBlock) => checkBlock(b).errors

const wrap = (diff: string, findings: DiffBlock['findings'] = []): DiffBlock => ({
  id: 'd',
  type: 'diff',
  diff,
  findings,
})
const finding = (over: Record<string, unknown>) => ({
  id: 'f1',
  title: 'T',
  summary: 'S',
  file: 'src/a.ts',
  line: 2,
  ...over,
})

describe('parseUnifiedDiff', () => {
  test('modified file: hunks, function context, line numbers', () => {
    const [f] = parseUnifiedDiff(MODIFIED)
    expect(f!.status).toBe('modified')
    expect(f!.hunks).toHaveLength(2)
    const h = f!.hunks[0]!
    expect(h.header).toBe('@@ -1,4 +1,5 @@ function head')
    expect([h.oldStart, h.oldLines, h.newStart, h.newLines]).toEqual([1, 4, 1, 5])
    expect(h.lines.map((l) => [l.kind, l.oldNo, l.newNo])).toEqual([
      ['ctx', 1, 1],
      ['del', 2, undefined],
      ['add', undefined, 2],
      ['add', undefined, 3],
      ['ctx', 3, 4],
      ['ctx', 4, 5],
    ])
    expect(f!.hunks[1]!.lines.at(-1)).toMatchObject({ kind: 'add', newNo: 22, text: 'new' })
  })

  test('added and deleted files', () => {
    const files = parseUnifiedDiff(
      'diff --git a/n.ts b/n.ts\nnew file mode 100644\n--- /dev/null\n+++ b/n.ts\n@@ -0,0 +1,2 @@\n+a\n+b\n' +
        'diff --git a/o.ts b/o.ts\ndeleted file mode 100644\n--- a/o.ts\n+++ /dev/null\n@@ -1,2 +0,0 @@\n-a\n-b\n',
    )
    expect(files.map((f) => [f.status, f.oldPath, f.newPath])).toEqual([
      ['added', '', 'n.ts'],
      ['deleted', 'o.ts', ''],
    ])
    expect(files[1]!.hunks[0]!.lines.map((l) => l.oldNo)).toEqual([1, 2])
  })

  test('rename with and without hunks', () => {
    const [f] = parseUnifiedDiff(
      'diff --git a/x.md b/y/x.md\nsimilarity index 90%\nrename from x.md\nrename to y/x.md\n--- a/x.md\n+++ b/y/x.md\n@@ -1 +1 @@\n-a\n+b\n',
    )
    expect([f!.status, f!.oldPath, f!.newPath]).toEqual(['renamed', 'x.md', 'y/x.md'])
    const [pure] = parseUnifiedDiff(
      'diff --git a/x.md b/z.md\nsimilarity index 100%\nrename from x.md\nrename to z.md\n',
    )
    expect([pure!.status, pure!.hunks.length]).toEqual(['renamed', 0])
  })

  test('binary files', () => {
    const [f] = parseUnifiedDiff(
      'diff --git a/i.png b/i.png\nindex 1..2 100644\nBinary files a/i.png and b/i.png differ\n',
    )
    expect(f).toMatchObject({ binary: true, newPath: 'i.png', hunks: [] })
  })

  test('no-newline marker is a meta line and takes no number', () => {
    const [f] = parseUnifiedDiff(
      'diff --git a/a b/a\n--- a/a\n+++ b/a\n@@ -1 +1 @@\n-x\n\\ No newline at end of file\n+y\n\\ No newline at end of file\n',
    )
    expect(f!.hunks[0]!.lines.map((l) => l.kind)).toEqual(['del', 'meta', 'add', 'meta'])
    expect(f!.hunks[0]!.lines[2]).toMatchObject({ newNo: 1 })
  })

  test('omitted counts mean one', () => {
    const [f] = parseUnifiedDiff('--- a/a\n+++ b/a\n@@ -3 +3 @@\n-x\n+y\n')
    const h = f!.hunks[0]!
    expect([h.oldLines, h.newLines]).toEqual([1, 1])
    expect(h.lines.map((l) => l.oldNo ?? l.newNo)).toEqual([3, 3])
  })

  test('CRLF input and a plain diff with no git header', () => {
    const files = parseUnifiedDiff(
      '--- a/a.ts\r\n+++ b/a.ts\r\n@@ -1,2 +1,2 @@\r\n k\r\n-x\r\n+y\r\n',
    )
    expect(files).toHaveLength(1)
    expect(files[0]!.hunks[0]!.lines.map((l) => l.text)).toEqual(['k', 'x', 'y'])
  })

  test('two files in a plain diff', () => {
    const files = parseUnifiedDiff(
      '--- a/a\n+++ b/a\n@@ -1 +1 @@\n-x\n+y\n--- a/b\n+++ b/b\n@@ -1 +1 @@\n-x\n+y\n',
    )
    expect(files.map((f) => f.newPath)).toEqual(['a', 'b'])
  })

  test('lineInHunk', () => {
    const [f] = parseUnifiedDiff(MODIFIED)
    expect(lineInHunk(f!, 'new', 3)).toBe(0)
    expect(lineInHunk(f!, 'new', 22)).toBe(1)
    expect(lineInHunk(f!, 'old', 2)).toBe(0)
    expect(lineInHunk(f!, 'new', 10)).toBe(-1)
  })
})

describe('check', () => {
  const run = (...fs: Record<string, unknown>[]) =>
    check(wrap(MODIFIED, fs.map(finding) as DiffBlock['findings']))

  test('a diff with no findings is valid; an empty or file-less diff is not', () => {
    expect(check(wrap(MODIFIED))).toEqual([])
    expect(check(wrap(''))[0]).toContain('`diff` is required')
    expect(check(wrap('hello'))[0]).toContain('no files')
  })

  test('valid anchors', () => {
    expect(
      run({ line: 3 }, { id: 'f2', line: 2, endLine: 5 }, { id: 'f3', side: 'old', line: 2 }),
    ).toEqual([])
  })

  test('unknown file', () => {
    expect(run({ file: 'nope.ts' })[0]).toContain(
      'diff d.findings[0] (id f1): `file` "nope.ts" is not in the diff',
    )
  })

  test('line outside every hunk names the ranges', () => {
    const [e] = run({ line: 10 })
    expect(e).toContain('not in any hunk of src/a.ts')
    expect(e).toContain('1-5, 21-22')
  })

  test('range spanning two hunks', () => {
    expect(run({ line: 5, endLine: 21 })[0]).toContain('spans hunks 1 and 2')
  })

  test('a gap inside one hunk and the wrong side', () => {
    // New line 2 exists; old line 5 does not (the first hunk's old side ends at 4).
    expect(run({ side: 'old', line: 5 })[0]).toContain('old')
    expect(run({ line: 1, endLine: 0 })[0]).toContain('endLine')
  })

  test('shape errors', () => {
    expect(run({ line: 0 })[0]).toContain('`line` must be a positive whole number')
    expect(run({ side: 'left' })[0]).toContain('`side` must be new or old')
    expect(run({ title: '' })[0]).toContain('`title` is required')
  })

  test('binary file is an error', () => {
    const d = 'diff --git a/i.png b/i.png\nBinary files a/i.png and b/i.png differ\n'
    expect(check(wrap(d, [finding({ file: 'i.png' })] as DiffBlock['findings']))[0]).toContain(
      'binary',
    )
  })

  test('deleted file is addressed by its old path', () => {
    const d =
      'diff --git a/o.ts b/o.ts\ndeleted file mode 100644\n--- a/o.ts\n+++ /dev/null\n@@ -1,2 +0,0 @@\n-a\n-b\n'
    expect(
      check(wrap(d, [finding({ file: 'o.ts', side: 'old', line: 2 })] as DiffBlock['findings'])),
    ).toEqual([])
  })

  test('severities map values are validated', () => {
    const b = { ...wrap(MODIFIED), severities: { odd: 'purple' } } as unknown as DiffBlock
    expect(check(b)[0]).toContain('`severities.odd` must be')
  })
})

describe('render', () => {
  const b = wrap(MODIFIED.replace('+TWO', '+<script>alert(1)</script>'), [
    finding({ id: 'f1', title: '<b>bad</b>', line: 2, severity: 'violation' }),
    finding({ id: 'f2', line: 22, severity: 'nit', suggestion: 'x < y' }),
  ] as DiffBlock['findings'])

  test('badges select their finding, sections are numbered, and nothing is unescaped', () => {
    const out = render(b)
    expect(out.left).toContain('data-select="f1"')
    expect(out.left).toContain('data-select="f2"')
    expect(out.left).not.toContain('<script>')
    expect(out.left).toContain('&lt;script&gt;')
    expect(out.sections.map((s) => s.id)).toEqual(['f1', 'f2'])
    expect(out.sections[0]!.html).toContain('&lt;b&gt;bad&lt;/b&gt;')
    expect(out.sections[0]!.html).toContain('tone-bad')
    expect(out.sections[1]!.html).toContain('tone-skip')
    expect(out.sections[1]!.source).toMatchObject({
      uri: 'src/a.ts',
      range: { start: { line: 21 } },
    })
    expect(out.sections.map((s) => s.html).join('')).not.toContain('<script>')
  })

  test('a range gets one badge on its first line and a highlight on every line', () => {
    const out = render(wrap(MODIFIED, [finding({ line: 2, endLine: 4 })] as DiffBlock['findings']))
    expect(out.left.match(/data-select="f1"/g)).toHaveLength(1)
    expect(out.left.match(/class="dr [a-z]+ hit"/g)).toHaveLength(3)
  })

  test('an old-side finding badges the deleted line, not the added one beside it', () => {
    const out = render(wrap(MODIFIED, [finding({ side: 'old', line: 2 })] as DiffBlock['findings']))
    expect(out.left).toMatch(/<tr class="dr del hit">[^]*?data-select="f1"/)
    expect(out.left.match(/data-select="f1"/g)).toHaveLength(1)
  })

  test('an old-side finding has no source', () => {
    const out = render(wrap(MODIFIED, [finding({ side: 'old', line: 2 })] as DiffBlock['findings']))
    expect(out.sections[0]!.source).toBeUndefined()
    expect(out.sections[0]!.html).toContain('(old)')
  })

  test('markdown lists findings then fences the diff', () => {
    const md = noIds(markdown(b))
    expect(md).toContain('1. **\\<b\\>bad\\</b\\>** · violation · `src/a.ts:2`')
    expect(md).toContain('```diff')
  })
})

describe('review fixes', () => {
  const OVER = `diff --git a/a.ts b/a.ts
--- a/a.ts
+++ b/a.ts
@@ -1,5 +1,5 @@
 one
-two
+TWO
diff --git a/b.ts b/b.ts
--- a/b.ts
+++ b/b.ts
@@ -1 +1 @@
-x
+y
`

  test('a hunk that overcounts ends at the next file, and check names it', () => {
    const files = parseUnifiedDiff(OVER)
    expect(files.map((f) => f.newPath)).toEqual(['a.ts', 'b.ts'])
    expect(files[0]!.hunks[0]!.lines).toHaveLength(3)
    expect(files[0]!.problems[0]).toContain('short of its header')
    expect(files[1]!.hunks[0]!.lines.map((l) => l.kind)).toEqual(['del', 'add'])
    const errors = check(wrap(OVER, [finding({ file: 'b.ts', line: 1 })] as DiffBlock['findings']))
    expect(errors).toHaveLength(1)
    expect(errors[0]).toContain('a.ts: hunk @@ -1,5 +1,5 @@ ends 3 old and 3 new lines short')
  })

  test('a hunk that overcounts at the end of input, or undercounts, is a problem', () => {
    expect(parseUnifiedDiff(OVER.split('diff --git a/b.ts')[0]!)[0]!.problems).toHaveLength(1)
    const under = parseUnifiedDiff('--- a/a.ts\n+++ b/a.ts\n@@ -1 +1 @@\n-x\n+y\n+z\n')
    expect(under[0]!.hunks[0]!.lines).toHaveLength(2)
    expect(under[0]!.problems[0]).toContain('outside its counts')
  })

  test('quoted paths decode C escapes and UTF-8 octal bytes', () => {
    expect(unquote('"caf\\303\\251 x.txt"')).toBe('café x.txt')
    expect(unquote('"a\\"b\\\\c\\td"')).toBe('a"b\\c\td')
    expect(unquote('plain.txt')).toBe('plain.txt')
    const diff = `diff --git "a/caf\\303\\251.txt" "b/caf\\303\\251.txt"
--- "a/caf\\303\\251.txt"
+++ "b/caf\\303\\251.txt"
@@ -1 +1 @@
-a
+b
`
    expect(parseUnifiedDiff(diff)[0]!.newPath).toBe('café.txt')
    expect(
      check(wrap(diff, [finding({ file: 'café.txt', line: 1 })] as DiffBlock['findings'])),
    ).toEqual([])
  })

  test('a severity named like an Object.prototype key is not looked up on the prototype', () => {
    const b = {
      ...wrap(MODIFIED, [finding({ severity: 'toString' })] as DiffBlock['findings']),
      severities: { nit: 'skip' as const },
    }
    expect(render(b).sections[0]!.html).toContain('tone-skip')
  })

  test('a mode change and an added binary parse without hunks', () => {
    const files = parseUnifiedDiff(`diff --git a/run.sh b/run.sh
old mode 100644
new mode 100755
diff --git a/logo.png b/logo.png
new file mode 100644
index 0000000..1234567
Binary files /dev/null and b/logo.png differ
`)
    expect(files.map((f) => [f.newPath, f.status, f.binary, f.hunks.length])).toEqual([
      ['run.sh', 'modified', false, 0],
      ['logo.png', 'added', true, 0],
    ])
  })

  test('< in diff text and in a suggestion is escaped on the page', () => {
    const diff = MODIFIED.replace('+TWO', '+if (a < b && c > d) {}')
    const out = render(
      wrap(diff, [finding({ line: 2, suggestion: 'if (a <b>) {}' })] as DiffBlock['findings']),
    )
    const html = out.left + out.sections[0]!.html
    expect(html).not.toContain('<b>')
    expect(html).toContain('&lt;')
  })

  test('old and new sides are highlighted apart: an unclosed comment on one side stays there', () => {
    const diff = `--- a/a.ts\n+++ b/a.ts\n@@ -1,2 +1,2 @@\n-/* old\n+const x = 1\n keep()\n`
    const out = render(wrap(diff))
    expect(out.left).toMatch(/<tr class="dr add">[^]*?tk-kw/)
  })
})
