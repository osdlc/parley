/**
 * The `parley check` passes that read the repository for `source`: a step's pasted copy against
 * the file (`verbatim`), sources that cannot be read at the pinned commit, and backticked repo
 * paths in prose that have no `source`. Each takes what it reads as an argument, so tests need no
 * git checkout.
 */
import { resolveSelector, verbatimSource } from '../blocks/annotated-text.ts'
import type { Source } from './doc.ts'
import { repoPath } from './doc.ts'
import { type FileAt, nestedSources, rangeLines, verbatimMismatch } from './excerpt.ts'
import { isObject } from './guard.ts'

interface Loose {
  [key: string]: unknown
}

/** Every `source` in the document, with where it sits, for any block or item that carries one. */
function sourcesIn(v: unknown, at: string, out: { src: Source; at: string }[] = []) {
  if (Array.isArray(v)) v.forEach((x, i) => sourcesIn(x, `${at}[${i}]`, out))
  else if (isObject(v)) {
    const s = (v as Loose).source
    for (const src of Array.isArray(s) ? s : s ? [s] : [])
      if (isObject(src) && typeof (src as Loose).uri === 'string')
        out.push({ src: src as unknown as Source, at: `${at}.source` })
    for (const [k, x] of Object.entries(v)) if (k !== 'source') sourcesIn(x, `${at}.${k}`, out)
  }
  return out
}

/**
 * Problems from reading sources at `repo.commit`. A copy marked `verbatim` that differs from the
 * file is an error. Sources that cannot be read are warnings, since the page then shows the links
 * only: one per file and commit with a count, or one for the commit when the checkout does not
 * have it. Only sources nested in a block (steps and rows, which show excerpts) are read. Without
 * `repo.commit` nothing is read.
 */
export function excerptProblems(
  whole: object,
  read: FileAt | undefined,
): { errors: string[]; warnings: string[] } {
  const doc = whole as { repo?: unknown; blocks?: unknown }
  const errors: string[] = []
  const warnings: string[] = []
  const commit =
    isObject(doc.repo) && typeof (doc.repo as Loose).commit === 'string'
      ? ((doc.repo as Loose).commit as string)
      : ''
  if (!commit) return { errors, warnings }
  const short = commit.slice(0, 7)
  const blocks = (Array.isArray(doc.blocks) ? doc.blocks : []).filter(isObject) as Loose[]
  const wanted = blocks.flatMap((b, i) => {
    const { source: _own, ...rest } = b
    return nestedSources(rest, `blocks[${i}]`).flatMap(({ src }) => {
      const rel = repoPath(src.uri)
      return rel && src.range ? [rel] : []
    })
  })
  if (read?.prefetch) read.prefetch(commit, wanted)
  const linesOf = (src: Source) => {
    const rel = repoPath(src.uri)
    const text = rel && read ? read(rel, commit) : undefined
    return text === undefined ? undefined : rangeLines(text, src.range)
  }
  // When the checkout lacks the commit, one warning says so; per-file ones would only repeat it.
  const missingCommit = !!read && read.commitKnown?.(commit) === false
  const unreadable = new Map<string, number>()
  let uncompared = 0
  blocks.forEach((block, i) => {
    const at = `blocks[${i}]${typeof block.id === 'string' ? ` (${block.id})` : ''}`
    const { source: _own, ...rest } = block
    for (const { src } of nestedSources(rest, at)) {
      const rel = repoPath(src.uri)
      if (rel && src.range && !linesOf(src)) unreadable.set(rel, (unreadable.get(rel) ?? 0) + 1)
    }
    if (block.type !== 'annotated-text' || !Array.isArray(block.steps)) return
    const text = typeof block.text === 'string' ? block.text : ''
    block.steps.forEach((s: unknown, k: number) => {
      if (!isObject(s) || (s as Loose).verbatim !== true) return
      const step = s as Loose
      const src = verbatimSource(step.source as Source | undefined)
      if (!src) return // The block check already reports this.
      const where = `${at}.steps[${k}] (${typeof step.id === 'string' ? step.id : '?'})`
      let copy: string
      try {
        const r = resolveSelector(text, step.anchor as never, where)
        copy = text.slice(r.start, r.end)
      } catch {
        return // The block check reports the anchor.
      }
      const file = linesOf(src)
      if (!file) {
        uncompared++
        return
      }
      const diff = verbatimMismatch(copy, file.lines)
      if (diff)
        errors.push(
          `${where}: the anchored text is marked \`verbatim\` but differs from ${src.uri} at ${short}: ${diff}`,
        )
    })
  })
  const n = (c: number) => `${c} source${c === 1 ? '' : 's'}`
  if (missingCommit) {
    const total = [...unreadable.values()].reduce((a, b) => a + b, 0)
    if (total || uncompared)
      warnings.push(
        `commit ${short} is not in this checkout, so ${n(total + uncompared)} cannot be read and the page shows the links only${uncompared ? `; ${uncompared} \`verbatim\` step${uncompared === 1 ? '' : 's'} cannot be compared` : ''}. Fetch it to see excerpts and check copies`,
      )
  } else {
    for (const [rel, count] of unreadable)
      warnings.push(
        `cannot read the lines of ${rel} at commit ${short} (${n(count)}); the page shows the links only`,
      )
    if (uncompared)
      warnings.push(
        `${uncompared} \`verbatim\` step${uncompared === 1 ? '' : 's'} cannot be compared: the file is not readable at commit ${short}`,
      )
  }
  return { errors, warnings }
}

/** Block types whose text is code or a diff: a backticked path there is code, not a mention. */
const CODE_TYPES = new Set(['diff', 'code-flow', 'code'])

/** A backticked token shaped like a file path: `src/a.ts`, `a/b.md:12`, `./x.json#L3`, `README.md`. */
const TICKED = /`([^`\s]+)`/g
const PATHISH = /^(?:\.\/)?[\w.@+-]+(?:\/[\w.@+-]+)*\.[A-Za-z0-9]{1,8}$/

function strings(v: unknown, out: string[] = []): string[] {
  if (typeof v === 'string') out.push(v)
  else if (Array.isArray(v)) for (const x of v) strings(x, out)
  else if (isObject(v)) for (const [k, x] of Object.entries(v)) if (k !== 'source') strings(x, out)
  return out
}

/** The most unlinked-path warnings printed for one document; the rest are counted. */
const MAX_UNLINKED = 5

/**
 * One warning per repo file in a folder (`src/a.ts`) that the prose names in backticks and no
 * `source` in the document points at, naming the first block that does; at most five, then a count.
 * A bare file name such as `package.json` or `README.md` is a mention of a kind of file, not of one
 * place, and is skipped. `exists` says whether a path is a file of the checkout, so `a/b` or `v1.2`
 * stay quiet. Skipped: URLs and anything with a scheme, `code`, `diff` and `code-flow` blocks, and
 * the code an `annotated-text` block holds in `text`.
 */
export function unlinkedPaths(whole: object, exists: (rel: string) => boolean): string[] {
  const doc = whole as Loose
  const linked = new Set(sourcesIn(doc, '').map((s) => repoPath(s.src.uri)))
  const scanned: { where: string; value: unknown }[] = [
    { where: 'the document', value: { ...doc, blocks: undefined } },
  ]
  ;(Array.isArray(doc.blocks) ? doc.blocks : []).forEach((b, i) => {
    if (!isObject(b) || CODE_TYPES.has((b as Loose).type as string)) return
    const { text: _text, ...rest } = b as Loose
    const where = `block ${typeof (b as Loose).id === 'string' ? (b as Loose).id : i}`
    scanned.push({ where, value: (b as Loose).type === 'annotated-text' ? rest : b })
  })
  const found = new Map<string, string>()
  for (const { where, value } of scanned)
    for (const text of strings(value))
      for (const m of text.matchAll(TICKED)) {
        const token = m[1]!.replace(/(?::\d+(?:-\d+)?|#L\d+(?:-L\d+)?)$/, '')
        if (!PATHISH.test(token)) continue
        const rel = repoPath(token)
        if (rel?.includes('/') && !linked.has(rel) && !found.has(rel) && exists(rel))
          found.set(rel, where)
      }
  const all = [...found].map(
    ([rel, where]) =>
      `\`${rel}\` is named in ${where} with no \`source\`; add one so the page links it in the viewer and on GitHub`,
  )
  if (all.length <= MAX_UNLINKED) return all
  return [
    ...all.slice(0, MAX_UNLINKED),
    `and ${all.length - MAX_UNLINKED} more repo paths are named with no \`source\``,
  ]
}
