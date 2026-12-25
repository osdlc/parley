/**
 * The field reference as markdown: a section per part and block type, with a field table, what the
 * page shows and a small example. `parley schema <name> --md` prints one section, and
 * `scripts/reference.ts` joins them all into `docs/guide/blocks.md`. Built from `reference.ts`, which
 * reads the shapes `check` uses. The reference test checks every example passes `check`.
 */
import { exampleOf, exampleQuestionsOf } from '../blocks/registry.ts'
import type { Block, BlockBase } from '../blocks/types.ts'
import type { ParleyDoc } from './compose.ts'
import {
  about,
  BLOCK_ORDER,
  blockFields,
  type BlockType,
  type Field,
  note,
  type PartName,
  PART_TITLES,
  partFields,
} from './reference.ts'
import { HEADING, slugger } from './slug.ts'

export { exampleOf, exampleQuestionsOf } from '../blocks/registry.ts'

/** A whole document around one example block. */
export function exampleDoc(block: BlockBase): ParleyDoc {
  const questions = exampleQuestionsOf(block.type)
  return {
    id: 'example',
    title: 'Example',
    created: '2026-10-17',
    ...(questions ? { questions } : {}),
    blocks: [block as Block],
  }
}

/** The smallest document: one prose block. */
export const SMALLEST: ParleyDoc = {
  id: 'why-split-orders',
  title: 'Why we split the orders table',
  created: '2026-10-17',
  blocks: [
    {
      id: 'body',
      type: 'prose',
      text: 'The orders table holds two kinds of row.\n\nThis page explains the split.',
    },
  ],
}

/** Files the examples point at; they must exist beside the document for `check` to pass. */
export const EXAMPLE_FILES = ['x/mockup.png', 'x/empty-state.png', 'x/cart.png', 'x/pay.png']

const json = (v: unknown) => '```json\n' + JSON.stringify(v, null, 2) + '\n```'
const cell = (s: string) => s.replaceAll('|', '\\|').replaceAll('\n', ' ')
/** How a field points at its part: an anchor in the full page, a command in one section. */
type Link = (part: PartName | 'source') => string
const anchorLink: Link = (part) =>
  part === 'source' ? '[Source](#source)' : `[${title(part)}](#${part})`
const commandLink: Link = (part) =>
  `\`parley schema ${part === 'source' ? 'source' : SECTION_OF[part]} --md\``

const required = (f: Field): string => (f.when ? `with \`${f.when}\`` : f.required ? 'yes' : '')

function table(fields: Field[], link: Link, line: (f: Field) => string): string {
  const rows = fields.map((f) => {
    const see = f.part && f.part !== 'block' ? ` See ${link(f.part)}.` : ''
    return `| \`${f.path}\` | ${cell(f.type)} | ${required(f)} | ${cell(line(f).replaceAll('{source}', link('source')) + see)} |`
  })
  return ['| Field | Type | Required | Meaning |', '| --- | --- | --- | --- |', ...rows].join('\n')
}

const title = (part: PartName): string => PART_TITLES[part][2]

function partSection(part: PartName, link: Link): string {
  return [
    `## ${title(part)}`,
    about(part, false),
    table(partFields(part), link, (f) => note(part, f.path, false)),
  ].join('\n\n')
}

function blockSection(type: BlockType, link: Link): string {
  return [
    `### ${type} block`,
    about(type, true),
    table(blockFields(type), link, (f) => note(type, f.path, true)),
    json(exampleOf(type)),
    ...(exampleQuestionsOf(type)
      ? ['It names a question in the document `questions`:', json(exampleQuestionsOf(type))]
      : []),
  ].join('\n\n')
}

const SOURCE =
  "Any block, and any item with an `id`, may carry `source`: where it lives in code. It is one location or a list of them. `uri` is a path from the repository root (preferred), or an absolute path or `file://` URI with no network host, which the page shows as the file name linked to the local file or to the editor the reader picks. A `uri` ending in `/` names a folder and fails `check`. `range` is optional. Its lines and characters count from 0, and the end is exclusive. Set the document `repo` to get the editor link and the checkout folder: the page then links the path to the reader's editor once they set their checkout folder. GitHub links need both `repo.remote` (an `https://github.com/` address) and `repo.commit`. With no `repo`, write the bare path. The page shows the path, with no editor link and no way to set a checkout folder, and a View link when the page is served and the file is not git-ignored. There is no GitHub link. A step's source with a `range` also shows those lines, collapsed, read from the repository at `repo.commit`; with no repo, no commit or no such file the page shows the links only."

const BLOCKS_ABOUT = 'Every block has these fields, beside the fields of its type.'

/**
 * The parts of a document, by the name `parley schema <name> --md` takes: the field that holds
 * them, so none clashes with a block type. Each is its sections' chunks, in page order.
 */
const PARTS = {
  document: (link: Link) => [
    '## The smallest document',
    'One `prose` block is a whole document.',
    json(SMALLEST),
    partSection('document', link),
  ],
  blocks: (link: Link) => [
    '## Blocks',
    BLOCKS_ABOUT,
    table(partFields('block'), link, (f) => note('block', f.path, false)),
  ],
  questions: (link: Link) => [partSection('question', link)],
  options: (link: Link) => [partSection('option', link)],
  stories: (link: Link) => [partSection('story', link)],
  shots: (link: Link) => [partSection('shot', link)],
  source: () => [
    '## Source',
    SOURCE,
    json({
      uri: 'src/orders/ship.ts',
      range: { start: { line: 10, character: 0 }, end: { line: 14, character: 0 } },
    }),
  ],
}

export type SectionPart = keyof typeof PARTS
export const PART_SECTIONS = Object.keys(PARTS) as SectionPart[]
/** Every name `parley schema --md` takes: the parts, then the block types. */
export const SECTION_NAMES: string[] = [...PART_SECTIONS, ...BLOCK_ORDER]

/** The section that prints a part, by the part's name in a field's `See` note. */
const SECTION_OF: Record<PartName, SectionPart> = {
  document: 'document',
  block: 'blocks',
  question: 'questions',
  option: 'options',
  story: 'stories',
  shot: 'shots',
}

const isPart = (name: string): name is SectionPart => Object.hasOwn(PARTS, name)

/** The page order: the document and the common block fields, each block type, then the parts. */
function body(): string[] {
  const [head, rest] = [PART_SECTIONS.slice(0, 2), PART_SECTIONS.slice(2)]
  return [
    ...head.flatMap((p) => PARTS[p](anchorLink)),
    ...BLOCK_ORDER.map((t) => blockSection(t, anchorLink)),
    ...rest.flatMap((p) => PARTS[p](anchorLink)),
  ]
}

const REQUIRED =
  '**Required** means `check` fails without the field. A required string must not be empty. `with X` means the field is required only for that kind. A field this page does not list is a warning, not an error: `check` names the field it thinks you meant.'

/**
 * One section as markdown. Undefined for an unknown name. Its links to other parts are commands to
 * run; with `inPage` they are anchors, which makes it the text `docs/guide/blocks.md` has for it.
 */
export function sectionMarkdown(name: string, inPage = false): string | undefined {
  const link = inPage ? anchorLink : commandLink
  if (isPart(name)) return wrapProse(PARTS[name](link))
  if ((BLOCK_ORDER as string[]).includes(name))
    return wrapProse([blockSection(name as BlockType, link)])
  return undefined
}

const firstSentence = (text: string) => /^.*?\.(?=\s|$)/s.exec(text)?.[0] ?? text

/** Each part's heading and opening line, for the index. */
const PART_INDEX: Record<SectionPart, () => [heading: string, about: string]> = {
  document: () => ['Document', about('document', false)],
  blocks: () => ['Blocks', BLOCKS_ABOUT],
  questions: () => [title('question'), about('question', false)],
  options: () => [title('option'), about('option', false)],
  stories: () => [title('story'), about('story', false)],
  shots: () => [title('shot'), about('shot', false)],
  source: () => ['Source', SOURCE],
}

/** `parley schema --md`: every name with a line on what it is, and how to print one. */
export function indexMarkdown(): string {
  const parts = PART_SECTIONS.map((p) => {
    const [heading, what] = PART_INDEX[p]()
    return listItem(`\`${p}\` (${heading}): ${firstSentence(what)}`, 0)
  })
  const blocks = BLOCK_ORDER.map((t) => listItem(`\`${t}\`: ${firstSentence(about(t, true))}`, 0))
  return wrapProse([
    '# Parley field reference',
    'Run `node parley.mjs schema <name> --md` to print one section: its fields, what the page shows and an example.',
    REQUIRED,
    '## Parts',
    parts.join('\n'),
    '## Block types',
    blocks.join('\n'),
  ])
}

/** `docs/guide/blocks.md`: every section, after a contents list. */
export function blocksMarkdown(): string {
  const all = body()
  return wrapProse([
    '# Parley field reference',
    contents(['# Parley field reference', ...all]),
    '<!-- GENERATED by scripts/reference.ts from the shapes `check` uses. Do not edit. -->',
    'This page lists every field a parley document can hold. `node parley.mjs check` reads the same field list, so the field names, types and Required column always agree with it. Allowed values in the Meaning column come from the lists `check` reads. The rest of that column is written by hand. `node parley.mjs schema` prints it as a JSON Schema, and `schema.json` beside this file holds the same. `node parley.mjs schema <name> --md` prints one section of this page.',
    'A document is free-form. It can be one long `prose` block, or any mix of blocks in any order. Pick the blocks that fit what you want to say, and start from the closest example below.',
    REQUIRED,
    ...all,
  ])
}

/**
 * The contents list: one line per `##` and `###` heading in `chunks`, linked to it, with the first
 * sentence of the paragraph under it. Built from the headings, so it cannot drift from them.
 * Anchors count repeats across every heading level, as GitHub does, so pass the title too. A
 * listed heading must have a paragraph right under it; one followed by a heading, a table, a code
 * fence or a list throws, so give it an opening line in `reference-notes.ts`.
 */
export function contents(chunks: string[]): string {
  const paras = chunks.join('\n\n').split('\n\n')
  const slug = slugger()
  const lines: string[] = []
  paras.forEach((p, i) => {
    const m = HEADING.exec(p)
    if (!m) return
    const anchor = slug(m[2]!)
    if (m[1] !== '##' && m[1] !== '###') return
    const text = paras[i + 1] ?? ''
    if (!text || /^(#|\||```|[-*] |\d+\. )/.test(text))
      throw new Error(
        `contents: "${p}" needs a paragraph right under it, not "${text.slice(0, 20)}"`,
      )
    const sentence = firstSentence(text)
    lines.push(listItem(`[${m[2]}](#${anchor}): ${sentence}`, m[1] === '###' ? 2 : 0))
  })
  return lines.join('\n')
}

/** One `- ` list item at `indent` spaces, wrapped so every line fits in 100 columns. */
function listItem(text: string, indent: number): string {
  const pad = ' '.repeat(indent + 2)
  return wrap(text, 100 - pad.length)
    .split('\n')
    .map((l, i) => (i === 0 ? `${' '.repeat(indent)}- ${l}` : pad + l))
    .join('\n')
}

/** A word that would open a list, a quote or a heading when it starts a line. */
const OPENS_BLOCK = /^([-+*>#]|\d+[.)])$/

/** Wrap one paragraph at 100 columns, as the repo's markdown formatter wants. A code span stays whole. */
function wrap(text: string, width = 100): string {
  const lines: string[] = []
  let line = ''
  for (const word of text.match(/(?:`[^`]*`|[^ ])+/g) ?? []) {
    if (line && line.length + 1 + word.length > width && !OPENS_BLOCK.test(word)) {
      lines.push(line)
      line = word
    } else line = line ? `${line} ${word}` : word
  }
  return [...lines, line].join('\n')
}

/** Wrap every paragraph; tables, fences, headings, lists and comments stay as written. */
function wrapProse(chunks: string[]): string {
  const kept = /^(\||```|#|- |<!--)/
  const blocks = chunks.join('\n\n').split('\n\n')
  return `${blocks.map((c) => (kept.test(c) ? c : wrap(c))).join('\n\n')}\n`
}
