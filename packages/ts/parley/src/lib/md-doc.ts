/**
 * Document mode: a markdown file served as a parley page (`parley serve <file.md>`). The file is
 * read into one block per heading section; the page renders each with the file viewer's markdown
 * renderer, the contents tree nests the headings, and comments land in the answers file beside it.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative, sep } from 'node:path'

import type { BlockBase } from '../blocks/types.ts'
import type { BlockOut } from './doc.ts'
import { DOC_ID, escapeHtml } from './doc.ts'
import { renderMarkdownFile } from './file-view.ts'
import type { ParleyDoc } from './compose.ts'

export const MD_SECTION = 'md-section'
/** A file reads as one text: no rule or gap between its sections. */
export const MD_CSS = '.md-block+.md-block{margin-top:0;padding-top:0;border-top:0}'

/** One heading section of a markdown file, or the text before the first heading. */
export interface MdSectionBlock extends BlockBase {
  type: typeof MD_SECTION
  /** The section's markdown, without its heading line. */
  text: string
  /** The heading's level in the contents tree, 1 to 3. */
  level: number
  /** False for the text before the first heading: the page shows no heading for it. */
  heading: boolean
  /** The file's repo path, the base of its relative links. */
  from: string
}

/** The document id for a markdown file name: its stem in lowercase, other characters as `-`. */
export function mdDocId(name: string): string | undefined {
  const id = name
    .replace(/\.md$/i, '')
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/^-+|-+$/g, '')
  return DOC_ID.test(id) ? id : undefined
}

/** The markdown file in `dir` whose document id is `id`, by name; undefined when there is none. */
export function mdFileFor(dir: string, id: string): string | undefined {
  let names: string[]
  try {
    names = readdirSync(dir)
  } catch {
    return undefined
  }
  const name = names.sort().find((f) => /\.md$/i.test(f) && mdDocId(f) === id)
  return name && join(dir, name)
}

/** The markdown file at `path` as document `id`; its links resolve from its place under `root`. */
export function mdDoc(path: string, id: string, root: string): ParleyDoc {
  const from = relative(root, path).split(sep).join('/')
  const created = statSync(path).birthtime.toISOString()
  return markdownDoc(readFileSync(path, 'utf8'), { id, from, created })
}

const slug = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '') || 'section'

/**
 * A markdown file as a document. The first `#` heading, when it starts the file, is the title;
 * every other heading starts a section, its level shifted so the shallowest is 1 (at most 3).
 * Frontmatter stays in the first block. Section ids come from the heading text; a repeated heading
 * gets `-2`, `-3` in order, so adding or renaming a heading can move a comment's place.
 */
export function markdownDoc(
  text: string,
  opts: { id: string; from: string; created: string },
): ParleyDoc {
  const lines = text.replace(/\r\n?/g, '\n').split('\n')
  const heads: { at: number; depth: number; title: string }[] = []
  let fence: string | undefined
  let start = 0
  if (lines[0] === '---') {
    const end = lines.indexOf('---', 1)
    if (end > 0) start = end + 1
  }
  for (let i = start; i < lines.length; i++) {
    const l = lines[i]!
    const f = /^(```+|~~~+)/.exec(l)
    if (f) fence = fence ? (l.startsWith(fence) ? undefined : fence) : f[1]
    if (fence) continue
    // CommonMark: a closing run of # is dropped only when a space comes before it.
    const h = /^(#{1,6})(?:\s+(.*?))?(?:\s+#+)?\s*$/.exec(l)
    if (h) heads.push({ at: i, depth: h[1]!.length, title: h[2] ?? '' })
  }
  const first = heads[0]
  const titled =
    first?.depth === 1 && lines.slice(start, first.at).every((l) => !l.trim()) ? first : undefined
  const sections = titled ? heads.slice(1) : heads
  const base = Math.min(...sections.map((h) => h.depth))
  const title = titled?.title ?? opts.id
  const used = new Set([opts.id])
  const idFor = (s: string) => {
    let id = `s-${s}`
    for (let n = 2; used.has(id); n++) id = `s-${s}-${n}`
    used.add(id)
    return id
  }
  const lead = [
    ...lines.slice(0, start),
    ...lines.slice(titled ? titled.at + 1 : start, sections[0]?.at ?? lines.length),
  ]
  const topId = lead.join('').trim() ? idFor('top') : undefined
  // A `#heading` link in the file, as GitHub names a heading's anchor, goes to its section.
  const ids = sections.map((h) => idFor(slug(h.title)))
  const anchors = new Map<string, string>()
  sections.forEach((h, i) => {
    const gh = h.title
      .toLowerCase()
      .replace(/[^\w\s-]/g, '')
      .trim()
      .replace(/\s+/g, '-')
    if (!anchors.has(gh)) anchors.set(gh, ids[i]!)
  })
  const linked = (md: string) =>
    md.replace(/\]\(#([^)\s]+)\)/g, (m, a: string) => {
      const to = anchors.get(a.toLowerCase())
      return to ? `](#${to})` : m
    })
  const blocks: MdSectionBlock[] = []
  if (topId)
    blocks.push({
      type: MD_SECTION,
      id: topId,
      title,
      text: linked(lead.join('\n')),
      level: 1,
      heading: false,
      from: opts.from,
    })
  sections.forEach((h, i) => {
    blocks.push({
      type: MD_SECTION,
      id: ids[i]!,
      title: h.title,
      text: linked(lines.slice(h.at + 1, sections[i + 1]?.at ?? lines.length).join('\n')),
      level: Math.min(3, h.depth - base + 1),
      heading: true,
      from: opts.from,
    })
  })
  return {
    id: opts.id,
    title,
    created: opts.created,
    blocks: blocks as unknown as ParleyDoc['blocks'],
  }
}

/** A section as the page shows it: its heading, then its markdown as the file viewer renders it. */
export function renderMdSection(b: MdSectionBlock): BlockOut {
  const id = escapeHtml(b.id)
  const level = Math.min(3, Math.max(1, b.level))
  const head = b.heading
    ? `<h${level + 1} class="sec-head lvl-${level}">${escapeHtml(b.title)}</h${level + 1}>`
    : ''
  // A heading's own id could match one of the page's element ids.
  const body = renderMarkdownFile(b.text, b.from).replace(/<h(\d) id="[^"]*">/g, '<h$1>')
  return {
    left: `<div class="prose-block fileview md" data-node="${id}">${head}${body}</div>`,
    sections: [{ id: b.id, title: b.title ?? '', html: '', level }],
  }
}
