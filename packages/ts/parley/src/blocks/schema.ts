/** Tables as cards in the reading column, grouped by domain; a card's fold holds its columns. */
import type { BlockOut } from '../lib/doc.ts'
import { escapeHtml, moreSlot, numberText, oneOf, prose } from '../lib/doc.ts'
import type { ShapeOf } from '../lib/guard.ts'
import { itemAt, listOf, NODE } from '../lib/guard.ts'
import { codeSpan, idMark, loc, mdLine, mdText, para, parts, table } from '../lib/md-kit.ts'
import { REF } from './annotated-text.ts'
import type {
  BlockBase,
  Column,
  Index,
  Ref,
  Relation,
  SchemaBlock,
  Table,
  TableGroup,
} from './types.ts'
import { defineBlock } from './define.ts'

const COLUMN = {
  'id?': 'string',
  'source?': 'any',
  name: 'string',
  type: 'string',
  'nullable?': 'boolean',
  'default?': 'scalar',
  'pk?': 'boolean',
  'references?': { shape: REF },
  'flags?': { list: 'string' },
  'purpose?': 'string',
} satisfies ShapeOf<Column>

const INDEX = {
  'id?': 'string',
  'source?': 'any',
  name: 'string',
  columns: { list: 'string' },
  'unique?': 'boolean',
  'where?': 'string',
  'purpose?': 'string',
} satisfies ShapeOf<Index>

export const shape = {
  'dialect?': 'string',
  tables: listOf({
    ...NODE,
    name: 'string',
    'schema?': 'string',
    purpose: 'string',
    columns: listOf(COLUMN),
    'primaryKey?': { list: 'string' },
    'indexes?': listOf(INDEX),
    'rows?': 'number',
    'notes?': { list: 'string' },
  } satisfies ShapeOf<Table>),
  'relations?': listOf({
    ...NODE,
    from: { shape: REF },
    to: { shape: REF },
    cardinality: 'string',
    'detail?': 'string',
  } satisfies ShapeOf<Relation>),
  'groups?': listOf({
    ...NODE,
    title: 'string',
    tables: { list: 'string' },
  } satisfies ShapeOf<TableGroup>),
} satisfies ShapeOf<Omit<SchemaBlock, keyof BlockBase>>

const ref = (r: Ref) => `${r.table}.${r.column}`
export const CARDINALITIES = ['1-1', '1-n', 'n-n'] as const
const colId = (t: Table, c: Column) => c.id || `${t.id}.${c.name}`

function derivedRelations(b: SchemaBlock): Relation[] {
  if (b.relations) return b.relations
  const rels: Relation[] = []
  for (const t of b.tables) {
    for (const c of t.columns) {
      if (!c.references) continue
      const unique = c.pk || c.flags?.includes('unique')
      rels.push({
        id: `rel-${t.name}-${c.name}`,
        from: { table: t.name, column: c.name },
        to: c.references,
        cardinality: unique ? '1-1' : '1-n',
      })
    }
  }
  return rels
}

function columnRow(t: Table, c: Column): string {
  const flags = [
    c.pk ? 'pk' : '',
    c.nullable === false || c.pk ? 'not null' : 'null',
    ...(c.flags ?? []),
  ].filter(Boolean)
  return `<tr data-node="${escapeHtml(colId(t, c))}"><td class="mono">${escapeHtml(c.name)}</td><td class="mono">${escapeHtml(c.type)}${c.default != null ? `<br><span class="muted">= ${escapeHtml(String(c.default))}</span>` : ''}</td><td><span class="chips">${flags.map((f) => `<span class="chip">${escapeHtml(f)}</span>`).join('')}</span></td><td>${c.references ? `<span class="xref" data-select="${escapeHtml(c.references.table)}">${escapeHtml(ref(c.references))}</span>` : ''}${c.purpose ? `<div class="muted">${escapeHtml(c.purpose)}</div>` : ''}</td></tr>`
}

function tableHtml(t: Table, rels: Relation[]): string {
  const out = rels.filter((r) => r.from.table === t.name)
  const inc = rels.filter((r) => r.to.table === t.name)
  const relLine = (r: Relation, other: Ref, mine: Ref) =>
    `<li><code>${escapeHtml(mine.column)}</code> <span class="arrow">${escapeHtml(r.cardinality)}</span> <span class="xref" data-select="${escapeHtml(other.table)}">${escapeHtml(ref(other))}</span>${r.detail ? ` <span class="muted">— ${escapeHtml(r.detail)}</span>` : ''}</li>`
  return `<h2 class="mono">${escapeHtml(t.schema ? `${t.schema}.${t.name}` : t.name)}</h2>
<div class="kicker">${t.rows != null ? `~${numberText(t.rows)} rows · ` : ''}${t.columns.length} columns${t.primaryKey ? ` · pk (${escapeHtml(t.primaryKey.join(', '))})` : ''}</div>
${prose(t.purpose)}
<section><h3 class="sub">Columns</h3><table><thead><tr><th>Name</th><th>Type</th><th>Flags</th><th>References · purpose</th></tr></thead><tbody>${t.columns.map((c) => columnRow(t, c)).join('')}</tbody></table></section>
${t.indexes?.length ? `<section><h3 class="sub">Indexes</h3><table><thead><tr><th>Name</th><th>Columns</th><th>Purpose</th></tr></thead><tbody>${t.indexes.map((i) => `<tr><td class="mono">${escapeHtml(i.name)}${i.unique ? ' <span class="chip">unique</span>' : ''}</td><td class="mono">(${escapeHtml(i.columns.join(', '))})${i.where ? `<br><span class="muted">where ${escapeHtml(i.where)}</span>` : ''}</td><td>${escapeHtml(i.purpose ?? '')}</td></tr>`).join('')}</tbody></table></section>` : ''}
${out.length || inc.length ? `<section><h3 class="sub">Relations</h3><ul>${out.map((r) => relLine(r, r.to, r.from)).join('')}${inc.map((r) => relLine(r, r.from, r.to)).join('')}</ul></section>` : ''}
${t.notes?.map((n) => `<div class="warn">${escapeHtml(n)}</div>`).join('') ?? ''}`
}

export function render(b: SchemaBlock): BlockOut {
  const rels = derivedRelations(b)
  const byName = new Map(b.tables.map((t) => [t.name, t]))
  const groups = [...(b.groups ?? [])]
  const grouped = new Set(groups.flatMap((g) => g.tables))
  const rest = b.tables.filter((t) => !grouped.has(t.name)).map((t) => t.name)
  if (rest.length)
    groups.push({ id: `${b.id}-other`, title: groups.length ? 'Other' : 'Tables', tables: rest })
  const card = (t: Table) =>
    `<div class="card" data-node="${escapeHtml(t.id)}"><div class="name">${escapeHtml(t.name)}</div><div class="purpose">${prose(t.purpose.split(/\n/)[0]).replace(/^<p>|<\/p>$/g, '')}</div><div class="meta">${t.columns.length} cols${t.rows != null ? ` · ~${numberText(t.rows)} rows` : ''}${t.columns.some((c) => c.references) ? ` · ${t.columns.filter((c) => c.references).length} fk` : ''}</div>${moreSlot(t.id)}</div>`
  const left = `
${groups
  .map(
    (g) =>
      `<div class="group"><h2>${escapeHtml(g.title)}</h2><div class="cards">${g.tables
        .map((n) => byName.get(n))
        .filter((t): t is Table => !!t)
        .map(card)
        .join('')}</div></div>`,
  )
  .join('')}
${rels.length ? `<div class="group"><h2>Relations</h2><div class="rels">${rels.map((r) => `<div class="rel" data-select="${escapeHtml(r.from.table)}"><span>${escapeHtml(ref(r.from))}</span> <span class="arrow">${{ '1-1': '=', '1-n': '»', 'n-n': '«»' }[oneOf(r.cardinality, CARDINALITIES, '1-1')]}</span> <span>${escapeHtml(ref(r.to))}</span></div>`).join('')}</div></div>` : ''}`
  // With groups, the contents tree nests each table under its group.
  const groupOf = new Map(
    b.groups?.length ? groups.flatMap((g) => g.tables.map((n) => [n, g.title] as const)) : [],
  )
  const sections = b.tables.map((t) => ({
    id: t.id,
    title: t.name,
    summary: t.purpose,
    group: groupOf.get(t.name),
    html: tableHtml(t, rels),
    source: t.source,
  }))
  const titles = Object.fromEntries(
    b.tables.flatMap((t) => t.columns.map((c) => [colId(t, c), `${t.name}.${c.name}`])),
  )
  const within = Object.fromEntries(
    b.tables.flatMap((t) => t.columns.map((c) => [colId(t, c), t.id])),
  )
  return { left, sections, titles, within }
}

export function check(b: SchemaBlock, at: string): string[] {
  const errors: string[] = []
  if (!b.tables.length) errors.push(`${at}: needs at least one table`)
  const tables = new Map(b.tables.map((t) => [t.name, t]))
  b.tables.forEach((t, i) => {
    const table = itemAt(at, 'tables', i, t)
    const cols = new Set(t.columns.map((c) => c.name))
    t.columns.forEach((c, j) => {
      // A block may hold part of a schema; only a reference into a table it does hold is checked.
      const target = c.references && tables.get(c.references.table)
      if (c.references && target && !target.columns.some((x) => x.name === c.references!.column))
        errors.push(
          `${itemAt(table, 'columns', j, c)}: \`references\` ${ref(c.references)}, which does not exist`,
        )
    })
    for (const k of t.primaryKey ?? [])
      if (!cols.has(k)) errors.push(`${table}: \`primaryKey\` names "${k}", which is not a column`)
    ;(t.indexes ?? []).forEach((ix, j) => {
      for (const k of ix.columns)
        if (!cols.has(k))
          errors.push(
            `${itemAt(table, 'indexes', j, ix)}: \`columns\` names "${k}", which is not a column`,
          )
    })
  })
  ;(b.groups ?? []).forEach((g, i) => {
    for (const n of g.tables)
      if (!tables.has(n))
        errors.push(`${itemAt(at, 'groups', i, g)}: \`tables\` names "${n}", which is not a table`)
  })
  ;(b.relations ?? []).forEach((r, i) => {
    const where = itemAt(at, 'relations', i, r)
    if (!oneOf(r.cardinality, CARDINALITIES, undefined))
      errors.push(`${where}: \`cardinality\` must be 1-1, 1-n or n-n`)
    for (const [k, end] of [
      ['from', r.from],
      ['to', r.to],
    ] as const)
      if (!tables.get(end.table)?.columns.some((c) => c.name === end.column))
        errors.push(`${where}: \`${k}\` ${ref(end)} does not exist`)
  })
  return errors
}

/** Node ids this block owns beyond its sections: columns and relations. */
export function nodeIds(b: SchemaBlock): string[] {
  return [
    ...b.tables.flatMap((t) => t.columns.map((c) => colId(t, c))),
    ...(b.relations ?? []).map((r) => r.id),
    ...(b.groups ?? []).map((g) => g.id),
  ]
}

export function markdown(b: SchemaBlock): string {
  const rels = derivedRelations(b)
  const tables = b.tables.map((t) => {
    const rows = t.columns.map((c) => [
      `${codeSpan(c.name)} ${idMark(colId(t, c))}`,
      mdText(c.type),
      c.nullable ? 'null' : 'not null',
      c.default == null ? '' : mdText(String(c.default)),
      [
        c.pk || t.primaryKey?.includes(c.name) ? 'PK' : '',
        c.references ? `→ ${mdText(`${c.references.table}.${c.references.column}`)}` : '',
        ...(c.flags ?? []).map(mdText),
      ]
        .filter(Boolean)
        .join(' '),
      c.purpose ? mdText(c.purpose) : '',
    ])
    const idx = (t.indexes ?? []).map(
      (i) =>
        `- ${codeSpan(i.name)} on ${i.columns.map(mdText).join(', ')}${i.unique ? ' (unique)' : ''}${i.where ? ` where ${codeSpan(i.where)}` : ''}${i.purpose ? ` — ${mdText(i.purpose)}` : ''}`,
    )
    return parts(
      `${idMark(t.id)}\n### ${mdText(`${t.schema ? `${t.schema}.` : ''}${t.name}`)}${t.rows != null ? ` _(~${t.rows} rows)_` : ''}${t.source ? ` ${loc(t.source)}` : ''}`,
      para(t.purpose),
      table(['Column', 'Type', 'Null', 'Default', 'Keys', 'Purpose'], rows),
      idx.length ? `Indexes:\n\n${idx.join('\n')}` : '',
      ...(t.notes ?? []).map((n) => `> ${mdText(n)}`),
    )
  })
  const relations = rels.length
    ? parts(
        '### Relations',
        rels
          .map(
            (r) =>
              `- ${mdText(`${r.from.table}.${r.from.column}`)} → ${mdText(`${r.to.table}.${r.to.column}`)} (${r.cardinality})${r.detail ? ` — ${mdLine(r.detail)}` : ''}${b.relations ? ` ${idMark(r.id)}` : ''}`,
          )
          .join('\n'),
      )
    : ''
  return parts(...tables, relations)
}

export default defineBlock<SchemaBlock>({
  type: 'schema',
  category: 'structure',
  tags: ['db', 'sql'],
  summary: 'Database tables, columns, keys and relations.',
  example: {
    id: 'tables',
    type: 'schema',
    tables: [
      {
        id: 'orders',
        name: 'orders',
        purpose: 'One row per order.',
        columns: [
          {
            name: 'id',
            type: 'bigint',
            pk: true,
          },
        ],
      },
    ],
  },
  shape,
  render,
  check,
  markdown,
  nodeIds,
})
