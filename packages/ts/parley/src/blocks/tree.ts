/** An indented tree with measure columns; a node with children folds with native `<details>`. */
import type { BlockOut, Section } from '../lib/doc.ts'
import { escapeHtml, linkHtml, linkTarget, moreSlot, prose } from '../lib/doc.ts'
import {
  CELL,
  cellOf,
  checkData,
  DATA_SHAPE_OPTIONAL,
  type DataColumn,
  format,
  kindOf,
  numberAt,
  numeric,
  toneOf,
} from '../lib/data.ts'
import type { ShapeOf } from '../lib/guard.ts'
import { itemAt, listOf, NODE } from '../lib/guard.ts'
import { codeSpan, idMark, mdTarget, mdText, parts } from '../lib/md-kit.ts'
import { cellHtml, stateChip } from './table.ts'
import type { BlockBase, TreeBlock, TreeNode } from './types.ts'
import { defineBlock } from './define.ts'

export const shape = {
  nodes: listOf({
    ...NODE,
    title: 'string',
    'parent?': 'string',
    'state?': 'string',
    'cells?': { record: { either: ['scalar', { shape: CELL }] } },
    'detail?': 'string',
    'href?': 'string',
  } satisfies ShapeOf<TreeNode>),
  'columns?': DATA_SHAPE_OPTIONAL['columns?'],
  'states?': DATA_SHAPE_OPTIONAL['states?'],
  'bar?': 'string',
  'open?': 'number',
} satisfies ShapeOf<Omit<TreeBlock, keyof BlockBase>>

const nodesOf = (b: TreeBlock) => (Array.isArray(b.nodes) ? b.nodes : [])
const columnsOf = (b: TreeBlock): DataColumn[] => (Array.isArray(b.columns) ? b.columns : [])

interface Entry {
  node: TreeNode
  depth: number
  /** How many children follow it, one level down. */
  kids: number
}

/**
 * The nodes in tree order, each once: a node, then its children in the order written. A node
 * whose `parent` is missing or is itself is a root. Nodes under a parent loop are reached from no
 * root; they come last as roots, and `loose` holds them. Linear, with no recursion, so a deep tree
 * cannot overflow the stack. A second node with the same id is never a parent.
 */
function walk(b: TreeBlock): { order: Entry[]; loose: Set<TreeNode> } {
  const nodes = nodesOf(b)
  const byId = new Map<string, TreeNode>()
  for (const n of nodes) if (!byId.has(n.id)) byId.set(n.id, n)
  const kids = new Map<TreeNode, TreeNode[]>()
  const roots: TreeNode[] = []
  for (const n of nodes) {
    const up = n.parent === undefined || n.parent === n.id ? undefined : byId.get(n.parent)
    if (!up) roots.push(n)
    else if (kids.has(up)) kids.get(up)!.push(n)
    else kids.set(up, [n])
  }
  const order: Entry[] = []
  const seen = new Set<TreeNode>()
  const loose = new Set<TreeNode>()
  const from = (start: TreeNode[], into?: Set<TreeNode>) => {
    const todo = start.map((node) => ({ node, depth: 0 })).reverse()
    for (let at = todo.pop(); at; at = todo.pop()) {
      if (seen.has(at.node)) continue
      seen.add(at.node)
      into?.add(at.node)
      const below = kids.get(at.node) ?? []
      order.push({ node: at.node, depth: at.depth, kids: below.length })
      for (let i = below.length - 1; i >= 0; i--)
        todo.push({ node: below[i]!, depth: at.depth + 1 })
    }
  }
  from(roots)
  for (const n of nodes) if (!seen.has(n)) from([n], loose)
  return { order, loose }
}

/** Bar widths are a share of the largest value in the bar column. */
function bars(b: TreeBlock): (n: TreeNode) => number | undefined {
  const col = columnsOf(b).find((c) => c.id === b.bar)
  if (!col || kindOf(col) === 'percent') return () => undefined
  let top = 0
  for (const n of nodesOf(b)) top = Math.max(top, numberAt(n, col.id) ?? 0)
  return (n) => {
    const v = numberAt(n, col.id)
    return v === undefined || v <= 0 ? undefined : Math.round((v / top) * 100)
  }
}

function row(b: TreeBlock, n: TreeNode, bar: number | undefined): string {
  const title = escapeHtml(n.title)
  const cells = columnsOf(b)
    .map((c) => {
      const cell = cellOf(n, c.id)
      if (!cell) return `<span class="tr-c"></span>`
      const bar_ =
        c.id === b.bar && bar !== undefined
          ? `<span class="dt-bar" aria-hidden="true"><i style="width:${bar}%"></i></span>`
          : ''
      // The column name is read out with the value; the header row is a sighted aid.
      return `<span class="tr-c${numeric(kindOf(c)) ? ' al-r' : ''}"><span class="sr-only">${escapeHtml(c.title)}: </span>${cellHtml(b, c, cell)}${bar_}</span>`
    })
    .join('')
  const state = n.state ? ` ${stateChip(b, n.state, escapeHtml(n.state))}` : ''
  return `<div class="tr-row" data-node="${escapeHtml(n.id)}"><span class="tr-t">${n.href ? linkHtml(title, escapeHtml(n.href)) : title}${state}</span>${cells}</div>`
}

/**
 * Each node is a `li`: its row, its detail slot, then for a folder a `details` whose only control
 * is a small arrow, so selecting a row never folds it and its detail shows when it is folded.
 */
function list(b: TreeBlock, order: Entry[]): string {
  const bar = bars(b)
  const levels = b.open ?? Infinity
  const open: number[] = []
  let out = ''
  for (const { node: n, depth, kids } of order) {
    while (open.length && open[open.length - 1]! >= depth) {
      out += '</ul></details></li>'
      open.pop()
    }
    out += `<li style="--d:${depth}">${row(b, n, bar(n))}<div class="tr-more">${moreSlot(n.id)}</div>`
    if (kids) {
      out += `<details${depth < levels ? ' open' : ''}><summary class="tr-fold"><span class="sr-only">Fold ${escapeHtml(n.title)}</span></summary><ul>`
      open.push(depth)
    } else out += '</li>'
  }
  return out + '</ul></details></li>'.repeat(open.length)
}

const CSS = `.tr{overflow-x:auto}
.tr ul{list-style:none;margin:0;padding:0}
.tr li{position:relative}
.tr-head,.tr-row{display:flex;align-items:baseline;gap:8px;min-width:max-content;box-sizing:border-box}
.tr-head{padding:0 6px;font-size:12px;color:var(--muted);border-bottom:1px solid var(--line)}
.tr-row{min-height:30px;padding:4px 6px 4px calc(var(--d,0)*18px + 6px);border-bottom:1px solid var(--line);cursor:pointer}
.tr-row::before,.tr-head::before{content:'';flex:none;width:6px;margin:0 6px}
.tr-row:hover{background:var(--code-bg)}
.tr-row.on{background:var(--accent-soft);box-shadow:inset 0 0 0 1.5px var(--accent)}
.tr-fold{position:absolute;top:0;left:calc(var(--d,0)*18px + 6px);width:18px;height:30px;cursor:pointer;list-style:none}
.tr-fold::-webkit-details-marker{display:none}
.tr-fold::before{content:'';position:absolute;left:6px;top:11px;width:6px;height:6px;border:solid var(--muted);border-width:0 1.5px 1.5px 0;transform:rotate(-45deg)}
details[open]>.tr-fold::before{transform:rotate(45deg)}
.tr-fold:focus-visible{outline:2px solid var(--accent);border-radius:4px}
.tr-more{padding-left:calc(var(--d,0)*18px + 30px)}
.tr-t{flex:1;min-width:14em;overflow-wrap:anywhere}
.tr-t .chip{margin-left:6px;white-space:nowrap}
.tr-c{flex:none;width:8rem;overflow-wrap:anywhere}
.tr-c.al-r{text-align:right;font-variant-numeric:tabular-nums;white-space:nowrap}
`

export const css = CSS

export function render(b: TreeBlock): BlockOut {
  const { order } = walk(b)
  const cols = columnsOf(b)
  const head = cols.length
    ? `<div class="tr-head"><span class="tr-t"></span>${cols.map((c) => `<span class="tr-c${numeric(kindOf(c)) ? ' al-r' : ''}">${escapeHtml(c.title)}</span>`).join('')}</div>`
    : ''
  const sections: Section[] = order.map(({ node: n }) => ({
    id: n.id,
    title: n.title,
    source: n.source,
    html: n.detail ? `<h2>${escapeHtml(n.title)}</h2>${prose(n.detail)}` : '',
  }))
  return { left: `<div class="tr">${head}<ul>${list(b, order)}</ul></div>`, sections }
}

export function check(b: TreeBlock, at: string): string[] {
  const nodes = nodesOf(b)
  const errors = checkData(
    {
      columns: columnsOf(b),
      rows: nodes.map((n) => ({ ...n, cells: n.cells ?? {} })),
      ...(b.states ? { states: b.states } : {}),
    },
    at,
    true,
  )
  const ids = new Set(nodes.map((n) => n.id))
  const { loose } = walk(b)
  nodes.forEach((n, i) => {
    const where = itemAt(at, 'nodes', i, n)
    if (n.parent === n.id) errors.push(`${where}: \`parent\` is the node itself`)
    else if (n.parent !== undefined && !ids.has(n.parent))
      errors.push(`${where}: \`parent\` "${n.parent}" is not a node id`)
    else if (loose.has(n))
      errors.push(`${where}: \`parent\` leads into a loop; a tree has no loops`)
    if (n.state !== undefined && !toneOf(n.state, b.states))
      errors.push(
        `${where}: \`state\` "${n.state}" has no tone; map it in \`states\` to ok, warn, bad or skip`,
      )
  })
  if (b.bar !== undefined) {
    const col = columnsOf(b).find((c) => c.id === b.bar)
    if (!col || !numeric(kindOf(col)))
      errors.push(
        `${at}: \`bar\` must name a number column; number columns: ${
          columnsOf(b)
            .filter((c) => numeric(kindOf(c)))
            .map((c) => c.id)
            .join(', ') || 'none'
        }`,
      )
  }
  if (b.open !== undefined && !(Number.isInteger(b.open) && b.open >= 0))
    errors.push(`${at}: \`open\` must be a whole number, 0 or more`)
  return errors
}

function line(b: TreeBlock, { node: n, depth }: Entry): string {
  const target = n.href && linkTarget(escapeHtml(n.href)) ? mdTarget(n.href) : undefined
  const cells = columnsOf(b)
    .flatMap((c) => {
      const text = format(c, cellOf(n, c.id))
      return text ? [`${mdText(c.title)}: ${mdText(text)}`] : []
    })
    .join(', ')
  const more = n.detail?.trim().split('\n')[0]
  const title = mdText(n.title)
  const head = `${'  '.repeat(depth)}- ${target ? `[${title}](${target})` : title}`
  return `${head}${n.state ? ` ${codeSpan(n.state)}` : ''}${cells ? ` (${cells})` : ''}${more ? ` — ${mdText(more)}` : ''} ${idMark(n.id)}`
}

export function markdown(b: TreeBlock): string {
  return parts(
    walk(b)
      .order.map((e) => line(b, e))
      .join('\n'),
  )
}

export default defineBlock<TreeBlock>({
  type: 'tree',
  category: 'structure',
  tags: ['files', 'perf', 'sql', 'sdlc'],
  summary: 'An indented tree with measure columns: file trees, bundle trees, query plans.',
  example: {
    id: 'files',
    type: 'tree',
    title: 'Files changed',
    columns: [
      {
        id: 'size',
        title: 'Size',
        kind: 'bytes',
        unit: 'B',
      },
    ],
    states: {
      added: 'ok',
      deleted: 'bad',
      modified: 'warn',
    },
    nodes: [
      {
        id: 'f-src',
        title: 'src/blocks',
      },
      {
        id: 'f-table',
        parent: 'f-src',
        title: 'table.ts',
        state: 'added',
        cells: {
          size: 6100,
        },
      },
    ],
    bar: 'size',
  },
  shape,
  render,
  check,
  markdown,
  css,
})
