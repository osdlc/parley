/**
 * Line numbers that link to their real source: the URL builder, the `diff` and `code` blocks'
 * links, their checks, and the one link per block in the markdown export.
 */
import { describe, expect, test } from 'vitest'

import { render as renderCode } from '../src/blocks/code.ts'
import { render as renderDiff } from '../src/blocks/diff.ts'
import type { CodeBlock, DiffBlock } from '../src/blocks/types.ts'
import { checkBlock, type ParleyDoc } from '../src/lib/compose.ts'
import type { DocMeta } from '../src/lib/doc.ts'
import { renderMarkdown } from '../src/lib/markdown.ts'
import { blockTypeSchema } from '../src/lib/reference.ts'
import { isRef, sourceUrl } from '../src/lib/source-url.ts'

const GH = 'https://github.com/acme/shop'
const SHA = '9f3c2a1d4e5b6c7d8e9f0a1b2c3d4e5f67890abc'
/** sha256 of `src/a.ts`, the id GitHub gives that file's diff. */
const A_TS = '072fc23b941d05af2383888f292b78e406e0e82a4a3f8ee698113dd9bcc79e5f'
const meta = (repo?: DocMeta['repo']) =>
  ({ id: 'd', title: 'D', created: '2026-10-23', ...(repo ? { repo } : {}) }) as DocMeta
const ctx = (repo: DocMeta['repo'] | undefined = { remote: GH, commit: SHA }) => ({
  doc: meta(repo),
})

describe('sourceUrl', () => {
  test('a file at a commit, with a line or a range, its path encoded', () => {
    expect(sourceUrl(GH, { kind: 'blob', ref: SHA, path: 'src/a.ts', line: 12 })).toBe(
      `${GH}/blob/${SHA}/src/a.ts#L12`,
    )
    expect(
      sourceUrl(`${GH}.git`, { kind: 'blob', ref: 'main', path: 'a b.ts', line: 3, end: 5 }),
    ).toBe(`${GH}/blob/main/a%20b.ts#L3-L5`)
    expect(sourceUrl(`${GH}/`, { kind: 'blob', ref: 'feature/x', path: 'a.ts' })).toBe(
      `${GH}/blob/feature/x/a.ts`,
    )
  })
  test("a pull request line anchors to the sha256 of the file's path: R new, L old", () => {
    expect(sourceUrl(GH, { kind: 'pr-line', pr: 7, path: 'src/a.ts', side: 'new', line: 4 })).toBe(
      `${GH}/pull/7/files#diff-${A_TS}R4`,
    )
    expect(sourceUrl(GH, { kind: 'pr-line', pr: 7, path: 'src/a.ts', side: 'old', line: 2 })).toBe(
      `${GH}/pull/7/files#diff-${A_TS}L2`,
    )
    expect(
      sourceUrl(GH, { kind: 'pr-line', pr: 1, path: 'src/orders/ship.ts', side: 'new', line: 1 }),
    ).toContain('#diff-6911a138cfd72a40404f1174b823c7a8b3f1eeb5b865698bf21168d9434fa595R1')
  })
  test('a pull request and a comparison', () => {
    expect(sourceUrl(GH, { kind: 'pr', pr: 7 })).toBe(`${GH}/pull/7/files`)
    expect(sourceUrl(GH, { kind: 'compare', base: 'main', head: 'feature/x' })).toBe(
      `${GH}/compare/main...feature/x`,
    )
  })
  test('a host it does not know, or no remote, gives no link', () => {
    for (const remote of [
      undefined,
      'https://gitlab.com/a/b',
      'http://github.com/a/b',
      'git@github.com:a/b',
    ])
      expect(sourceUrl(remote, { kind: 'pr', pr: 1 })).toBeUndefined()
  })
  test('isRef takes a sha or a ref name, nothing that could leave the path', () => {
    for (const r of [SHA, 'main', 'v1.2.3', 'feature/notify-shipped', 'HEAD'])
      expect(isRef(r)).toBe(true)
    for (const r of [
      '',
      'main (abc123)',
      '../x',
      'a..b',
      '-x',
      '/main',
      'main/',
      'a//b',
      'x.lock',
      'a?b',
      'a#b',
      3,
    ])
      expect(isRef(r)).toBe(false)
  })
})

const DIFF = `diff --git a/src/a.ts b/src/a.ts
--- a/src/a.ts
+++ b/src/a.ts
@@ -1,3 +1,3 @@
 one
-two
+TWO
 three
`
const diff = (over: Partial<DiffBlock> = {}): DiffBlock => ({
  id: 'd',
  type: 'diff',
  diff: DIFF,
  findings: [],
  ...over,
})

describe('diff line links', () => {
  test('with `pr`, each number opens its line in the pull request, new side R, old side L', () => {
    const html = renderDiff(diff({ pr: 7 }), ctx()).left
    expect(html).toContain(`href="${GH}/pull/7/files#diff-${A_TS}R2"`)
    expect(html).toContain(`href="${GH}/pull/7/files#diff-${A_TS}L2"`)
  })
  test('without `pr`, new lines open the file at head, old lines at base', () => {
    const html = renderDiff(diff({ base: 'main', head: 'feature/x' }), ctx()).left
    expect(html).toContain(`href="${GH}/blob/feature/x/src/a.ts#L2"`)
    expect(html).toContain(`href="${GH}/blob/main/src/a.ts#L2"`)
  })
  test('no head falls back to repo.commit; no base leaves the old side plain', () => {
    const html = renderDiff(diff(), ctx()).left
    expect(html).toContain(`href="${GH}/blob/${SHA}/src/a.ts#L1"`)
    expect(html).toContain('<td class="dn">2</td>')
  })
  test('the block is one tab stop: only its first link has tabindex 0', () => {
    const html = renderDiff(diff({ pr: 7 }), ctx()).left
    expect(html.match(/noopener" tabindex="0"/g)).toHaveLength(1)
    expect(html.indexOf('noopener" tabindex="0"')).toBeLessThan(html.indexOf('tabindex="-1"'))
  })
  test('no repo, or a host it does not know: the numbers are plain', () => {
    for (const c of [{ doc: meta() }, ctx({ remote: 'https://gitlab.com/a/b', commit: SHA })]) {
      const html = renderDiff(diff({ pr: 7 }), c).left
      expect(html).not.toContain('class="ln"')
      expect(html).toContain('<td class="dn">1</td><td class="dn">1</td>')
    }
  })
})

describe('diff checks', () => {
  test('`pr` must be a positive whole number', () => {
    for (const pr of [0, -1, 1.5])
      expect(checkBlock(diff({ pr }), meta()).errors).toContain(
        'diff d: `pr` must be a pull request number',
      )
    expect(checkBlock(diff({ pr: 3 }), meta()).errors).toEqual([])
  })
  test('a `base` or `head` that is not a commit sha or ref name is an error', () => {
    expect(checkBlock(diff({ base: 'main (abc)', head: 'the PR' }), meta()).errors).toEqual([
      'diff d: `base` must be a commit sha or ref name',
      'diff d: `head` must be a commit sha or ref name',
    ])
    expect(checkBlock(diff({ base: 'main', head: SHA }), meta()).errors).toEqual([])
  })
})

const code = (over: Partial<CodeBlock> = {}): CodeBlock => ({
  id: 'c',
  type: 'code',
  language: 'ts',
  code: 'const a = 1\nconst b = 2',
  source: {
    uri: 'src/a.ts',
    range: { start: { line: 9, character: 0 }, end: { line: 11, character: 0 } },
  },
  ...over,
})

describe('code line links', () => {
  test('lines are numbered from the source range, each a link to its line at repo.commit', () => {
    const html = renderCode(code(), ctx()).left
    expect(html).toContain(
      `<a class="ex-ln ln" href="${GH}/blob/${SHA}/src/a.ts#L10" target="_blank" rel="noopener" tabindex="0">10</a>`,
    )
    expect(html).toContain(`src/a.ts#L11" target="_blank" rel="noopener" tabindex="-1">11</a>`)
  })
  test('no repo: plain numbers; no range: no numbers', () => {
    const { source: _s, ...noSource } = code()
    expect(renderCode(code(), { doc: meta() }).left).toContain('<span class="ex-ln">10</span>')
    const bare = renderCode(code({ source: { uri: 'src/a.ts' } }), ctx()).left
    expect(bare).not.toContain('ex-ln')
    expect(renderCode(noSource, ctx()).left).not.toContain('ex-ln')
  })
})

describe('code checks', () => {
  test('a listing whose line count differs from its source range warns', () => {
    expect(checkBlock(code(), meta()).warnings).toEqual([])
    expect(checkBlock(code({ code: 'a\nb\nc\n' }), meta()).warnings).toEqual([
      'code c: `code` has 3 lines but `source.range` covers 2; the line numbers follow the code',
    ])
    expect(checkBlock(code({ code: 'a\nb\n' }), meta()).warnings).toEqual([])
  })
})

describe('schema', () => {
  test('`pr` is a whole number from 1', () => {
    const props = (blockTypeSchema('diff') as { properties: Record<string, unknown> }).properties
    expect(props.pr).toMatchObject({ type: 'integer', minimum: 1 })
  })
})

describe('markdown: one link per block', () => {
  const doc = (blocks: ParleyDoc['blocks']): ParleyDoc =>
    ({ ...meta({ remote: GH, commit: SHA }), blocks }) as ParleyDoc
  test('a block with a source links its lines once, not per line', () => {
    const md = renderMarkdown(doc([code()]))
    expect(md).toContain(`Source: [\`src/a.ts:L10\`](<${GH}/blob/${SHA}/src/a.ts#L10-L11>)`)
    expect(md.match(/blob\//g)).toHaveLength(1)
  })
  test('a diff links its pull request, else its comparison', () => {
    expect(renderMarkdown(doc([diff({ pr: 7 })]))).toContain(
      `[Pull request #7](<${GH}/pull/7/files>)`,
    )
    expect(renderMarkdown(doc([diff({ base: 'main', head: 'x' })]))).toContain(
      `[Compare main...x](<${GH}/compare/main...x>)`,
    )
    expect(renderMarkdown(doc([diff({ pr: 7 })]))).not.toContain('#diff-')
  })
})
