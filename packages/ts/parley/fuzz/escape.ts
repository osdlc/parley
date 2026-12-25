/**
 * Escaping fuzzer: puts markup payloads into the example documents' strings (and, in one mode,
 * their numbers and booleans) and holds that none of it reaches the rendered page as markup.
 *
 * Every payload carries the marker `pwnx`. The page, parsed by htmlparser2, must contain no
 * element, attribute name, `class` or `style` carrying it, and no `<pwnx` inside a `<script>`
 * (that is a break-out of the inline data). A render that throws on a document `checkDoc`
 * accepts also fails.
 *
 * Each case picks an example, a mode (a suffix on each string, each string replaced, each number
 * and boolean replaced), a payload, and a subset of the leaves the mode touches. fast-check shrinks
 * a failure to the fewest leaves.
 */
import { Parser } from 'htmlparser2'
import * as fc from 'fast-check'

import { checkDoc, renderDoc } from '../src/lib/compose.ts'
import { renderMarkdown } from '../src/lib/markdown.ts'
import { assertProperty, errMsg, type Fuzzer, loadExamples, show } from './lib.ts'

const PAYLOADS = [
  `"'><pwnx onpwn=1></script><pwnx>\`\${1}--></style>`,
  `</script><pwnx onpwn=1>`,
  `" onpwn=1 x="`,
  `'><pwnx>&lt;pwnx&gt;<!--`,
]

type Mode = 'suffix' | 'replace' | 'numbers'
const MODES: Mode[] = ['suffix', 'replace', 'numbers']

/** The leaves a mode can touch, as `path → kind`. `type` strings stay, or no block would render. */
function leaves(v: any, at: string[] = [], out = new Map<string, Mode>()): Map<string, Mode> {
  if (Array.isArray(v)) v.forEach((x, i) => leaves(x, [...at, String(i)], out))
  else if (v && typeof v === 'object')
    for (const [k, x] of Object.entries(v)) leaves(x, [...at, k], out)
  else if (typeof v === 'string' && at[at.length - 1] !== 'type') out.set(at.join('\0'), 'suffix')
  else if (typeof v === 'number' || typeof v === 'boolean') out.set(at.join('\0'), 'numbers')
  return out
}

function mutate(
  v: any,
  chosen: ReadonlySet<string>,
  mode: Mode,
  payload: string,
  at: string[] = [],
): any {
  if (Array.isArray(v)) return v.map((x, i) => mutate(x, chosen, mode, payload, [...at, String(i)]))
  if (v && typeof v === 'object')
    return Object.fromEntries(
      Object.entries(v).map(([k, x]) => [k, mutate(x, chosen, mode, payload, [...at, k])]),
    )
  if (!chosen.has(at.join('\0'))) return v
  if (typeof v === 'string') return mode === 'suffix' ? v + payload : payload
  return payload
}

async function markup(html: string): Promise<string[]> {
  const found: string[] = []
  let tag = ''
  const parser = new Parser(
    {
      onopentagname(name) {
        tag = name.toLowerCase()
        if (tag.includes('pwn')) found.push(`element <${tag}>`)
      },
      onattribute(n, val) {
        if (n.includes('pwn')) found.push(`attribute ${n} on <${tag}>`)
        if (n === 'class' && /pwn|["'<>]/.test(val))
          found.push(`class="${val.slice(0, 60)}" on <${tag}>`)
        if (n === 'style' && /pwn/.test(val)) found.push(`style on <${tag}>`)
      },
    },
    // Attribute values as written, entities and all.
    { decodeEntities: false },
  )
  parser.end(html)
  for (const m of html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/g))
    if (/<\/?pwnx/.test(m[1]!)) found.push('raw <pwnx in a <script>')
  return found
}

/** The first way the mutated document leaks or breaks, or undefined. */
async function problem(doc: any): Promise<string | undefined> {
  let html: string
  try {
    html = renderDoc(doc)
  } catch (e) {
    return checkDoc(doc).length
      ? undefined
      : `render threw on a document that passes check: ${errMsg(e)}`
  }
  const leaked = [...new Set(await markup(html))]
  if (leaked.length) return `payload became markup: ${leaked.slice(0, 4).join(' | ')}`
  try {
    renderMarkdown(doc)
  } catch (e) {
    return checkDoc(doc).length
      ? undefined
      : `markdown threw on a document that passes check: ${errMsg(e)}`
  }
  return undefined
}

export const escaping: Fuzzer = {
  name: 'escape',
  about: 'markup payloads in document strings never reach the page as markup',
  runs: 400,
  quickRuns: 80,
  async run({ runs, seed }) {
    const examples = loadExamples()
    const leafPaths = examples.map((ex) => leaves(ex.doc))
    const touched = (example: number, mode: Mode) =>
      [...leafPaths[example]!]
        .filter(([, kind]) => (mode === 'numbers') === (kind === 'numbers'))
        .map(([p]) => p)
    const cases = fc
      .record({
        example: fc.nat(examples.length - 1),
        mode: fc.constantFrom(...MODES),
        payload: fc.constantFrom(...PAYLOADS),
      })
      .chain(({ example, mode, payload }) => {
        const every = touched(example, mode)
        return fc
          .subarray(every, { minLength: Math.min(1, every.length) })
          .map((chosen) => ({ example, mode, payload, chosen }))
      })
    await assertProperty(
      fc.asyncProperty(cases, async ({ example, mode, payload, chosen }) => {
        const ex = examples[example]!
        const found = await problem(mutate(ex.doc, new Set(chosen), mode, payload))
        if (!found) return
        throw new Error(
          [
            `${found}  (examples/${ex.name}, mode ${mode})`,
            `mode ${mode}; payload ${show(payload)}`,
            `in examples/${ex.name}, at:`,
            ...chosen.slice(0, 8).map((p) => `  ${p.split('\0').join('.')}`),
          ].join('\n'),
        )
      }),
      { runs, seed },
    )
  },
}
