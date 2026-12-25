/**
 * The blocks that show numbers, `metrics` and `tradeoffs`: every check rule, the tradeoffs warning,
 * the two layouts, number formatting, each item as a node with its own section, the markdown, and
 * theme-only colours.
 */
import { describe, expect, test } from 'vitest'

import * as metrics from '../src/blocks/metrics.ts'
import * as tradeoffs from '../src/blocks/tradeoffs.ts'
import type { MetricsBlock, TradeoffsBlock } from '../src/blocks/types.ts'
import { checkBlock, compose, inspectDoc, type ParleyDoc } from '../src/lib/compose.ts'
import type { Question } from '../src/lib/doc.ts'
import { NUMBERS_CSS } from '../src/lib/page/block-styles.ts'
import { renderPage } from '../src/lib/shell.ts'
import { noIds } from './md-ids.ts'

const HEX = /#[0-9a-f]{3,8}\b/i

const perf = (over: Partial<MetricsBlock> = {}): MetricsBlock => ({
  id: 'perf',
  type: 'metrics',
  columns: [
    { id: 'base', title: 'main' },
    { id: 'head', title: 'PR' },
  ],
  measures: [
    {
      id: 'p95',
      title: 'p95 latency',
      unit: 'ms',
      better: 'lower',
      values: { base: 212, head: 148 },
      threshold: { warn: 5, bad: 10 },
      trend: [230, 212, 148],
    },
    {
      id: 'size',
      title: 'Bundle',
      unit: 'KB',
      better: 'lower',
      values: { base: 402, head: 406.1 },
    },
  ],
  ...over,
})

const doc = (blocks: unknown[], questions?: Question[]): ParleyDoc =>
  ({ id: 'n', title: 'N', created: '2026-10-17', blocks, questions }) as ParleyDoc

const errorsOf = (b: unknown, questions?: Question[]) => inspectDoc(doc([b], questions)).errors

const AT = 'blocks[0] (metrics perf)'

describe('metrics check', () => {
  test('a good block passes', () => {
    expect(inspectDoc(doc([perf()]))).toEqual({ errors: [], warnings: [] })
  })

  test('column ids are unique within the block', () => {
    const b = perf({
      columns: [
        { id: 'base', title: 'a' },
        { id: 'base', title: 'b' },
        { id: 'head', title: 'c' },
      ],
    })
    expect(errorsOf(b)).toContain(`${AT}.columns[1] (id base): column id "base" is used twice`)
  })

  test('measure ids are unique across the document', () => {
    const b = perf()
    b.measures[1]!.id = 'p95'
    expect(errorsOf(b).join('\n')).toContain('id "p95" is already used')
  })

  test('every `values` key is a column', () => {
    const b = perf()
    b.measures[0]!.values = { base: 1, nope: 2 }
    expect(errorsOf(b)).toContain(
      `${AT}.measures[0] (id p95): \`values.nope\` names no column; use one of: base, head`,
    )
    b.measures[0]!.values = {}
    expect(errorsOf(b)).toContain(
      `${AT}.measures[0] (id p95): \`values\` needs at least one column`,
    )
  })

  test('`compare` names two different columns', () => {
    expect(errorsOf(perf({ compare: ['base'] }))).toContain(
      `${AT}: \`compare\` must name two different columns, from and to`,
    )
    expect(errorsOf(perf({ compare: ['base', 'base'] }))).toContain(
      `${AT}: \`compare\` must name two different columns, from and to`,
    )
    expect(errorsOf(perf({ compare: ['base', 'x'] }))).toContain(
      `${AT}: \`compare\` names "x", which is not a column; use one of: base, head`,
    )
  })

  test('numbers must be finite', () => {
    const b = perf()
    ;(b.measures[0]!.values as Record<string, unknown>).head = '148'
    ;(b.measures[1] as unknown as Record<string, unknown>).trend = [1, 'x']
    const errors = errorsOf(b)
    expect(errors).toContain(`${AT}.measures[0] (id p95): \`values.head\` must be a number`)
    expect(errors).toContain(`${AT}.measures[1] (id size): \`trend[1]\` must be a number`)
    // NaN and Infinity are numbers, so the message says finite.
    const inf = perf()
    inf.measures[0]!.values.head = Infinity
    inf.measures[1]!.trend = [1, Number.NaN]
    const infErrors = errorsOf(inf)
    expect(infErrors).toContain(
      `${AT}.measures[0] (id p95): \`values.head\` must be a finite number`,
    )
    expect(infErrors).toContain(`${AT}.measures[1] (id size): \`trend[1]\` must be a finite number`)
  })

  test('a change too large for a float is an error, and renders as a dash', () => {
    const sums = [
      // The difference overflows: a new unit helps.
      [
        { base: -1.7e308, head: 1.7e308 },
        'the change from `values.base` to `values.head` is too large to compute; scale the values to another unit',
      ],
      // Only the percent overflows: it is a ratio, so a new unit does not help.
      [{ base: 1e-300, head: 1e300 }, 'the percent change is too large to compute'],
    ] as const
    for (const [values, message] of sums) {
      const b = perf()
      b.measures[1]!.values = { ...values }
      const errors = errorsOf(b).filter((e) => e.includes('measures[1]'))
      expect(errors.some((e) => e.includes(message))).toBe(true)
      expect(errors.join('\n').includes('scale the values')).toBe(message.includes('scale'))
      expect(metrics.change(b.measures[1]!, ['base', 'head'])).toBeUndefined()
      expect(metrics.render(b).left).not.toContain('∞')
      expect(metrics.markdown(b)).not.toContain('∞')
    }
  })

  test('`better` is lower, higher or none, and a threshold needs lower or higher', () => {
    const b = perf()
    ;(b.measures[1] as { better: string }).better = 'smaller'
    b.measures[0]!.better = 'none'
    const errors = errorsOf(b)
    expect(errors).toContain(
      `${AT}.measures[1] (id size): \`better\` must be lower, higher or none`,
    )
    expect(errors).toContain(
      `${AT}.measures[0] (id p95): a \`threshold\` needs \`better\` lower or higher`,
    )
  })

  test('a threshold has warn or bad, both 0 or more, warn not above bad', () => {
    const b = perf()
    b.measures[0]!.threshold = {}
    expect(errorsOf(b)).toContain(
      `${AT}.measures[0] (id p95): \`threshold\` needs \`warn\`, \`bad\` or both`,
    )
    b.measures[0]!.threshold = { warn: 20, bad: -1 }
    const errors = errorsOf(b)
    expect(errors).toContain(`${AT}.measures[0] (id p95): \`threshold.bad\` must be 0 or more`)
    expect(errors).toContain(
      `${AT}.measures[0] (id p95): \`threshold.warn\` must not be above \`threshold.bad\``,
    )
  })

  test('a trend has at least 2 numbers', () => {
    const b = perf()
    b.measures[0]!.trend = [1]
    expect(errorsOf(b)).toContain(`${AT}.measures[0] (id p95): \`trend\` needs at least 2 numbers`)
  })

  test('a change past threshold.bad the wrong way needs detail', () => {
    const b = perf()
    b.measures[0]!.values = { base: 100, head: 112 }
    expect(errorsOf(b)).toContain(
      `${AT}.measures[0] (id p95): the change of +12% is past \`threshold.bad\` the wrong way, so say why in \`detail\``,
    )
    b.measures[0]!.detail = 'A new feature costs this.'
    expect(errorsOf(b)).toEqual([])
    // Past warn but not bad, and past bad the right way, need nothing.
    delete b.measures[0]!.detail
    b.measures[0]!.values = { base: 100, head: 107 }
    expect(errorsOf(b)).toEqual([])
    b.measures[0]!.values = { base: 100, head: 50 }
    expect(errorsOf(b)).toEqual([])
  })

  test('`layout` is auto, tiles or table, and the block needs columns and measures', () => {
    expect(errorsOf(perf({ layout: 'grid' as 'auto' }))).toContain(
      `${AT}: \`layout\` must be auto, tiles or table`,
    )
    const errors = errorsOf(perf({ columns: [], measures: [] }))
    expect(errors).toContain(`${AT}: needs at least one column`)
    expect(errors).toContain(`${AT}: needs at least one measure`)
  })
})

describe('metrics render', () => {
  test('up to 6 measures over two columns draw as tiles, one node per measure', () => {
    const out = metrics.render(perf())
    expect(out.left).toContain('class="mt-tile" data-node="p95"')
    expect(out.left).toContain('class="mt-tile" data-node="size"')
    expect(out.sections.map((s) => s.id)).toEqual(['p95', 'size'])
    // p95 fell 30.2% where lower is better; the bundle grew with no threshold, so it only warns.
    // The arrow is hidden from screen readers.
    expect(out.left).toContain(
      'tone-ok"><span aria-hidden="true">▼</span> <span class="mt-d">−64 ms</span> <span class="mt-p">(−30.2%)</span> <span class="sr-only">better</span>',
    )
    expect(out.left).toContain(
      'tone-warn"><span aria-hidden="true">▲</span> <span class="mt-d">+4.1 KB</span> <span class="mt-p">(+1%)</span>',
    )
    // A tile's spoken name is short; its sparkline is hidden, and the trend is in the section.
    expect(out.left).toContain('aria-label="p95 latency: 148 ms, −64 ms (−30.2%) better"')
    // A % measure's difference is spoken as points, not "p p".
    const pct = metrics.render(
      perf({
        measures: [
          {
            id: 'mg',
            title: 'Margin',
            unit: '%',
            better: 'higher',
            values: { base: 10, head: 15 },
          },
        ],
      }),
    )
    expect(pct.left).toContain('aria-label="Margin: 15%, +5 points (+50%) better"')
    expect(pct.left).toContain('<span class="mt-d">+5 pp</span>')
    expect(out.left).toMatch(/<svg class="spark"[^>]*aria-hidden="true"/)
    expect(out.left).toContain('data-tip="Trend of p95 latency')
    expect(out.sections[0]!.html).toContain('Trend, oldest first: 230, 212, 148')
  })

  test('in a table the sparkline is an image with the trend as its name', () => {
    const out = metrics.render(perf({ layout: 'table' }))
    expect(out.left).toMatch(/role="img" aria-label="Trend of p95 latency: 230 ms, 212 ms, 148 ms"/)
  })

  test('a threshold colours a wrong-way change warn or bad, and leaves a small one neutral', () => {
    const tone = (head: number) =>
      metrics.change({ ...perf().measures[0]!, values: { base: 100, head } }, ['base', 'head'])
        ?.tone
    expect(tone(103)).toBe('skip')
    expect(tone(107)).toBe('warn')
    expect(tone(111)).toBe('bad')
    expect(tone(90)).toBe('ok')
    // With no threshold, a wrong-way change warns.
    const { threshold: _t, ...bare } = perf().measures[0]!
    expect(
      metrics.change({ ...bare, values: { base: 100, head: 200 } }, ['base', 'head'])?.tone,
    ).toBe('warn')
  })

  test('a 0 first value has no percent: warn alone warns, bad makes it bad', () => {
    const m = (threshold: { warn?: number; bad?: number }) =>
      metrics.change({ ...perf().measures[0]!, threshold, values: { base: 0, head: 3 } }, [
        'base',
        'head',
      ])
    expect(m({ warn: 5 })).toMatchObject({ diff: 3, pct: undefined, tone: 'warn' })
    expect(m({ bad: 5 })).toMatchObject({ pct: undefined, tone: 'bad' })
    const b = perf()
    b.measures[0]!.values = { base: 0, head: 3 }
    expect(errorsOf(b)).toContain(
      `${AT}.measures[0] (id p95): the change from 0 is past \`threshold.bad\` the wrong way, so say why in \`detail\``,
    )
  })

  test('a negative first value: the percent is of its size', () => {
    const c = metrics.change(
      { id: 'bal', title: 'Balance', better: 'higher', values: { a: -200, b: -300 } },
      ['a', 'b'],
    )
    expect(c).toMatchObject({ diff: -100, pct: -50, way: 'worse' })
    const up = metrics.change(
      { id: 'bal', title: 'Balance', better: 'higher', values: { a: -200, b: -100 } },
      ['a', 'b'],
    )
    expect(up).toMatchObject({ diff: 100, pct: 50, way: 'better', tone: 'ok' })
  })

  test('a % measure shows its difference in percentage points', () => {
    const md = noIds(
      metrics.markdown(
        perf({
          measures: [
            {
              id: 'mg',
              title: 'Net margin',
              unit: '%',
              better: 'higher',
              values: { base: -10, head: -5 },
            },
          ],
        }),
      ),
    )
    expect(md).toContain('| Net margin (%) | −10 | −5 | ▲ +5 pp (+50%), better |')
  })

  test('more than two columns, more than 6 measures, or layout table draw a table', () => {
    const three = perf({
      columns: [
        { id: 'base', title: 'main' },
        { id: 'mid', title: 'index only' },
        { id: 'head', title: 'PR' },
      ],
    })
    const out = metrics.render(three)
    expect(out.left).toContain('<table class="mt-table">')
    expect(out.left).toContain(
      '<tr data-node="p95"><th scope="row"><button type="button" class="node-btn">p95 latency</button>',
    )
    expect(out.left).toContain('<th scope="col">Change</th>')
    expect(metrics.render(perf({ layout: 'table' })).left).toContain('mt-table')
    const many = perf({
      measures: Array.from({ length: 7 }, (_, i) => ({
        id: `m${i}`,
        title: `M${i}`,
        values: { base: i, head: i },
      })),
    })
    expect(metrics.render(many).left).toContain('mt-table')
  })

  test('values below 1e-6 or at or above 1e21 show in exponent form, the rest in digits', () => {
    const md = noIds(
      metrics.markdown(
        perf({
          measures: [
            {
              id: 't',
              title: 'Tinier',
              unit: 's',
              better: 'lower',
              values: { base: 1e-25, head: 3e-25 },
            },
            {
              id: 'h',
              title: 'Huger',
              better: 'lower',
              values: { base: 1e300, head: 3e300 },
            },
          ],
        }),
      ),
    )
    expect(md).toContain('| Tinier (s) | 1e-25 | 3e-25 | ▲ +2e-25 s (+200%), worse |')
    expect(md).toContain('| Huger | 1e300 | 3e300 | ▲ +2e300 (+200%), worse |')
    expect(metrics.numberShown(1e-300)).toBe('1e-300')
    expect(metrics.numberShown(-2.5e-150)).toBe('−2.5e-150')
    expect(metrics.numberShown(1.2e21)).toBe('1.2e21')
    expect(metrics.numberShown(-1e21)).toBe('−1e21')
    // The bounds: 1e-6 and 999999999999999900000 keep their digits.
    expect(metrics.numberShown(0.000001)).toBe('0.000001')
    expect(metrics.numberShown(0.0000009)).toBe('9e-7')
    expect(metrics.numberShown(999999999999999900000)).toBe('999,999,999,999,999,900,000')
    expect(metrics.numberShown(0)).toBe('0')
  })

  test('a change has no float noise at any size', () => {
    const b = perf({
      measures: [
        { id: 'v', title: 'v', unit: 's', better: 'lower', values: { base: 1e-300, head: 3e-300 } },
        {
          id: 'n',
          title: 'n',
          unit: 's',
          better: 'lower',
          values: { base: -1e-300, head: -3e-300 },
        },
      ],
    })
    expect(metrics.change(b.measures[0]!, ['base', 'head'])?.diff).toBe(2e-300)
    expect(metrics.markdown(b)).toContain('▲ +2e-300 s (+200%)')
    expect(metrics.markdown(b)).toContain('▼ −2e-300 s (−200%)')
    expect(metrics.markdown(b)).not.toContain('0000004')
    // The percent is rounded too, also in exponent form: 1e9 to 1e9 + 0.0001 is 1e-11 %, not 1.0000000000000001e-11 %.
    const pct = perf({
      measures: [
        {
          id: 'p',
          title: 'p',
          unit: 's',
          better: 'lower',
          values: { base: 1e9, head: 1000000000.0001 },
        },
      ],
    })
    expect(metrics.markdown(pct)).toContain('▲ +0.0001 s (+1e-11%)')
    expect(metrics.render(pct).left).toContain('(+1e-11%)')
    expect(metrics.numberShown(1.0000000000000001e-11, 12)).toBe('1e-11')
  })

  test('a change of exactly one point is spoken in the singular', () => {
    const label = (head: number, base = 10) =>
      metrics.render(
        perf({
          measures: [
            { id: 'mg', title: 'Margin', unit: '%', better: 'higher', values: { base, head } },
          ],
        }),
      ).left
    expect(label(11)).toContain('aria-label="Margin: 11%, +1 point (+10%) better"')
    expect(label(9)).toContain('aria-label="Margin: 9%, −1 point (−10%) worse"')
    expect(label(12)).toContain('+2 points')
    expect(label(10.5)).toContain('+0.5 points')
  })

  test('numbers in plain range keep their significant digits', () => {
    expect(metrics.numberShown(0.0000012)).toBe('0.0000012')
    expect(metrics.numberShown(0.0000012345)).toBe('0.0000012345')
    expect(metrics.numberShown(1.23456789)).toBe('1.23456789')
    expect(metrics.numberShown(123456789012345680000)).toBe('123,456,789,012,345,680,000')
    expect(metrics.numberShown(-1048576)).toBe('−1,048,576')
    const tiny = metrics.change(
      { id: 'd', title: 'Drift', better: 'lower', values: { a: 0.0000001, b: 0.0000003 } },
      ['a', 'b'],
    )
    expect(tiny).toMatchObject({ diff: 0.0000002, pct: 200, way: 'worse' })
    const md = noIds(
      metrics.markdown(
        perf({
          measures: [
            { id: 'd', title: 'Drift', unit: 's', values: { base: 0.0000011, head: 0.0000031 } },
            { id: 'r', title: 'Rows', values: { base: 1000000, head: 1000030 } },
          ],
        }),
      ),
    )
    expect(md).toContain('| Drift (s) | 0.0000011 | 0.0000031 | ▲ +0.000002 s (+181.8%) |')
    // A change below 1% keeps two significant digits.
    expect(md).toContain('| Rows | 1,000,000 | 1,000,030 | ▲ +30 (+0.003%) |')
  })

  test('markdown is a table with the change marked up or down', () => {
    const md = noIds(metrics.markdown(perf()))
    expect(md).toContain('| Measure | main | PR | Δ | Trend |')
    expect(md).toContain('| p95 latency (ms) | 212 | 148 | ▼ −64 ms (−30.2%), better |')
    expect(md).toContain('| Bundle (KB) | 402 | 406.1 | ▲ +4.1 KB (+1%), worse |')
  })
})

const QUESTION: Question = {
  id: 'q-store',
  prompt: 'Where should sessions live?',
  kind: 'single',
  options: [
    { id: 'pg', title: 'Postgres' },
    { id: 'redis', title: 'Redis' },
  ],
  recommended: 'pg',
}

const store = (over: Partial<TradeoffsBlock> = {}): TradeoffsBlock => ({
  id: 'store',
  type: 'tradeoffs',
  question: 'q-store',
  criteria: [
    { id: 'c-ops', title: 'Operational cost', weight: 3, detail: 'What we run.' },
    { id: 'c-lat', title: 'Read latency' },
  ],
  scores: [
    { criterion: 'c-ops', option: 'pg', score: 5, reason: 'Already run.' },
    { criterion: 'c-ops', option: 'redis', score: 2 },
    { criterion: 'c-lat', option: 'pg', score: 3 },
    { criterion: 'c-lat', option: 'redis', score: 5 },
  ],
  ...over,
})

const TO = 'blocks[0] (tradeoffs store)'
const toErrors = (b: TradeoffsBlock, q: Question | null = QUESTION) =>
  errorsOf(b, q ? [q] : undefined)

describe('tradeoffs check', () => {
  test('a good block passes, with its question in the document or in a question block', () => {
    expect(inspectDoc(doc([store()], [QUESTION]))).toEqual({ errors: [], warnings: [] })
    const inBlock = doc([store(), { id: 'qb', type: 'question', questions: [QUESTION] }])
    expect(inspectDoc(inBlock)).toEqual({ errors: [], warnings: [] })
  })

  test('the question exists, is single or multi, and has options', () => {
    expect(toErrors(store(), null)).toContain(
      `${TO}: \`question\` "q-store" names no question; put it in the document \`questions\` or in a \`question\` block`,
    )
    const { options: _o, recommended: _r, ...rest } = QUESTION
    const text: Question = { ...rest, kind: 'text' }
    expect(toErrors(store(), text)).toContain(
      `${TO}: \`question\` "q-store" must be a single or multi question`,
    )
    // A choice question with no options, or a question with no id, is the question's own error.
    const bare: Question = { ...rest, options: [] }
    expect(toErrors(store(), bare).filter((e) => e.startsWith(TO))).toEqual([])
    const { id: _id, ...noId } = QUESTION
    expect(toErrors(store(), noId as Question).filter((e) => e.startsWith(TO))).toEqual([])
  })

  test('each score names a known criterion and option, within the scale', () => {
    const b = store()
    b.scores[0] = { criterion: 'c-nope', option: 'pg', score: 5 }
    b.scores[1] = { criterion: 'c-ops', option: 'mongo', score: 2 }
    b.scores[2] = { criterion: 'c-lat', option: 'pg', score: 9 }
    const errors = toErrors(b)
    expect(errors).toContain(`${TO}.scores[0]: \`criterion\` "c-nope" is not a criterion id`)
    expect(errors).toContain(
      `${TO}.scores[1]: \`option\` "mongo" is not an option of question q-store; use one of: pg, redis`,
    )
    expect(errors).toContain(`${TO}.scores[2]: \`score\` 9 is outside the scale, 1 to 5`)
  })

  test('each pair is scored once, and every pair is scored', () => {
    const b = store()
    b.scores[3] = { criterion: 'c-lat', option: 'pg', score: 4 }
    const errors = toErrors(b)
    expect(errors).toContain(`${TO}.scores[3]: c-lat × pg is scored twice`)
    expect(errors).toContain(`${TO}.criteria[1] (id c-lat): no score for option redis`)
  })

  test('weights are above 0 and the scale runs upward', () => {
    const b = store({ scale: { min: 5, max: 1, better: 'up' as 'higher' } })
    b.criteria[0]!.weight = 0
    const errors = toErrors(b)
    expect(errors).toContain(`${TO}.criteria[0] (id c-ops): \`weight\` must be above 0`)
    expect(errors).toContain(`${TO}: \`scale.min\` must be below \`scale.max\``)
    expect(errors).toContain(`${TO}: \`scale.better\` must be higher or lower`)
  })

  test('warns when the best total is not the recommended option', () => {
    const q = { ...QUESTION, recommended: 'redis' }
    const r = inspectDoc(doc([store()], [q]))
    expect(r.errors).toEqual([])
    expect(r.warnings).toEqual([
      `${TO}: option "pg" has the best total (18), but question q-store recommends "redis" (11); say why in the question or in a criterion's \`detail\``,
    ])
    // With lower better, the smallest total is best: redis.
    expect(
      inspectDoc(doc([store({ scale: { min: 1, max: 5, better: 'lower' } })], [q])).warnings,
    ).toEqual([])
    // A tie that includes the recommended option is fine.
    const tie = store()
    tie.scores = tie.scores.map((s) => ({ ...s, score: 3 }))
    expect(inspectDoc(doc([tie], [q])).warnings).toEqual([])
  })
})

describe('tradeoffs render', () => {
  const ctx = { doc: doc([], [QUESTION]) }

  test('columns are the question options with their labels; the recommended one is marked', () => {
    const out = tradeoffs.render(store(), ctx)
    expect(out.left).toContain(
      'class="to-opt to-rec" data-node="store.pg"><button type="button" class="node-btn">Postgres</button> <span class="chip tone-ok">recommended</span>',
    )
    expect(out.left).toContain('class="to-opt" data-node="store.redis"')
  })

  test('each option column has a section, keyed <block id>.<option id>, with its total and scores', () => {
    const out = tradeoffs.render(store(), ctx)
    expect(out.sections.map((s) => s.id)).toEqual(['c-ops', 'c-lat', 'store.pg', 'store.redis'])
    const pg = out.sections[2]!
    expect(pg.title).toBe('Postgres')
    expect(pg.n).toBeUndefined()
    expect(pg.html).toContain('Weighted total 18 · best total · recommended')
    expect(pg.html).toContain(
      '<span class="chip">5 of 5</span> <b>Operational cost</b> ×3 · Already run.',
    )
  })

  test('one node and section per criterion; cells tinted by the scale; a weighted total', () => {
    const out = tradeoffs.render(store(), ctx)
    expect(out.left).toContain('<tr data-node="c-ops">')
    expect(out.sections.filter((s) => s.n).map((s) => s.id)).toEqual(['c-ops', 'c-lat'])
    expect(out.left).toContain(
      'class="num to-cell lv-4" title="Operational cost × Postgres: 5 of 5. Already run.">5',
    )
    expect(out.left).toContain('class="num to-cell lv-1"')
    // pg: 3×5 + 1×3 = 18; redis: 3×2 + 1×5 = 11.
    expect(out.left).toContain(
      '<td class="num to-best">18 <span class="sr-only">best total</span></td><td class="num">11</td>',
    )
    expect(out.sections[0]!.html).toContain(
      '<span class="chip">5 of 5</span> <b>Postgres</b> · Already run.',
    )
  })

  test('markdown has a total row, the recommended option in bold, and notes as a list', () => {
    const md = noIds(tradeoffs.markdown(store(), ctx))
    expect(md).toContain('| Criterion | Weight | **Postgres** (recommended) | Redis |')
    expect(md).toContain('| Operational cost | ×3 | 5 | 2 |')
    expect(md).toContain('| **Weighted total** |  | **18** | **11** |')
    expect(md).toContain('- **Operational cost**: What we run.')
    expect(md).toContain('- **Operational cost × Postgres**: Already run.')
  })

  test('a missing question still renders, with the scored option ids as columns', () => {
    const out = tradeoffs.render(store(), { doc: doc([]) })
    expect(out.left).toContain(
      'data-node="store.pg"><button type="button" class="node-btn">pg</button>',
    )
  })
})

describe('items and colours', () => {
  test('a measure and a criterion each select their own section on the page', () => {
    const d = doc([perf(), store()], [QUESTION])
    const page = compose(d)
    const html = renderPage(page)
    for (const id of ['p95', 'size', 'c-ops', 'c-lat']) {
      expect(page.nav.some((s) => s.id === id)).toBe(true)
      expect(page.left).toContain(`data-node="${id}"`)
      expect(html).toContain(`id="node-${id}"`)
    }
    // An option column is an item too, with its own section, scoped to the block.
    expect(page.left).toContain('data-node="store.pg"')
    expect(html).toContain('id="node-store.pg"')
    expect(checkBlock(store(), d).errors).toEqual([])
  })

  test('an `about` that names a bare option id is pointed at the scoped column id', () => {
    const q: Question = { ...QUESTION, about: 'redis' }
    expect(inspectDoc(doc([store()], [q])).errors).toContain(
      'questions[0] (id q-store): `about` "redis" names no node; a tradeoffs option column is named `<block id>.<option id>`: store.redis',
    )
    expect(inspectDoc(doc([store()], [{ ...QUESTION, about: 'store.redis' }])).errors).toEqual([])
    // An unrelated id gets no hint.
    expect(inspectDoc(doc([store()], [{ ...QUESTION, about: 'nope' }])).errors).toContain(
      'questions[0] (id q-store): `about` "nope" names no node',
    )
  })

  test('two tradeoffs blocks can weigh one question, and option ids may equal other ids', () => {
    // Criteria are items, so the second block names its own.
    const base = store()
    const later = store({
      id: 'store-later',
      criteria: base.criteria.map((c) => ({ ...c, id: `${c.id}-later` })),
      scores: base.scores.map((s) => ({ ...s, criterion: `${s.criterion}-later` })),
    })
    // A criterion and a measure named like an option do not clash with its column.
    const near = store()
    near.criteria[1]!.id = 'pg'
    near.scores = near.scores.map((s) => (s.criterion === 'c-lat' ? { ...s, criterion: 'pg' } : s))
    const d = doc([near, later], [QUESTION])
    expect(inspectDoc(d).errors).toEqual([])
    const page = compose(d)
    for (const id of ['store.pg', 'store-later.pg', 'pg'])
      expect(page.nav.some((s) => s.id === id)).toBe(true)
  })

  test('a comment keyed to a measure or a criterion is listed under that item', () => {
    const d = doc([perf(), store()], [QUESTION])
    const sectionOf = (renderPage(compose(d)).match(/"sectionOf":(\{[^}]*\})/) ?? [])[1]
    const map = JSON.parse(sectionOf ?? '{}') as Record<string, string>
    expect(map.p95).toBe('p95')
    expect(map['c-ops']).toBe('c-ops')
  })

  test('the blocks and their styles use theme tokens, never a fixed colour', () => {
    expect(NUMBERS_CSS).not.toMatch(HEX)
    const page = compose(doc([perf(), store()], [QUESTION]))
    expect([page.left, ...page.nav.map((s) => s.html)].join('')).not.toMatch(HEX)
  })
})
