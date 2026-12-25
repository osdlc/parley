/**
 * Items with a state, flat or in groups; a group shows the weighted share that is done as a bar.
 * The `board` layout shows a column per state. On a served page a reader sets an item's state
 * from its chip; lib/checks.ts lays those states over the block before it renders.
 */
import type { BlockOut, Section } from '../lib/doc.ts'
import { escapeHtml, linkTarget, moreSlot, oneOf, prose } from '../lib/doc.ts'
import type { ShapeOf } from '../lib/guard.ts'
import { itemAt, listOf, NODE } from '../lib/guard.ts'
import { codeSpan, idMark, mdLine, mdText, mdTarget, parts, table } from '../lib/md-kit.ts'
import type {
  BlockBase,
  ChecklistBlock,
  ChecklistGroup,
  ChecklistItem,
  ChecklistState,
} from './types.ts'
import { defineBlock } from './define.ts'

export const STATES: ChecklistState[] = ['todo', 'doing', 'done', 'blocked', 'skip']
export const LAYOUTS = ['list', 'progress', 'board'] as const

const ITEM = {
  ...NODE,
  title: 'string',
  'state?': 'string',
  'weight?': 'number',
  'owner?': 'string',
  'evidence?': 'string',
  'href?': 'string',
  'detail?': 'string',
} satisfies ShapeOf<ChecklistItem>

export const shape = {
  'items?': listOf(ITEM),
  'groups?': listOf({
    ...NODE,
    title: 'string',
    items: listOf(ITEM),
    'target?': 'string',
  } satisfies ShapeOf<ChecklistGroup>),
  'layout?': 'string',
} satisfies ShapeOf<Omit<ChecklistBlock, keyof BlockBase>>

/** Shown with the state word, so the state is never colour alone. */
const GLYPH: Record<ChecklistState, string> = {
  todo: '☐',
  doing: '◐',
  done: '✔︎',
  blocked: '⊘',
  skip: '–',
}

export const stateOf = (i: ChecklistItem): ChecklistState => oneOf(i.state, STATES, 'todo')

/** Who set an item's state on the page, as its chip's tooltip (lib/checks.ts `overlayChecks`). */
export const changedBy = new WeakMap<ChecklistItem, string>()

/** The state chip; the page script makes it the control that sets the state. */
function stateChip(i: ChecklistItem): string {
  const s = stateOf(i)
  const note = changedBy.get(i)
  return `<span class="chip st-${s}"${note ? ` title="${escapeHtml(note)}"` : ''}>${GLYPH[s]} ${s}</span>`
}
const weightOf = (i: ChecklistItem): number =>
  typeof i.weight === 'number' && i.weight > 0 ? i.weight : 1

export interface Rollup {
  /** Items counted: all but `skip`. */
  counted: number
  count: Record<ChecklistState, number>
  /** Weight of the counted items in each state. */
  weight: Record<ChecklistState, number>
  /** Whole percent of the counted weight that is done; 100 only when all of it is. Undefined when nothing counts. */
  pct: number | undefined
}

/** The weighted share of `items` that is done. A skipped item is left out. */
export function rollup(items: readonly ChecklistItem[]): Rollup {
  const count = { todo: 0, doing: 0, done: 0, blocked: 0, skip: 0 }
  const weight = { ...count }
  let total = 0
  for (const i of items) {
    const s = stateOf(i)
    count[s] += 1
    if (s === 'skip') continue
    weight[s] += weightOf(i)
    total += weightOf(i)
  }
  const counted = items.length - count.skip
  if (!total) return { counted, count, weight, pct: undefined }
  const raw = (weight.done / total) * 100
  const pct = Math.round(raw)
  return { counted, count, weight, pct: pct === 100 && weight.done < total ? 99 : pct }
}

const pctText = (r: Rollup) => (r.pct === undefined ? 'n/a' : `${r.pct}%`)
const doneText = (r: Rollup) => (r.pct === undefined ? 'nothing to count' : `${r.pct}% done`)
const countText = (r: Rollup) =>
  `${r.count.done} of ${r.counted} done${r.count.skip ? `, ${r.count.skip} skipped` : ''}`

const ORDERED: ChecklistState[] = ['done', 'doing', 'blocked', 'todo']

/** The bar: done, doing and blocked widths as a share of the counted weight; the rest is todo. */
function bar(label: string, r: Rollup): string {
  const total = r.weight.todo + r.weight.doing + r.weight.done + r.weight.blocked
  const seg = (s: 'done' | 'doing' | 'blocked') =>
    total && r.weight[s] ? `<i class="${s}" style="width:${(r.weight[s] / total) * 100}%"></i>` : ''
  const states = ORDERED.filter((s) => s !== 'skip' && r.count[s])
    .map((s) => `${r.count[s]} ${s}`)
    .join(', ')
  const text = `${label}: ${doneText(r)}${states ? ` (${states})` : ''}`
  return `<span class="q-progress" role="img" aria-label="${escapeHtml(text)}">${seg('done')}${seg('doing')}${seg('blocked')}</span>`
}

function link(href: string, text: string): string {
  const t = linkTarget(escapeHtml(href))
  if (!t) return text
  if (t.kind === 'web') return `<a href="${t.href}" target="_blank" rel="noopener">${text}</a>`
  return `<a class="${t.kind === 'repo' ? 'file-link' : ''}" href="${t.href}">${text}</a>`
}

/** The weight, owner and evidence chips of an item. */
function metaOf(i: ChecklistItem): string[] {
  const evidence = i.evidence
    ? i.href
      ? link(i.href, `<code>${escapeHtml(i.evidence)}</code>`)
      : `<code>${escapeHtml(i.evidence)}</code>`
    : i.href
      ? link(i.href, 'link')
      : ''
  return [
    i.weight !== undefined && i.weight !== 1
      ? `<span class="chip">weight ${escapeHtml(i.weight)}</span>`
      : '',
    i.owner ? `<span class="chip">${escapeHtml(i.owner)}</span>` : '',
    evidence,
  ].filter(Boolean)
}

function row(i: ChecklistItem): string {
  const meta = metaOf(i)
  return `<li class="row ck-item" data-node="${escapeHtml(i.id)}">${stateChip(i)}<div><span class="title">${escapeHtml(i.title)}</span>${meta.length ? ` <span class="chips">${meta.join('')}</span>` : ''}${moreSlot(i.id)}</div></li>`
}

const itemSection = (i: ChecklistItem): Section => ({
  id: i.id,
  title: i.title,
  source: i.source,
  html: i.detail ? `<h2>${escapeHtml(i.title)}</h2>${prose(i.detail)}` : '',
})

const groupsOf = (b: ChecklistBlock) => (Array.isArray(b.groups) ? b.groups : [])
const itemsOf = (b: ChecklistBlock) => (Array.isArray(b.items) ? b.items : [])
const allItems = (b: ChecklistBlock) => [...itemsOf(b), ...groupsOf(b).flatMap((g) => g.items)]
const progress = (b: ChecklistBlock) => b.layout === 'progress'
const board = (b: ChecklistBlock) => b.layout === 'board'

/** The board's columns, in the order work moves; skipped items fold below them. */
const COLUMNS: ChecklistState[] = ['todo', 'doing', 'blocked', 'done']

/** An item and the title of its group, if it has one. */
type Entry = [ChecklistItem, string?]
const entriesOf = (b: ChecklistBlock): Entry[] =>
  groupsOf(b).length
    ? groupsOf(b).flatMap((g) => g.items.map((i): Entry => [i, g.title]))
    : itemsOf(b).map((i): Entry => [i])

function card([i, group]: Entry): string {
  const meta = metaOf(i)
  const g = group ? `<span class="chip ck-grp">${escapeHtml(group)}</span>` : ''
  return `<li class="ck-card" data-node="${escapeHtml(i.id)}"><div class="chips">${stateChip(i)}${g}</div><span class="title">${escapeHtml(i.title)}</span>${meta.length ? `<span class="chips">${meta.join('')}</span>` : ''}${moreSlot(i.id)}</li>`
}

/** A column per state, each headed by its glyph, word and count; skipped items in a fold. */
function boardHtml(b: ChecklistBlock): string {
  const all = entriesOf(b)
  const of = (s: ChecklistState) => all.filter(([i]) => stateOf(i) === s)
  const cols = COLUMNS.map((s) => {
    const es = of(s)
    return `<section class="ck-col" aria-label="${s}: ${es.length}"><h3 class="ck-col-h"><span aria-hidden="true">${GLYPH[s]}</span> ${s} <span class="ck-n">${es.length}</span></h3><ul class="ck-cards">${es.map(card).join('')}</ul></section>`
  }).join('')
  const skipped = of('skip')
  const fold = skipped.length
    ? `<details class="ck-skipped"><summary>${GLYPH.skip} ${skipped.length} skipped</summary><ul class="ck-cards">${skipped.map(card).join('')}</ul></details>`
    : ''
  return `<div class="ck-board">${cols}</div>${fold}`
}

const CSS = `.ck-group+.ck-group{margin-top:16px}
.ck-head,.ck-line{display:flex;flex-wrap:wrap;align-items:baseline;gap:4px 12px;padding:2px 4px;border-radius:var(--radius-sm)}
.ck-head{cursor:pointer}
.ck-head:hover{background:var(--code-bg)}
.ck-head.on{background:var(--accent-soft)}
.ck-head h3,.ck-line h3{margin:0;font-size:14px}
.ck-pct{font:600 12.5px var(--sans);font-variant-numeric:tabular-nums}
.ck-sub{color:var(--muted);font-size:12.5px}
.q-progress{display:flex;height:8px;margin:6px 0 4px;border-radius:4px;background:var(--code-bg);box-shadow:inset 0 0 0 1px var(--line);overflow:hidden}
.q-progress i{display:block;height:100%}
.q-progress .done{background:var(--ok)}
.q-progress .doing{background:var(--accent)}
.q-progress .blocked{background:var(--danger)}
.ck-total{margin-top:16px;padding-top:10px;border-top:1px solid var(--line)}
.ck-item{align-items:center;padding:6px 12px}
.ck-item:has(.more[open]){align-items:flex-start}
.ck-item>.chip{width:6em;box-sizing:border-box;text-align:center}
.ck-item .chips{margin-left:6px;vertical-align:middle}
.ck-item .sub code{font-size:12px}
.ck-item .sub a{margin-left:2px}
.checklist .chip[class*="st-"][role=button]{cursor:pointer}
.ck-board{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:10px;margin-top:12px}
@media (max-width:760px){.ck-board{grid-template-columns:repeat(2,minmax(0,1fr))}}
.ck-col{min-width:0;padding:8px;border-radius:var(--radius-sm);background:var(--code-bg)}
.ck-col-h{margin:0 0 8px;font-size:13px}
.ck-n{color:var(--muted);font-weight:400;font-variant-numeric:tabular-nums}
.ck-cards{list-style:none;margin:0;padding:0;display:grid;gap:8px}
.ck-card{display:grid;gap:4px;padding:8px;border:1px solid var(--line);border-radius:var(--radius-sm);background:var(--bg);cursor:pointer}
.ck-card:hover{border-color:var(--muted)}
.ck-card.on{background:var(--accent-soft)}
.ck-card .title{font-size:13.5px}
.ck-card .chips{display:flex;flex-wrap:wrap;gap:4px}
.ck-card code{font-size:12px;overflow-wrap:anywhere}
.ck-skipped{margin-top:10px}
.ck-skipped summary{cursor:pointer;color:var(--muted);font-size:13px}
.ck-skipped .ck-cards{margin-top:8px;grid-template-columns:repeat(auto-fill,minmax(180px,1fr))}
.ck-menu{position:fixed;z-index:50;display:grid;min-width:9em;padding:4px;border:1px solid var(--line);border-radius:var(--radius-sm);background:var(--bg);box-shadow:0 4px 16px rgb(0 0 0/.18)}
.ck-menu button{all:unset;padding:4px 8px;border-radius:var(--radius-sm);cursor:pointer;font-size:13px}
.ck-menu button:hover,.ck-menu button:focus-visible{background:var(--accent-soft)}
.ck-menu button[aria-checked=true]{font-weight:600}
`

export const css = CSS

export function render(b: ChecklistBlock): BlockOut {
  const sections: Section[] = []
  const groups = groupsOf(b)
  let left: string
  if (groups.length) {
    const body = groups
      .map((g) => {
        const r = rollup(g.items)
        sections.push({
          id: g.id,
          title: g.title,
          source: g.source,
          summary: `${doneText(r)}, ${countText(r)}`,
          html: '',
        })
        g.items.forEach((i) => sections.push(itemSection(i)))
        const target = g.target ? ` · target ${escapeHtml(g.target)}` : ''
        const rows =
          progress(b) || board(b) ? '' : `<ul class="rows">${g.items.map(row).join('')}</ul>`
        return `<div class="ck-group"><div class="ck-head" data-node="${escapeHtml(g.id)}"><h3>${escapeHtml(g.title)}</h3><span class="ck-pct">${doneText(r)}</span><span class="ck-sub">${countText(r)}${target}</span></div>${bar(g.title, r)}${rows}</div>`
      })
      .join('')
    const t = rollup(groups.flatMap((g) => g.items))
    left = `<div class="checklist">${body}<div class="ck-total"><div class="ck-line"><h3>Total</h3><span class="ck-pct">${doneText(t)}</span><span class="ck-sub">${countText(t)}</span></div>${bar('Total', t)}</div>${board(b) ? boardHtml(b) : ''}</div>`
  } else {
    const items = itemsOf(b)
    items.forEach((i) => sections.push(itemSection(i)))
    if (board(b)) {
      const t = rollup(items)
      left = `<div class="checklist"><div class="ck-line"><span class="ck-pct">${doneText(t)}</span><span class="ck-sub">${countText(t)}</span></div>${bar('Total', t)}${boardHtml(b)}</div>`
    } else left = `<div class="checklist"><ul class="rows">${items.map(row).join('')}</ul></div>`
  }
  return { left, sections }
}

export function check(b: ChecklistBlock, at: string): string[] {
  const errors: string[] = []
  const hasItems = Array.isArray(b.items)
  const hasGroups = Array.isArray(b.groups)
  if (hasItems && hasGroups) errors.push(`${at}: give \`items\` or \`groups\`, not both`)
  else if (!hasItems && !hasGroups) errors.push(`${at}: needs \`items\` or \`groups\``)
  else if (!(hasItems ? b.items! : b.groups!).length)
    errors.push(`${at}: \`${hasItems ? 'items' : 'groups'}\` needs at least one entry`)
  if (b.layout !== undefined && !(LAYOUTS as readonly string[]).includes(b.layout))
    errors.push(`${at}: \`layout\` must be list, progress or board`)
  else if (b.layout === 'progress' && !hasGroups)
    errors.push(`${at}: \`layout\` progress needs \`groups\`; it shows a bar per group`)
  const checkItem = (i: ChecklistItem, where: string) => {
    if (i.state !== undefined && !STATES.includes(i.state))
      errors.push(`${where}: \`state\` must be todo, doing, done, blocked or skip`)
    if (i.weight !== undefined && !(i.weight > 0))
      errors.push(`${where}: \`weight\` must be above 0`)
    if (i.href !== undefined && !linkTarget(i.href))
      errors.push(
        `${where}: \`href\` must be an http or https link, mailto:, a #anchor or a repo path; other schemes cannot be opened`,
      )
  }
  if (hasItems) b.items!.forEach((i, k) => checkItem(i, itemAt(at, 'items', k, i)))
  if (hasGroups)
    b.groups!.forEach((g, j) => {
      const group = itemAt(at, 'groups', j, g)
      if (!g.items.length) errors.push(`${group}: needs at least one item`)
      if (g.target !== undefined && !/^\d{4}-\d{2}-\d{2}$/.test(g.target))
        errors.push(`${group}: \`target\` must be a date written YYYY-MM-DD`)
      g.items.forEach((i, k) => checkItem(i, itemAt(group, 'items', k, i)))
    })
  return errors
}

function itemLine(i: ChecklistItem, group?: string): string {
  const s = stateOf(i)
  const note = [
    s === 'todo' || s === 'done' ? '' : s,
    group ? mdText(group) : '',
    i.weight !== undefined && i.weight !== 1 ? `weight ${i.weight}` : '',
    i.owner ? mdText(i.owner) : '',
    i.evidence ? codeSpan(i.evidence) : '',
  ]
    .filter(Boolean)
    .join(' · ')
  // The title is the link text; a bare "link" tells a reader nothing (MD059).
  const title =
    i.href && linkTarget(escapeHtml(i.href))
      ? `[${mdText(i.title)}](${mdTarget(i.href)})`
      : mdText(i.title)
  return `- [${s === 'done' ? 'x' : ' '}] ${title}${note ? ` _(${note})_` : ''}${i.detail ? ` — ${mdLine(i.detail.trim().split('\n')[0]!)}` : ''} ${idMark(i.id)}`
}

/** The board in markdown: a section per state that has items, skipped last. */
function boardMd(b: ChecklistBlock): string {
  const all = entriesOf(b)
  return parts(
    ...[...COLUMNS, 'skip' as const].flatMap((s) => {
      const es = all.filter(([i]) => stateOf(i) === s)
      return es.length
        ? [parts(`### ${s} (${es.length})`, es.map(([i, g]) => itemLine(i, g)).join('\n'))]
        : []
    }),
  )
}

export function markdown(b: ChecklistBlock): string {
  const groups = groupsOf(b)
  if (!groups.length)
    return board(b)
      ? parts(countText(rollup(itemsOf(b))), boardMd(b))
      : itemsOf(b)
          .map((i) => itemLine(i))
          .join('\n')
  const rows = groups.map((g) => {
    const r = rollup(g.items)
    return [`${mdText(g.title)} ${idMark(g.id)}`, pctText(r), countText(r), g.target ?? '']
  })
  const t = rollup(allItems(b))
  const summary = table(
    ['Group', 'Done', 'Items', 'Target'],
    [...rows, ['Total', pctText(t), countText(t), '']],
  )
  if (progress(b)) return summary.trimEnd()
  if (board(b)) return parts(summary, boardMd(b))
  return parts(
    summary,
    ...groups.map((g) =>
      parts(`### ${mdText(g.title)}`, g.items.map((i) => itemLine(i)).join('\n')),
    ),
  )
}

export default defineBlock<ChecklistBlock>({
  type: 'checklist',
  category: 'work',
  tags: ['status', 'acceptance', 'progress', 'sdlc'],
  summary:
    'Items with a state, grouped, with roll-up bars or a board; readers set states on the page.',
  example: {
    id: 'launch',
    type: 'checklist',
    title: 'Launch tasks',
    layout: 'board',
    items: [
      {
        id: 'copy',
        title: 'Landing page copy',
        state: 'done',
        owner: 'Ana',
        evidence: 'site/index.md',
      },
      { id: 'notes', title: 'Release notes', state: 'doing', owner: 'Ana' },
      { id: 'sign', title: 'Signed build', state: 'blocked', owner: 'Lee' },
      { id: 'tag', title: 'Tag and publish', state: 'todo' },
    ],
  },
  shape,
  render,
  check,
  markdown,
  css,
})
