/**
 * The markdown rendering of a document: the same typed data as the page, written
 * as headings, lists, tables and mermaid fences so it reads in a PR body, a
 * README or any markdown viewer with no runtime. Each block contributes its own
 * `markdown(b)`; this file writes the envelope and the questions.
 */
import { authorLine } from './agent-line.ts'
import { levelOf } from '../blocks/heading.ts'
import { blockModule } from '../blocks/index.ts'
import type { ParleyDoc } from './compose.ts'
import { codeSpan, idMark, mdText, parts, questionMarkdown, sourceLine } from './md-kit.ts'
import { docHash, itemHash, marksIn } from './md-sync.ts'
import { indexItems } from './items.ts'
import type { Comment } from './doc.ts'
import { boxText, fragmentBox } from './regions.ts'

export * from './md-kit.ts'

/**
 * The options of `renderMarkdown`: what the export may record about where it came from, and the
 * answers whose reviewer-drawn regions it lists.
 */
export interface MarkdownOptions {
  /** The JSON file's name, written to the frontmatter as `source`. */
  source?: string
  /** The answers file, for the regions reviewers drew: each box is listed under its block. */
  answers?: unknown
}

/**
 * The sent regions reviewers drew on a block's images, one bullet each: the box and its image. Like
 * every other reviewer comment, the comment's words stay out of the export.
 */
function drawnRegions(comments: Comment[], block: string): string {
  return comments
    .flatMap((c) => {
      const sel = c.selector
      const box = sel?.type === 'FragmentSelector' && c.sent ? fragmentBox(sel.value) : undefined
      if (!box || c.node !== block || sel?.type !== 'FragmentSelector') return []
      return [`- Reviewer region ${boxText(box)} on image ${mdText(String(sel.src || block))}`]
    })
    .join('\n')
}

/**
 * OKF frontmatter for a docs/ file: a non-empty `type` is what the bundle check
 * requires of every concept document. `canvas` is the OKF concept type for a review document
 * (the name predates the package's rename to parley). Strings are JSON-quoted, which is valid
 * YAML, so a title with a colon, a quote or a newline parses as written. `created`
 * is omitted when the document has none. `source` names the JSON file and `hash` is the content
 * hash of the JSON, so `parley check <doc> --export <file>` can tell when the export is stale.
 */
export function frontmatter(doc: ParleyDoc, opts: MarkdownOptions = {}): string {
  return [
    '---',
    'type: canvas',
    `id: ${JSON.stringify(doc.id)}`,
    `title: ${JSON.stringify(doc.title)}`,
    ...(doc.created ? [`created: ${JSON.stringify(doc.created)}`] : []),
    ...(opts.source ? [`source: ${JSON.stringify(opts.source)}`] : []),
    `hash: ${JSON.stringify(docHash(doc))}`,
    '---',
    '',
  ].join('\n')
}

/** A web address as an autolink; anything else as code, so it cannot open markup. */
const remoteText = (remote: string) =>
  /^https?:\/\/[^\s<>]+$/.test(remote) ? `<${remote}>` : codeSpan(remote)

/** The document as markdown, each block and question ending in an invisible comment with its id. */
export function renderMarkdown(doc: ParleyDoc, opts: MarkdownOptions = {}): string {
  const out: string[] = [`# ${mdText(doc.title)}`]
  if (doc.summary) out.push(mdText(doc.summary))
  const author = authorLine(doc.author)
  const meta = [
    `Created ${mdText(doc.created)}`,
    doc.repo ? `${remoteText(doc.repo.remote)} at ${codeSpan(doc.repo.commit.slice(0, 10))}` : '',
    author ? `by ${mdText(author)}` : '',
  ].filter(Boolean)
  // Plain text: an emphasised line on its own reads as a heading to the markdown checks (MD036).
  out.push(meta.join(' · '))
  const index = indexItems(doc)
  const a = opts.answers as { comments?: unknown } | undefined
  const comments = (Array.isArray(a?.comments) ? a.comments : []) as Comment[]
  // A heading at level n is a heading of depth n + 1; the blocks under it go one deeper.
  let depth = 1
  const hashes = (n: number) => '#'.repeat(Math.min(6, n))
  for (const b of doc.blocks) {
    const mod = blockModule(b.type)
    if (!mod) throw new Error(`block ${b.id}: unknown type "${b.type}"`)
    const mark = idMark(b.id, itemHash(b))
    if (b.type === 'heading') {
      depth = levelOf(b) + 1
      out.push(`${mark}\n${hashes(depth)} ${mdText(b.title ?? '')}`)
      continue
    }
    out.push(`${mark}\n${hashes(depth + 1)} ${mdText(b.title ?? mod.heading?.(b) ?? b.type)}`)
    const body = parts(sourceLine(b.source, doc.repo), mod.markdown(b, { doc }).trimEnd())
    // Items the block's own text gives no line to (a table cell, a chart point) are listed at its end.
    const placed = new Set(marksIn(body).map((m) => m.id))
    const rest = index.items.filter(
      (it) => it.block === b.id && it.id !== b.id && !placed.has(it.id),
    )
    const tail = parts(
      body,
      [...new Set(rest.map((it) => it.id))].map((id) => idMark(id)).join(''),
      drawnRegions(comments, b.id),
    )
    if (tail) out.push(tail)
  }
  if (doc.questions?.length) {
    out.push('## Questions')
    out.push(
      doc.questions
        .map((q, i) => questionMarkdown(q, i + 1, doc, idMark(q.id, itemHash(q))))
        .join('\n'),
    )
  }
  return frontmatter(doc, opts) + out.join('\n\n') + '\n'
}
