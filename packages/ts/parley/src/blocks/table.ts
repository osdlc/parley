/** Facts in rows and typed columns, on the data model in lib/data.ts; one section per row. */
import type { BlockOut, Section } from '../lib/doc.ts'
import { escapeHtml, linkTarget, moreSlot, prose } from '../lib/doc.ts'
import {
  cellIds,
  cellOf,
  checkData,
  DATA_SHAPE,
  type DataCell,
  type DataColumn,
  type DataRow,
  delta,
  format,
  kindOf,
  numeric,
  rowTitle,
  sortRows,
  tally,
  type Tone,
  toneOf,
} from '../lib/data.ts'
import type { ShapeOf } from '../lib/guard.ts'
import { itemAt, listOf, NODE } from '../lib/guard.ts'
import {
  codeSpan,
  idMark,
  mdLine,
  mdTarget,
  mdText,
  parts,
  table as mdTable,
} from '../lib/md-kit.ts'
import type { BlockBase, TableBlock, RowGroup } from './types.ts'
import { defineBlock } from './define.ts'

export const LAYOUTS = ['table', 'fields'] as const

export const shape = {
  ...DATA_SHAPE,
  'tally?': 'string',
  'groups?': listOf({
    ...NODE,
    title: 'string',
    rows: { list: 'string' },
  } satisfies ShapeOf<RowGroup>),
  'layout?': 'string',
} satisfies ShapeOf<Omit<TableBlock, keyof BlockBase>>

/** Shown with the word, so a state is never colour alone. */
export const GLYPH: Record<Tone, string> = { ok: '✓', warn: '!', bad: '✕', skip: '–' }

function link(href: string, html: string, label?: string): string {
  const t = linkTarget(escapeHtml(href))
  if (!t) return html
  const aria = label ? ` aria-label="${escapeHtml(label)}"` : ''
  if (t.kind === 'web')
    return `<a href="${t.href}" target="_blank" rel="noopener"${aria}>${html}</a>`
  return `<a class="${t.kind === 'repo' ? 'file-link' : ''}" href="${t.href}"${aria}>${html}</a>`
}

/** A state word as a chip: the glyph is for the eye, the word is what is read out. */
export function stateChip(
  b: { states?: Record<string, Tone> | undefined },
  word: unknown,
  text: string,
): string {
  const t = toneOf(word, b.states) ?? 'skip'
  return `<span class="chip tone-${t}"><span aria-hidden="true">${GLYPH[t]}</span> ${text}</span>`
}

/** A cell's content: text for its kind, a chip for a state or a delta, a bar for a percent. */
export function cellHtml(
  b: { states?: Record<string, Tone> | undefined },
  c: DataColumn,
  cell: DataCell | undefined,
): string {
  if (!cell) return ''
  const k = kindOf(c)
  const text = escapeHtml(format(c, cell))
  let html = text
  if (k === 'state') {
    html = stateChip(b, cell.value, text)
  } else if (k === 'delta' && typeof cell.value === 'number') {
    const d = delta(c, cell.value)
    html = `<span class="chip tone-${d.tone}">${text}${d.way === 'none' ? '' : `<span class="sr-only"> ${d.way}</span>`}</span>`
  } else if (
    k === 'percent' &&
    typeof cell.value === 'number' &&
    cell.value >= 0 &&
    cell.value <= 100
  )
    html = `${text}<span class="dt-bar" aria-hidden="true"><i style="width:${cell.value}%"></i></span>`
  else if (k === 'code' || k === 'version') html = `<code>${text}</code>`
  else if (k === 'link' && !cell.href)
    return link(String(cell.value), escapeHtml(String(cell.value).replace(/^https?:\/\//, '')))
  return cell.href ? link(cell.href, html) : html
}

const groupsOf = (b: TableBlock) => (Array.isArray(b.groups) ? b.groups : [])

/** The rows in the order shown, each group's rows together, with the group they open. */
function ordered(b: TableBlock): { row: DataRow; group?: RowGroup | undefined }[] {
  const order = sortRows(b)
  const groups = groupsOf(b)
  if (!groups.length) return order.map((row) => ({ row }))
  return groups.flatMap((g) => {
    const rows = b.sort
      ? order.filter((r) => g.rows.includes(r.id))
      : g.rows.flatMap((id) => b.rows.filter((r) => r.id === id))
    return rows.map((row, i) => ({ row, group: i ? undefined : g }))
  })
}

/** The in-row bar a percent cell draws; a tree's `bar` column reuses it. `blockCss` adds it once per page. */
export const BAR_CSS = `.dt-bar{display:inline-block;width:44px;height:6px;margin-left:6px;border-radius:3px;background:var(--code-bg);box-shadow:inset 0 0 0 1px var(--line);overflow:hidden;vertical-align:middle}
.dt-bar i{display:block;height:100%;background:var(--accent)}
`

const CSS = `.dt tbody tr{cursor:pointer}
.dt tbody tr:hover{background:var(--code-bg)}
.dt tbody th{font:inherit;text-transform:none;letter-spacing:0;color:var(--fg);border-bottom-color:var(--line)}
.dt th.dt-group{padding-top:12px;font-weight:600}
.dt .al-r{text-align:right;font-variant-numeric:tabular-nums;white-space:nowrap}
.dt .on{background:var(--accent-soft)}
.dt td.on{box-shadow:inset 0 0 0 1.5px var(--accent)}
.dt .chip{white-space:nowrap}
/* A chip in a selected row keeps its unselected colours, so its words keep their contrast. */
.dt .on .chip.tone-ok{background:linear-gradient(var(--ok-soft),var(--ok-soft)) var(--pane)}
.dt .on .chip.tone-warn{background:linear-gradient(var(--warn-soft),var(--warn-soft)) var(--pane)}
.dt .on .chip.tone-bad{background:linear-gradient(var(--danger-soft),var(--danger-soft)) var(--pane)}
.dt-wrap .tbl{container-type:inline-size}
.dt tbody tr.more-row{cursor:auto;background:none}
.dt tr:has(+.more-row)>*{border-bottom-color:transparent}
.dt tbody tr.on+.more-row,.dt tbody tr.on:hover{background:var(--accent-soft)}
.dt tr.on+.more-row .more-l{color:var(--fg)}
.dt .more.on{background:none}
.dt .more-row>td{padding:0 10px 6px}
.dt .more-row .more{position:sticky;left:10px;width:calc(100cqw - 20px);margin:0}
.dt-tally{display:flex;flex-wrap:wrap;gap:6px;margin:0 0 6px}
.dt-fields dl{display:grid;grid-template-columns:max-content 1fr;gap:4px 16px;margin:0 0 12px;padding:6px 8px;border-radius:var(--radius-sm);cursor:pointer}
.dt-fields dt{color:var(--muted)}
.dt-fields dd{margin:0}
.dt-fields .on{background:var(--accent-soft)}
.dt-fields dl:has(+.more){margin-bottom:0}
.dt-fields>.more{margin:0 0 12px 8px}
.dt-fields .more.on{background:none}
.dt-fields .on dt{color:var(--fg)}
`

export const css = CSS

/** A row has a fold when it says more than its cells show: details, a cell's note or a source. */
const folds = (b: TableBlock, r: DataRow) =>
  !!r.detail || !!r.source || b.columns.some((c) => cellOf(r, c.id)?.note)

export function render(b: TableBlock): BlockOut {
  const cols = b.columns
  const tallyHtml =
    b.tally !== undefined
      ? `<p class="dt-tally">${tally(b, b.tally)
          .map(
            (t) =>
              `<span class="chip tone-${t.tone}">${GLYPH[t.tone]} ${t.n} ${escapeHtml(t.word)}</span>`,
          )
          .join('')}</p>`
      : ''
  // The first value carries the row's link: the row name in a table, the first field in fields.
  const td = (r: DataRow, c: DataColumn, tag: string, first = tag === 'th') => {
    const cell = cellOf(r, c.id)
    const nid = `note-${r.id}.${c.id}`
    const note = cell?.note
      ? ` title="${escapeHtml(cell.note)}" aria-describedby="${escapeHtml(nid)}"`
      : ''
    // The row's name selects the row; every other cell selects itself.
    const attr = tag === 'th' ? ' scope="row"' : ` data-node="${escapeHtml(`${r.id}.${c.id}`)}"`
    return `<${tag}${attr}${numeric(kindOf(c)) ? ' class="al-r"' : ''}${note}>${cellHtml(b, c, cell)}${cell?.note ? `<sup aria-hidden="true">*</sup><span class="sr-only" id="${escapeHtml(nid)}">${escapeHtml(cell.note)}</span>` : ''}${first && r.href ? ` ${link(r.href, '↗', `Open ${rowTitle(b, r)}`)}` : ''}</${tag}>`
  }
  const controls = (r: DataRow) => (folds(b, r) ? ` aria-controls="more-${escapeHtml(r.id)}"` : '')
  let body: string
  if (b.layout === 'fields') {
    body = `<div class="dt-fields">${ordered(b)
      .map(
        ({ row: r }) =>
          `<dl data-node="${escapeHtml(r.id)}"${controls(r)}>${cols.map((c, i) => `<dt>${escapeHtml(c.title)}</dt>${td(r, c, 'dd', !i)}`).join('')}</dl>${folds(b, r) ? moreSlot(r.id) : ''}`,
      )
      .join('')}</div>`
  } else {
    const head = cols
      .map(
        (c) =>
          `<th scope="col"${numeric(kindOf(c)) ? ' class="al-r"' : ''}>${escapeHtml(c.title)}</th>`,
      )
      .join('')
    const rows = ordered(b)
      .map(
        ({ row: r, group: g }) =>
          `${g ? `<tr data-node="${escapeHtml(g.id)}"><th class="dt-group" scope="rowgroup" colspan="${cols.length}">${escapeHtml(g.title)}</th></tr>` : ''}<tr data-node="${escapeHtml(r.id)}"${controls(r)}>${cols.map((c, i) => td(r, c, i ? 'td' : 'th')).join('')}</tr>${folds(b, r) ? `<tr class="more-row"><td colspan="${cols.length}">${moreSlot(r.id)}</td></tr>` : ''}`,
      )
      .join('')
    body = `<div class="tbl"><table class="dt"><thead><tr>${head}</tr></thead><tbody>${rows}</tbody></table></div>`
  }
  const sections: Section[] = []
  const titles: Record<string, string> = {}
  const within: Record<string, string> = {}
  for (const { row: r, group: g } of ordered(b)) {
    if (g)
      sections.push({
        id: g.id,
        title: g.title,
        summary: `${g.rows.length} rows`,
        source: g.source,
        html: '',
      })
    const title = rowTitle(b, r)
    // The fold sits under the row, so it holds only what the row does not show: details and notes.
    const notes = cols.flatMap((c) => {
      titles[`${r.id}.${c.id}`] = `${title} · ${c.title}`
      within[`${r.id}.${c.id}`] = r.id
      const note = cellOf(r, c.id)?.note
      return note ? [`<li><b>${escapeHtml(c.title)}</b> ${escapeHtml(note)}</li>`] : []
    })
    sections.push({
      id: r.id,
      title,
      source: r.source,
      ...(!r.detail && !notes.length ? { label: 'Source' } : {}),
      html: folds(b, r)
        ? `<h2>${escapeHtml(title)}</h2>${prose(r.detail)}${notes.length ? `<ul class="cells">${notes.join('')}</ul>` : ''}`
        : '',
    })
  }
  return { left: `<div class="dt-wrap">${tallyHtml}${body}</div>`, sections, titles, within }
}

export function check(b: TableBlock, at: string): string[] {
  const errors = checkData(b, at)
  const col = b.tally === undefined ? undefined : b.columns.find((c) => c.id === b.tally)
  if (b.tally !== undefined && (!col || kindOf(col) !== 'state'))
    errors.push(
      `${at}: \`tally\` must name a state column; state columns: ${
        b.columns
          .filter((c) => kindOf(c) === 'state')
          .map((c) => c.id)
          .join(', ') || 'none'
      }`,
    )
  if (b.layout !== undefined && !(LAYOUTS as readonly string[]).includes(b.layout))
    errors.push(`${at}: \`layout\` must be table or fields`)
  if (b.groups) {
    const rows = new Set(b.rows.map((r) => r.id))
    const seen = new Set<string>()
    b.groups.forEach((g, i) => {
      const where = itemAt(at, 'groups', i, g)
      if (!g.rows.length) errors.push(`${where}: needs at least one row`)
      for (const id of g.rows) {
        if (!rows.has(id)) errors.push(`${where}: "${id}" is not a row id`)
        else if (seen.has(id)) errors.push(`${where}: row "${id}" is already in a group`)
        seen.add(id)
      }
    })
    const loose = [...rows].filter((id) => !seen.has(id))
    if (loose.length)
      errors.push(
        `${at}: with \`groups\`, every row is in one; not in a group: ${loose.join(', ')}`,
      )
  }
  return errors
}

/** The cells; rows and groups are sections. */
export function nodeIds(b: TableBlock): string[] {
  return cellIds(b)
}

/** A cell as markdown: the formatted text, a state's glyph, a delta's way, a link. */
function cellMd(b: TableBlock, c: DataColumn, cell: DataCell | undefined): string {
  if (!cell) return ''
  const k = kindOf(c)
  let text = format(c, cell)
  text = k === 'code' || k === 'version' ? codeSpan(text) : mdText(text)
  if (k === 'state') text = `${GLYPH[toneOf(cell.value, b.states) ?? 'skip']} ${text}`
  if (k === 'delta' && typeof cell.value === 'number') {
    const d = delta(c, cell.value)
    text = `${text}${d.way === 'none' ? '' : ` (${d.way})`}`
  }
  const href = cell.href ?? (k === 'link' ? String(cell.value) : undefined)
  return href && linkTarget(escapeHtml(href)) ? `[${text}](${mdTarget(href)})` : text
}

export function markdown(b: TableBlock): string {
  const cols = b.columns
  const notes = b.rows.flatMap((r) => [
    ...(r.detail ? [`- **${mdText(rowTitle(b, r))}**: ${mdLine(r.detail)}`] : []),
    ...cols.flatMap((c) => {
      const note = cellOf(r, c.id)?.note
      return note ? [`- **${mdText(rowTitle(b, r))} · ${mdText(c.title)}**: ${mdText(note)}`] : []
    }),
  ])
  const counts =
    b.tally === undefined
      ? ''
      : tally(b, b.tally)
          .map((t) => `${t.n} ${t.word}`)
          .join(' · ')
  const right = cols.map((c) => numeric(kindOf(c)))
  // A row's id sits on its first cell. Cell ids (`<row id>.<column id>`) are listed at the block's end.
  const grid = (rows: DataRow[]) =>
    mdTable(
      cols.map((c) => mdText(c.title)),
      rows.map((r) =>
        cols.map((c, i) =>
          i ? cellMd(b, c, cellOf(r, c.id)) : `${cellMd(b, c, cellOf(r, c.id))} ${idMark(r.id)}`,
        ),
      ),
      right,
    )
  let body: string
  if (b.layout === 'fields')
    body = ordered(b)
      .map(({ row: r }) =>
        cols
          .map(
            (c, i) =>
              `- **${mdText(c.title)}**: ${cellMd(b, c, cellOf(r, c.id))}${i ? '' : ` ${idMark(r.id)}`}`,
          )
          .join('\n'),
      )
      .join('\n\n')
  else if (groupsOf(b).length) {
    const all = ordered(b)
    body = parts(
      ...groupsOf(b).map((g) =>
        parts(
          `${idMark(g.id)}\n### ${mdText(g.title)}`,
          grid(all.filter((x) => g.rows.includes(x.row.id)).map((x) => x.row)),
        ),
      ),
    )
  } else body = grid(ordered(b).map((x) => x.row))
  return parts(counts, body, notes.join('\n'))
}

export default defineBlock<TableBlock>({
  type: 'table',
  category: 'data',
  tags: ['numbers', 'status', 'testing', 'ci', 'coverage', 'deps', 'api', 'risk', 'sdlc'],
  summary: 'Facts in rows and typed columns: test results, coverage, dependencies.',
  example: {
    id: 'tests',
    type: 'table',
    title: 'Test results',
    columns: [
      {
        id: 'suite',
        title: 'Suite',
      },
      {
        id: 'result',
        title: 'Result',
        kind: 'state',
      },
      {
        id: 'time',
        title: 'Time',
        kind: 'duration',
      },
      {
        id: 'change',
        title: 'vs main',
        kind: 'delta',
        unit: 's',
        better: 'lower',
      },
    ],
    rows: [
      {
        id: 'unit',
        cells: {
          suite: 'unit',
          result: 'pass',
          time: 12.4,
          change: -0.8,
        },
      },
      {
        id: 'e2e',
        cells: {
          suite: 'e2e',
          result: 'fail',
          time: 81,
          change: 6,
        },
        detail: '`answers.spec.ts:40` times out waiting for the send.',
      },
    ],
    tally: 'result',
  },
  shape,
  render,
  check,
  markdown,
  nodeIds,
  css,
})
