/**
 * The parley markdown envelope: every rendered document opens on OKF frontmatter, and the
 * title survives the round trip through a YAML parser even when it holds YAML-hostile characters.
 */
import { describe, expect, test } from 'vitest'
import { parse } from 'yaml'

import { codeSpan, fence, loc, renderMarkdown } from '../src/lib/markdown.ts'

const TITLE = 'A: "b"\nc'

describe('parley markdown frontmatter', () => {
  test('opens with an OKF type and parses back to the exact title', () => {
    const out = renderMarkdown({
      id: 'quoted',
      title: TITLE,
      created: '2026-10-09',
      blocks: [{ type: 'prose', id: 'p', text: 'Hello.' }],
    } as Parameters<typeof renderMarkdown>[0])

    expect(out.startsWith('---\ntype: canvas\n')).toBe(true)
    const match = /^---\n([\s\S]*?)\n---\n([\s\S]*)$/.exec(out)
    const block = match?.[1]
    const body = match?.[2]
    const fm = parse(block ?? '') as Record<string, string>
    expect(fm).toEqual({
      type: 'canvas',
      id: 'quoted',
      title: TITLE,
      created: '2026-10-09',
      hash: expect.stringMatching(/^sha256:[0-9a-f]{16}$/),
    })
    // The heading is one line, so the newline in the title becomes a space.
    expect(body?.startsWith('# A: "b" c')).toBe(true)
  })

  test('omits created when the document has none', () => {
    const out = renderMarkdown({
      id: 'undated',
      title: 'Undated',
      created: '',
      blocks: [{ type: 'prose', id: 'p', text: 'Hello.' }],
    } as Parameters<typeof renderMarkdown>[0])

    const block = /^---\n([\s\S]*?)\n---\n/.exec(out)?.[1]
    expect(block).not.toContain('created')
    expect(parse(block ?? '')).toMatchObject({ type: 'canvas', id: 'undated', title: 'Undated' })
  })
})

type Doc = Parameters<typeof renderMarkdown>[0]
const one = (block: unknown): Doc =>
  ({ id: 'd', title: 'D', created: '2026-10-17', blocks: [block] }) as Doc

/** The body of every fence in `md` that opens with `lang`. */
function fences(md: string, lang = ''): string[] {
  return [...md.matchAll(/^(`{3,})(\S*)\n([\s\S]*?)\n\1$/gm)]
    .filter((m) => m[2] === lang)
    .map((m) => m[3]!)
}

describe('markdown export', () => {
  test('a fence is one backtick longer than the longest run in its content', () => {
    expect(fence('a')).toBe('```\na\n```')
    expect(fence('a ```` b')).toBe('`````\na ```` b\n`````')
  })

  test('content with four backticks round-trips', () => {
    const text = 'SELECT 1 -- ```` and ``` inside\n````\nend'
    const md = renderMarkdown(
      one({
        type: 'annotated-text',
        id: 'q',
        text,
        steps: [
          {
            id: 's',
            title: 'Select',
            anchor: { type: 'TextQuoteSelector', exact: 'SELECT' },
            summary: 'One',
            detail: 'One row.',
          },
        ],
      }),
    )
    expect(fences(md, 'sql').concat(fences(md))).toContain(text)
  })

  test('workflow mermaid gives step ids end, a.b and a-b three distinct nodes', () => {
    const md = renderMarkdown(
      one({
        type: 'workflow',
        id: 'wf',
        lanes: [{ id: 'end', title: 'Lane ] one' }],
        steps: [
          { id: 'end', title: 'Start; then #1', lane: 'end', summary: 's' },
          { id: 'a.b', title: 'Two', lane: 'end', summary: 's' },
          { id: 'a-b', title: 'Three', lane: 'end', summary: 's', kind: 'end' },
        ],
      }),
    )
    const [mm] = fences(md, 'mermaid')
    expect(mm).toBeDefined()
    const nodes = [...mm!.matchAll(/^ {2}(\w+)[[({]/gm)].map((m) => m[1])
    expect(nodes).toEqual(['n0', 'n1', 'n2'])
    expect(mm).toContain('n0 --> n1')
    expect(mm).toContain('n1 --> n2')
    expect(mm).toContain('subgraph l0 [Lane #93; one]')
    expect(mm).toContain('Start#59; then #35;1')
    // No line opens a node or subgraph with a reserved word.
    expect(mm).not.toMatch(/^\s+end\b(?!$)/m)
  })

  test('code-flow mermaid escapes a ; so a message stays one line', () => {
    const md = renderMarkdown(
      one({
        type: 'code-flow',
        id: 'cf',
        steps: [
          { id: 'c1', title: 'parse; validate', symbol: 'end', summary: 's' },
          { id: 'c2', title: 'save', symbol: 'a.b', summary: 's' },
          { id: 'c3', title: 'emit', symbol: 'a-b', summary: 's' },
        ],
      }),
    )
    const [mm] = fences(md, 'mermaid')
    expect(mm).toContain('participant p1 as end')
    expect(mm).toContain('participant p2 as a.b')
    expect(mm).toContain('participant p3 as a-b')
    expect(mm).toContain('1. parse#59; validate')
    expect(mm!.replace(/#\w+;/g, '')).not.toContain(';')
    // mermaid is not a dependency here, so nothing parses this; the ids are checked instead. Every
    // participant id is p<n>, never a word such as `end`, whatever the symbol's name.
    const ids = [...mm!.matchAll(/^ {2}participant (\S+) as /gm)].map((m) => m[1])
    expect(ids).toEqual(['p0', 'p1', 'p2', 'p3'])
  })
})

describe('source locations in markdown', () => {
  const at = (line: number) => ({ start: { line, character: 0 }, end: { line, character: 0 } })
  test('a repo path prints as itself; any other path only its file name', () => {
    expect(loc({ uri: 'src/a.ts', range: at(4) })).toBe('`src/a.ts:L5`')
    expect(loc({ uri: '/Users/me/r/src/a.ts', range: at(4) })).toBe('`a.ts:L5`')
    expect(loc({ uri: 'file:///Users/me/r/b.ts' })).toBe('`b.ts`')
    expect(loc({ uri: 'C:\\Users\\me\\c.ts' })).toBe('`c.ts`')
    expect(loc([{ uri: '~/r/d.ts' }, { uri: '/' }])).toBe('`d.ts`')
  })
  test('a file:// name prints decoded, as the page shows it', () => {
    expect(loc({ uri: 'file:///x/a%20b.ts' })).toBe('`a b.ts`')
  })
  test('a line break in a name stays inside the code span', () => {
    expect(loc({ uri: '/x/a\n\n# H.ts', range: at(2) })).toBe('`a  # H.ts:L3`')
  })
  test('leading and trailing spaces survive CommonMark stripping', () => {
    expect(codeSpan(' a ')).toBe('`  a  `')
    expect(codeSpan(' a')).toBe('`  a `')
    expect(codeSpan('a')).toBe('`a`')
    expect(codeSpan('  ')).toBe('`  `')
  })
  test('a backtick in the path cannot close the code span', () => {
    expect(loc({ uri: 'src/a`b.ts' })).toBe('``src/a`b.ts``')
    expect(loc({ uri: '/x/``y' })).toBe('``` ``y ```')
    expect(codeSpan('a`')).toBe('`` a` ``')
  })
})
