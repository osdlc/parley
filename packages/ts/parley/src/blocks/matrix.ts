/** Rows by columns as a grid on the left; one section per row listing its cells. */
import type { BlockOut, Source } from '../lib/doc.ts'
import { escapeHtml, linkTarget, oneOf, prose } from '../lib/doc.ts'
import type { ShapeOf } from '../lib/guard.ts'
import { itemAt, listOf, NODE } from '../lib/guard.ts'
import { idMark, loc, mdLine, mdTarget, mdText, parts, table } from '../lib/md-kit.ts'
import type { RenderContext } from './define.ts'
import type { BlockBase, CellState, MatrixAxis, MatrixBlock, MatrixCell } from './types.ts'
import { defineBlock } from './define.ts'

const AXIS = { ...NODE, title: 'string', 'detail?': 'string' } satisfies ShapeOf<MatrixAxis>

export const shape = {
  'rowsTitle?': 'string',
  'columnsTitle?': 'string',
  rows: listOf(AXIS),
  columns: listOf(AXIS),
  'cells?': listOf({
    row: 'string',
    column: 'string',
    state: 'string',
    'reason?': 'string',
    'hint?': 'string',
    'href?': 'string',
  } satisfies ShapeOf<MatrixCell>),
  'default?': 'string',
} satisfies ShapeOf<Omit<MatrixBlock, keyof BlockBase>>

export const STATES: CellState[] = ['valid', 'warn', 'error', 'skip']
const GLYPH: Record<CellState, string> = { valid: '✓', warn: '!', error: '✕', skip: '–' }

function cellMap(b: MatrixBlock) {
  const m = new Map<string, MatrixCell>()
  for (const c of b.cells ?? []) m.set(`${c.row}\u0000${c.column}`, c)
  return m
}

/**
 * An anchor for a cell's `href`: a web link opens in a new tab, a repo path in the file viewer,
 * `mailto:` and `#anchor` as written; nothing for a target the page cannot open. `label` names it
 * for a reader who cannot see the cell.
 */
function cellLink(href: string, label: string, text: string, cls: string): string {
  const t = linkTarget(escapeHtml(href))
  if (!t) return ''
  const aria = `aria-label="${escapeHtml(label)}"`
  if (t.kind === 'web')
    return `<a class="${cls}" href="${t.href}" target="_blank" rel="noopener" ${aria}>${text}</a>`
  const file = t.kind === 'repo' ? 'file-link ' : ''
  return `<a class="${file}${cls}" href="${t.href}" ${aria}>${text}</a>`
}

export function render(b: MatrixBlock, ctx?: RenderContext): BlockOut {
  const cells = cellMap(b)
  // A state `check` rejects renders as the default, so it never reaches a class name.
  const dflt = oneOf(b.default, STATES, 'skip')
  const at = (r: string, c: string) => {
    const cell = cells.get(`${r}\u0000${c}`) ?? { row: r, column: c, state: dflt }
    return { ...cell, state: oneOf(cell.state, STATES, dflt) }
  }
  // Questions the document asks about a column, so the header can lead the reader to them.
  const asked = (col: string) => (ctx?.doc.questions ?? []).filter((q) => q.about === col)
  const head = `<tr><th class="corner">${b.rowsTitle || b.columnsTitle ? `${escapeHtml(b.rowsTitle ?? '')}${b.rowsTitle && b.columnsTitle ? ' \\ ' : ''}${escapeHtml(b.columnsTitle ?? '')}` : ''}</th>${b.columns
    .map(
      (c) =>
        `<th class="ch" data-node="${escapeHtml(c.id)}" title="${escapeHtml(c.detail ?? '')}">${escapeHtml(c.title)}${asked(
          c.id,
        )
          .map(
            (q) =>
              `<a class="col-q" href="#q-${escapeHtml(q.id)}" data-nav-question="${escapeHtml(q.id)}" title="${escapeHtml(q.prompt)}" aria-label="${escapeHtml(`Question about ${c.title}: ${q.prompt}`)}">?</a>`,
          )
          .join('')}</th>`,
    )
    .join('')}</tr>`
  const body = b.rows
    .map(
      (r) =>
        `<tr data-node="${escapeHtml(r.id)}"><th class="rh">${escapeHtml(r.title)}</th>${b.columns
          .map((c) => {
            const cell = at(r.id, c.id)
            const tip = [cell.reason, cell.hint ? `→ ${cell.hint}` : ''].filter(Boolean).join(' ')
            return `<td class="cell ${cell.state}" title="${escapeHtml(`${r.title} × ${c.title}: ${cell.state}${tip ? '. ' + tip : ''}`)}">${GLYPH[cell.state]}${cell.href ? cellLink(cell.href, `${r.title} × ${c.title}: open link ${cell.href}`, '↗', 'cell-link') : ''}</td>`
          })
          .join('')}</tr>`,
    )
    .join('')
  const legend = `<div class="legend">${STATES.map((s) => `<span class="chip st-${s}">${GLYPH[s]} ${s}</span>`).join('')}</div>`
  const left = `<div class="matrix-wrap"><table class="matrix">${head}${body}</table>${legend}</div>`
  const sections = b.rows.map((r, i) => ({
    id: r.id,
    n: i + 1,
    title: r.title,
    source: r.source,
    html: `<h2>${i + 1}. ${escapeHtml(r.title)}</h2>${prose(r.detail)}<ul class="cells">${b.columns
      .map((c) => {
        const cell = at(r.id, c.id)
        return `<li><span class="chip st-${cell.state}">${GLYPH[cell.state]} ${cell.state}</span> <b>${escapeHtml(c.title)}</b>${cell.reason ? ` · ${escapeHtml(cell.reason)}` : ''}${cell.href ? ` · ${cellLink(cell.href, `Open ${c.title} link ${cell.href}`, `open ${escapeHtml(c.title)} link`, 'row-link')}` : ''}${cell.hint ? `<div class="hint-line">${escapeHtml(cell.hint)}</div>` : ''}</li>`
      })
      .join('')}</ul>`,
  }))
  const titles = Object.fromEntries(b.columns.map((c) => [c.id, c.title]))
  // A column spans every row, so a question about it sits under the first row.
  const within = b.rows[0] ? Object.fromEntries(b.columns.map((c) => [c.id, b.rows[0]!.id])) : {}
  return { left, sections, titles, within }
}

export function check(b: MatrixBlock, at: string): string[] {
  const errors: string[] = []
  if (!b.rows.length) errors.push(`${at}: needs at least one row`)
  if (!b.columns.length) errors.push(`${at}: needs at least one column`)
  const rows = new Set(b.rows.map((r) => r.id))
  const cols = new Set(b.columns.map((c) => c.id))
  const seen = new Set<string>()
  ;(b.cells ?? []).forEach((c, i) => {
    const where = itemAt(at, 'cells', i, c)
    if (!rows.has(c.row)) errors.push(`${where}: \`row\` "${c.row}" is not a row id`)
    if (!cols.has(c.column)) errors.push(`${where}: \`column\` "${c.column}" is not a column id`)
    if (!STATES.includes(c.state))
      errors.push(`${where}: \`state\` must be valid, warn, error or skip`)
    const k = `${c.row}×${c.column}`
    if (seen.has(k)) errors.push(`${where}: cell ${k} is listed twice`)
    seen.add(k)
    if (c.href !== undefined && !linkTarget(c.href))
      errors.push(
        `${where}: \`href\` must be an http or https link, mailto:, a #anchor or a repo path; other schemes cannot be opened`,
      )
    if ((c.state === 'warn' || c.state === 'error') && !c.reason)
      errors.push(`${where}: the cell is ${c.state}, so say why in \`reason\``)
  })
  if (b.default && !STATES.includes(b.default))
    errors.push(`${at}: \`default\` must be valid, warn, error or skip`)
  return errors
}

export function nodeIds(b: MatrixBlock): string[] {
  return (b.columns ?? []).map((c) => c.id)
}

const MARK: Record<CellState, string> = { valid: '✓', warn: '⚠', error: '✗', skip: '–' }

export function markdown(b: MatrixBlock): string {
  const cells = cellMap(b)
  const rows = b.rows.map((r) => [
    `${mdText(r.title)} ${idMark(r.id)}`,
    ...b.columns.map((c) => MARK[cells.get(`${r.id}\u0000${c.id}`)?.state ?? b.default ?? 'skip']),
  ])
  // The link, when the cell has one, is the name: a bare "link" says nothing (MD059).
  const cellName = (c: MatrixCell) => {
    const name = `${mdText(b.rows.find((r) => r.id === c.row)?.title ?? c.row)} × ${mdText(b.columns.find((x) => x.id === c.column)?.title ?? c.column)}`
    return c.href && linkTarget(escapeHtml(c.href))
      ? `[${name}](${mdTarget(c.href)})`
      : `**${name}**`
  }
  const notes = (b.cells ?? [])
    .filter((c) => c.reason || c.hint || c.href)
    .map(
      (c) =>
        `- ${cellName(c)} ${MARK[c.state]}${c.reason ? ` ${mdText(c.reason)}` : ''}${c.hint ? ` _${mdText(c.hint)}_` : ''}`,
    )
  // A row's or a column's detail and source, which the page shows with it.
  const axis = (
    label: string,
    list: { title: string; detail?: string; source?: Source | Source[] }[],
  ) =>
    list.some((x) => x.detail || x.source)
      ? parts(
          `${label}:`,
          list
            .filter((x) => x.detail || x.source)
            .map(
              (x) =>
                `- **${mdText(x.title)}**${x.detail ? `: ${mdLine(x.detail)}` : ''}${x.source ? ` ${loc(x.source)}` : ''}`,
            )
            .join('\n'),
        )
      : ''
  const rowNotes = axis(b.rowsTitle ? mdText(b.rowsTitle) : 'Rows', b.rows)
  const colNotes = axis(b.columnsTitle ? mdText(b.columnsTitle) : 'Columns', b.columns)
  return parts(
    table(
      [
        `${mdText(b.rowsTitle ?? '')} \\ ${mdText(b.columnsTitle ?? '')}`.trim(),
        ...b.columns.map((c) => `${mdText(c.title)} ${idMark(c.id)}`),
      ],
      rows,
    ),
    '✓ valid · ⚠ warn · ✗ error · – skip',
    rowNotes,
    colNotes,
    // Two lists with only a blank line between them are one loose list, so a label splits them.
    notes.length && (rowNotes || colNotes) ? parts('Cells:', notes.join('\n')) : notes.join('\n'),
  )
}

export default defineBlock<MatrixBlock>({
  type: 'matrix',
  category: 'data',
  tags: ['status', 'comparison', 'compat'],
  summary: 'Rows by columns, each cell a state.',
  example: {
    id: 'support',
    type: 'matrix',
    rows: [
      {
        id: 'search',
        title: 'search',
      },
    ],
    columns: [
      {
        id: 'small',
        title: 'Small model',
      },
    ],
    cells: [
      {
        row: 'search',
        column: 'small',
        state: 'valid',
      },
    ],
  },
  shape,
  render,
  check,
  markdown,
  nodeIds,
})
