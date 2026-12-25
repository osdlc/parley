/**
 * A question's options scored against weighted criteria: a table on the left, one section per
 * criterion and one per option column.
 */
import type { BlockOut, Question } from '../lib/doc.ts'
import { escapeHtml, oneOf, prose } from '../lib/doc.ts'
import type { ShapeOf } from '../lib/guard.ts'
import { isObject, itemAt, listOf, NODE } from '../lib/guard.ts'
import { idMark, mdLine, mdText, parts, table } from '../lib/md-kit.ts'
import type { RenderContext } from './define.ts'
import { numberShown } from './metrics.ts'
import type { BlockBase, Criterion, Score, TradeoffsBlock } from './types.ts'
import { defineBlock } from './define.ts'
import { STORE_QUESTION } from './question.ts'

const SCALE = {
  min: 'number',
  max: 'number',
  'better?': 'string',
} satisfies ShapeOf<NonNullable<TradeoffsBlock['scale']>>

export const shape = {
  question: 'string',
  'scale?': { shape: SCALE },
  criteria: listOf({
    ...NODE,
    title: 'string',
    'weight?': 'number',
    'detail?': 'string',
  } satisfies ShapeOf<Criterion>),
  scores: listOf({
    criterion: 'string',
    option: 'string',
    score: 'number',
    'reason?': 'string',
  } satisfies ShapeOf<Score>),
} satisfies ShapeOf<Omit<TradeoffsBlock, keyof BlockBase>>

export const SCALE_BETTER = ['higher', 'lower'] as const

const finite = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n)
const key = (criterion: string, option: string) => `${criterion}\u0000${option}`

/** The question `id` names, in the document's `questions` or a `question` block. */
function findQuestion(doc: unknown, id: string): Question | undefined {
  if (!isObject(doc)) return undefined
  const list = (v: unknown) => (Array.isArray(v) ? (v as unknown[]) : [])
  const all = [
    ...list(doc.questions),
    ...list(doc.blocks).flatMap((b) =>
      isObject(b) && b.type === 'question' ? list(b.questions) : [],
    ),
  ]
  return all.find((q) => isObject(q) && q.id === id) as Question | undefined
}

/**
 * Whether every question and option in the document can be read by id. When one cannot, its own
 * error already says so, and this block does not judge the question it names.
 */
function questionsReadable(doc: unknown): boolean {
  if (!isObject(doc)) return false
  const named = (v: unknown) => isObject(v) && typeof v.id === 'string' && v.id !== ''
  const fine = (qs: unknown) =>
    Array.isArray(qs) &&
    qs.every(
      (q) =>
        named(q) &&
        (q.options === undefined || (Array.isArray(q.options) && q.options.every(named))),
    )
  if (doc.questions !== undefined && !fine(doc.questions)) return false
  return (Array.isArray(doc.blocks) ? doc.blocks : []).every(
    (b) => !isObject(b) || b.type !== 'question' || fine(b.questions),
  )
}

interface Col {
  /** The option id. */
  id: string
  title: string
}

/** An option column's item id: scoped to the block, so two blocks can weigh one question. */
export const columnId = (b: TradeoffsBlock, option: string) => `${b.id}.${option}`

/** The option columns: the question's options, or, when it has none, the options the scores name. */
function columns(b: TradeoffsBlock, q: Question | undefined): Col[] {
  const opts = (Array.isArray(q?.options) ? q.options : []).filter(
    (o) => isObject(o) && typeof o.id === 'string',
  )
  if (opts.length)
    return opts.map((o) => ({ id: o.id, title: typeof o.title === 'string' ? o.title : o.id }))
  return [...new Set(b.scores.map((s) => s.option))].map((id) => ({ id, title: id }))
}

function scaleOf(b: TradeoffsBlock) {
  const s = isObject(b.scale) ? b.scale : undefined
  const min = finite(s?.min) ? s.min : 1
  const max = finite(s?.max) && s.max > min ? s.max : min + 4
  return { min, max, better: oneOf(s?.better, SCALE_BETTER, 'higher') }
}

const weightOf = (c: Criterion) => (finite(c.weight) ? c.weight : 1)

interface Tally {
  cols: Col[]
  scores: Map<string, Score>
  totals: number[]
  /** Indexes of the columns with the best total. */
  best: number[]
  question: Question | undefined
}

function tally(b: TradeoffsBlock, ctx: RenderContext): Tally {
  const question = findQuestion(ctx.doc, b.question)
  const cols = columns(b, question)
  const scores = new Map(b.scores.map((s) => [key(s.criterion, s.option), s]))
  const totals = cols.map((o) =>
    b.criteria.reduce((sum, c) => {
      const s = scores.get(key(c.id, o.id))?.score
      return finite(s) ? sum + weightOf(c) * s : sum
    }, 0),
  )
  const lower = scaleOf(b).better === 'lower'
  const top = totals.length ? (lower ? Math.min(...totals) : Math.max(...totals)) : 0
  const best = b.scores.length ? totals.flatMap((t, i) => (t === top ? [i] : [])) : []
  return { cols, scores, totals, best, question }
}

/** 0 (worst) to 4 (best) along the scale, for the tint. */
function level(score: number, b: TradeoffsBlock): number {
  const { min, max, better } = scaleOf(b)
  const t = Math.min(1, Math.max(0, (score - min) / (max - min)))
  return Math.round((better === 'lower' ? 1 - t : t) * 4)
}

const scaleLine = (b: TradeoffsBlock) => {
  const { min, max, better } = scaleOf(b)
  return `Scores from ${numberShown(min)} to ${numberShown(max)}, ${better} is better. The total is the sum of weight × score.`
}

export function render(b: TradeoffsBlock, ctx: RenderContext): BlockOut {
  const { cols, scores, totals, best, question } = tally(b, ctx)
  const rec = question?.recommended
  const { max } = scaleOf(b)
  const head = `<tr><th scope="col">Criterion</th><th scope="col" class="num">Weight</th>${cols
    .map(
      (o) =>
        `<th scope="col" class="to-opt${o.id === rec ? ' to-rec' : ''}" data-node="${escapeHtml(columnId(b, o.id))}"><button type="button" class="node-btn">${escapeHtml(o.title)}</button>${o.id === rec ? ' <span class="chip tone-ok">recommended</span>' : ''}</th>`,
    )
    .join('')}</tr>`
  const body = b.criteria
    .map(
      (c) =>
        `<tr data-node="${escapeHtml(c.id)}"><th scope="row"><button type="button" class="node-btn">${escapeHtml(c.title)}</button></th><td class="num">×${escapeHtml(numberShown(weightOf(c)))}</td>${cols
          .map((o) => {
            const s = scores.get(key(c.id, o.id))
            if (!s || !finite(s.score)) return '<td class="num to-cell">–</td>'
            const tip = `${c.title} × ${o.title}: ${numberShown(s.score)} of ${numberShown(max)}${s.reason ? `. ${s.reason}` : ''}`
            return `<td class="num to-cell lv-${level(s.score, b)}" title="${escapeHtml(tip)}">${escapeHtml(numberShown(s.score))}${s.reason ? '<span class="to-note" aria-hidden="true">*</span>' : ''}</td>`
          })
          .join('')}</tr>`,
    )
    .join('')
  const foot = `<tr class="to-total"><th scope="row">Weighted total</th><td></td>${totals
    .map(
      (t, i) =>
        `<td class="num${best.includes(i) ? ' to-best' : ''}">${escapeHtml(numberShown(t, 2))}${best.includes(i) ? ' <span class="sr-only">best total</span>' : ''}</td>`,
    )
    .join('')}</tr>`
  const left = `<div class="to-wrap"><table class="to-table"><thead>${head}</thead><tbody>${body}</tbody><tfoot>${foot}</tfoot></table></div><p class="to-scale">${escapeHtml(scaleLine(b))}</p>`
  const sections = b.criteria.map((c, i) => ({
    id: c.id,
    n: i + 1,
    title: c.title,
    source: c.source,
    html: `<h2>${i + 1}. ${escapeHtml(c.title)}</h2><div class="kicker">Weight ${escapeHtml(numberShown(weightOf(c)))}</div>${prose(c.detail)}<ul class="cells">${cols
      .map((o) => {
        const s = scores.get(key(c.id, o.id))
        const score =
          s && finite(s.score)
            ? `<span class="chip">${escapeHtml(numberShown(s.score))} of ${escapeHtml(numberShown(max))}</span>`
            : '<span class="chip">not scored</span>'
        return `<li>${score} <b>${escapeHtml(o.title)}</b>${s?.reason ? ` · ${escapeHtml(s.reason)}` : ''}</li>`
      })
      .join('')}</ul>`,
  }))
  const options = cols.map((o, j) => {
    const marks = [best.includes(j) ? 'best total' : '', o.id === rec ? 'recommended' : ''].filter(
      Boolean,
    )
    return {
      id: columnId(b, o.id),
      title: o.title,
      html: `<h2>${escapeHtml(o.title)}</h2><div class="kicker">${escapeHtml([`Weighted total ${numberShown(totals[j]!, 2)}`, ...marks].join(' · '))}</div><ul class="cells">${b.criteria
        .map((c) => {
          const s = scores.get(key(c.id, o.id))
          const score =
            s && finite(s.score)
              ? `<span class="chip">${escapeHtml(numberShown(s.score))} of ${escapeHtml(numberShown(max))}</span>`
              : '<span class="chip">not scored</span>'
          return `<li>${score} <b>${escapeHtml(c.title)}</b> ×${escapeHtml(numberShown(weightOf(c)))}${s?.reason ? ` · ${escapeHtml(s.reason)}` : ''}</li>`
        })
        .join('')}</ul>`,
    }
  })
  return { left, sections: [...sections, ...options] }
}

export function check(b: TradeoffsBlock, at: string, ctx: RenderContext): string[] {
  const errors: string[] = []
  if (b.scale) {
    if (b.scale.min >= b.scale.max) errors.push(`${at}: \`scale.min\` must be below \`scale.max\``)
    if (b.scale.better !== undefined && !oneOf(b.scale.better, SCALE_BETTER, undefined))
      errors.push(`${at}: \`scale.better\` must be higher or lower`)
  }
  // A question `check` rejects for its own reasons (no options, an unknown kind) is not judged here.
  const q = questionsReadable(ctx.doc) ? findQuestion(ctx.doc, b.question) : undefined
  let options: Set<string> | undefined
  if (questionsReadable(ctx.doc) && !q)
    errors.push(
      `${at}: \`question\` "${b.question}" names no question; put it in the document \`questions\` or in a \`question\` block`,
    )
  else if (q?.kind === 'text')
    errors.push(`${at}: \`question\` "${b.question}" must be a single or multi question`)
  else if (q && (q.kind === 'single' || q.kind === 'multi') && q.options?.length)
    options = new Set(columns(b, q).map((o) => o.id))
  if (!b.criteria.length) errors.push(`${at}: needs at least one criterion`)
  b.criteria.forEach((c, i) => {
    if (c.weight !== undefined && !(c.weight > 0))
      errors.push(`${itemAt(at, 'criteria', i, c)}: \`weight\` must be above 0`)
  })
  const criteria = new Set(b.criteria.map((c) => c.id))
  const { min, max } = scaleOf(b)
  const seen = new Set<string>()
  b.scores.forEach((s, i) => {
    const where = itemAt(at, 'scores', i, s)
    if (!criteria.has(s.criterion))
      errors.push(`${where}: \`criterion\` "${s.criterion}" is not a criterion id`)
    if (options && !options.has(s.option))
      errors.push(
        `${where}: \`option\` "${s.option}" is not an option of question ${b.question}; use one of: ${[...options].join(', ')}`,
      )
    if (s.score < min || s.score > max)
      errors.push(
        `${where}: \`score\` ${numberShown(s.score)} is outside the scale, ${numberShown(min)} to ${numberShown(max)}`,
      )
    const k = key(s.criterion, s.option)
    if (seen.has(k)) errors.push(`${where}: ${s.criterion} × ${s.option} is scored twice`)
    seen.add(k)
  })
  if (options)
    b.criteria.forEach((c, i) => {
      const missing = [...options].filter((o) => !seen.has(key(c.id, o)))
      if (missing.length)
        errors.push(
          `${itemAt(at, 'criteria', i, c)}: no score for option${missing.length > 1 ? 's' : ''} ${missing.join(', ')}`,
        )
    })
  return errors
}

/** The best total should be the option the question recommends; when it is not, say why. */
export function warn(b: TradeoffsBlock, at: string, ctx: RenderContext): string[] {
  const { cols, totals, best, question } = tally(b, ctx)
  const rec = question?.recommended
  const r = cols.findIndex((o) => o.id === rec)
  if (r < 0 || !best.length || best.includes(r)) return []
  const top = best[0]!
  return [
    `${at}: option "${cols[top]!.id}" has the best total (${numberShown(totals[top]!, 2)}), but question ${question!.id} recommends "${rec}" (${numberShown(totals[r]!, 2)}); say why in the question or in a criterion's \`detail\``,
  ]
}

export function markdown(b: TradeoffsBlock, ctx: RenderContext): string {
  const { cols, scores, totals, question } = tally(b, ctx)
  const rec = question?.recommended
  const rows = b.criteria.map((c) => [
    `${mdText(c.title)} ${idMark(c.id)}`,
    `×${numberShown(weightOf(c))}`,
    ...cols.map((o) => {
      const s = scores.get(key(c.id, o.id))?.score
      return finite(s) ? numberShown(s) : '–'
    }),
  ])
  const total = ['**Weighted total**', '', ...totals.map((t) => `**${numberShown(t, 2)}**`)]
  const notes = [
    ...b.criteria
      .filter((c) => c.detail)
      .map((c) => `- **${mdText(c.title)}**: ${mdLine(c.detail!)}`),
    ...b.scores
      .filter((s) => s.reason)
      .map((s) => {
        const c = b.criteria.find((x) => x.id === s.criterion)?.title ?? s.criterion
        const o = cols.find((x) => x.id === s.option)?.title ?? s.option
        return `- **${mdText(c)} × ${mdText(o)}**: ${mdText(s.reason!)}`
      }),
  ]
  return parts(
    table(
      [
        'Criterion',
        'Weight',
        ...cols.map((o) =>
          o.id === rec ? `**${mdText(o.title)}** (recommended)` : mdText(o.title),
        ),
      ],
      [...rows, total],
    ),
    scaleLine(b),
    notes.join('\n'),
  )
}

export default defineBlock<TradeoffsBlock>({
  type: 'tradeoffs',
  category: 'decisions',
  tags: ['decision', 'comparison', 'numbers'],
  summary: 'Options scored against weighted criteria.',
  example: {
    id: 'store-choice',
    type: 'tradeoffs',
    question: 'q-store',
    criteria: [
      {
        id: 'c-ops',
        title: 'Operational cost',
        weight: 2,
      },
      {
        id: 'c-speed',
        title: 'Read speed',
      },
    ],
    scores: [
      {
        criterion: 'c-ops',
        option: 'db',
        score: 4,
      },
      {
        criterion: 'c-ops',
        option: 'local',
        score: 5,
        reason: 'Nothing to run.',
      },
      {
        criterion: 'c-speed',
        option: 'db',
        score: 3,
      },
      {
        criterion: 'c-speed',
        option: 'local',
        score: 5,
      },
    ],
  },
  exampleQuestions: [{ ...STORE_QUESTION, recommended: 'local' }],
  shape,
  render,
  check,
  markdown,
  warn,
})
