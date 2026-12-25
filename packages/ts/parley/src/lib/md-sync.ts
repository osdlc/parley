/**
 * Keeps an exported markdown file tied to its JSON. The export writes `<!-- parley:item <id> -->`
 * comments (md-text.ts `idMark`) and a `hash` in its frontmatter; `checkExport` reads them back and
 * says what no longer matches the document. Ids are the item ids `parley get` takes (lib/items.ts).
 */
import { createHash } from 'node:crypto'

import type { ParleyDoc } from './compose.ts'
import { indexItems, pathText, valueAt } from './items.ts'
import { segments } from './md-text.ts'

/** JSON with object keys sorted, so the same data hashes the same in any key order. */
function canonical(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map((x) => canonical(x) ?? 'null').join(',')}]`
  if (v && typeof v === 'object')
    return `{${Object.keys(v)
      .sort()
      .flatMap((k) => {
        const x = (v as Record<string, unknown>)[k]
        return x === undefined ? [] : [`${JSON.stringify(k)}:${canonical(x)}`]
      })
      .join(',')}}`
  return JSON.stringify(v) ?? 'null'
}

const sha = (v: unknown) => createHash('sha256').update(canonical(v)).digest('hex')

/** 12 hex digits of the content hash of one block or question, as its id comment carries it. */
export const itemHash = (v: unknown): string => sha(v).slice(0, 12)

/** The frontmatter `hash` of a whole document: `sha256:` and 16 hex digits of its JSON. */
export const docHash = (doc: unknown): string => `sha256:${sha(doc).slice(0, 16)}`

export interface Mark {
  id: string
  hash?: string
}

/** The id comments in an export, in order. Code is a reader's text, and a `\\<` is not a tag. */
export function marksIn(md: string): Mark[] {
  const body = segments(md.replace(/^---\n[\s\S]*?\n---\n/, ''))
    .map((s) => (s.code ? ' ' : s.text))
    .join('')
  const marks: Mark[] = []
  for (const m of body.matchAll(/(\\*)<!-- parley:item (\S+?)(?: hash=([0-9a-f]{12}))? -->/g)) {
    if (m[1]!.length % 2) continue
    let id = m[2]!
    try {
      id = decodeURIComponent(id)
    } catch {
      // an id that is not percent-encoded text stays as written
    }
    marks.push(m[3] ? { id, hash: m[3] } : { id })
  }
  return marks
}

/** A frontmatter value written with `JSON.stringify`, by key. */
function frontValue(md: string, key: string): string | undefined {
  const front = /^---\n([\s\S]*?)\n---\n/.exec(md)?.[1]
  const line = front?.split('\n').find((l) => l.startsWith(`${key}: `))
  if (!line) return undefined
  try {
    const v: unknown = JSON.parse(line.slice(key.length + 2))
    return typeof v === 'string' ? v : undefined
  } catch {
    return undefined
  }
}

/** What differs between an export and the document it came from; empty when they match. */
export function checkExport(doc: ParleyDoc, source: string): string[] {
  // A byte-order mark and CRLF line ends come from editors and git; the export is the same.
  const md = source.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n')
  if (!md.startsWith('---\n')) return ['not a parley export: it has no frontmatter']
  const problems: string[] = []
  const id = frontValue(md, 'id')
  if (id !== doc.id) problems.push(`it is an export of "${id ?? '?'}", not of "${doc.id}"`)
  const index = indexItems(doc)
  const marks = marksIn(md)
  const seen = new Map<string, number>()
  for (const m of marks) seen.set(m.id, (seen.get(m.id) ?? 0) + 1)
  for (const [mark, n] of seen) {
    if (!index.byId.has(mark))
      problems.push(`id "${mark}" is not in the JSON; it was edited or the item was removed`)
    else if (n > 1) problems.push(`id "${mark}" appears ${n} times`)
  }
  for (const it of index.items)
    if (it.kind !== 'document' && !seen.has(it.id))
      problems.push(`${it.kind} "${it.id}" is not in the export; it is new or its id was edited`)
  for (const m of marks) {
    const it = index.byId.get(m.id)
    if (it && m.hash && itemHash(valueAt(doc, it.path)) !== m.hash)
      problems.push(`${it.kind} "${m.id}" (${pathText(it.path)}) changed since the export`)
  }
  if (!problems.length && frontValue(md, 'hash') !== docHash(doc))
    problems.push('the document changed since the export (its title, summary or other fields)')
  return problems
}
