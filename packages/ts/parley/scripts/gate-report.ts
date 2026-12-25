/**
 * The pure half of `gate.ts`: summary statistics for timing samples, the soft gate, and the
 * markdown table a PR pastes under `## Size`. No I/O, so the unit tests cover all of it.
 */

/** The soft gate, in percent growth over the base. */
export const PAGE_LIMIT_PCT = 2
export const RENDER_LIMIT_PCT = 5

/** Median and spread of a set of timing samples, in ms. */
export interface Summary {
  n: number
  median: number
  /** Median absolute deviation from the median, as a percent of the median. */
  madPct: number
  p10: number
  p90: number
}

/** The `q` quantile (0..1) of sorted numbers, interpolating between neighbours. */
export function quantile(sorted: readonly number[], q: number): number {
  if (sorted.length === 0) throw new Error('quantile of no samples')
  const pos = (sorted.length - 1) * q
  const lo = Math.floor(pos)
  const hi = Math.ceil(pos)
  return sorted[lo]! + (sorted[hi]! - sorted[lo]!) * (pos - lo)
}

export function median(xs: readonly number[]): number {
  return quantile(
    [...xs].sort((a, b) => a - b),
    0.5,
  )
}

export function summarize(xs: readonly number[]): Summary {
  const sorted = [...xs].sort((a, b) => a - b)
  const med = quantile(sorted, 0.5)
  const mad = median(xs.map((x) => Math.abs(x - med)))
  return {
    n: xs.length,
    median: med,
    madPct: med === 0 ? 0 : (mad / med) * 100,
    p10: quantile(sorted, 0.1),
    p90: quantile(sorted, 0.9),
  }
}

/** Percent change from `before` to `after`; 0 when both are 0. */
export function pctChange(before: number, after: number): number {
  if (before === 0) return after === 0 ? 0 : Infinity
  return ((after - before) / before) * 100
}

export interface Pair<T> {
  before: T
  after: T
}

/** What the gate compares. Render timings are absent when that measure was skipped. */
export interface GateInput {
  bundle: Pair<number>
  page: Pair<number> & { file: Pair<string> }
  node?: Pair<Summary> | undefined
  browser?: Pair<Summary> | undefined
  /** The number of benchmark documents each render sample covers. */
  docs: number
  /** Benchmark examples the base cannot render: head numbers only, never gated. */
  headOnly?: HeadOnlyDoc[] | undefined
}

export interface HeadOnlyDoc {
  /** The example file, such as `code/review-diff.json`. */
  file: string
  /** Gzip bytes of the rendered page. */
  gzip: number
  /** Median render time in node, ms. */
  nodeMs: number
}

export interface Verdict {
  pass: boolean
  /** One line per measure over its limit. */
  overruns: string[]
  reason: string | undefined
}

/** A percent rounded to the one decimal the table shows; the gate compares this figure. */
export function shownPct(p: number): number {
  return Number.isFinite(p) ? Math.round(p * 10) / 10 : p
}

/**
 * The soft gate: page gzip growth over 2% or a render slowdown over 5% is an overrun, compared on
 * the rounded figure the table shows, so +5.0% passes and +5.1% fails. Overruns
 * pass only with a written reason. Bundle growth is reported, not gated.
 */
export function evaluate(input: GateInput, reason?: string): Verdict {
  const overruns: string[] = []
  const page = shownPct(pctChange(input.page.before, input.page.after))
  if (page > PAGE_LIMIT_PCT)
    overruns.push(`largest page gzip ${signedPct(page)} (limit +${PAGE_LIMIT_PCT}%)`)
  for (const [name, m] of [
    ['render in node', input.node],
    ['page ready in Chromium', input.browser],
  ] as const) {
    if (!m) continue
    const d = shownPct(pctChange(m.before.median, m.after.median))
    if (d > RENDER_LIMIT_PCT) overruns.push(`${name} ${signedPct(d)} (limit +${RENDER_LIMIT_PCT}%)`)
  }
  const why = reason?.trim() || undefined
  return { pass: overruns.length === 0 || why !== undefined, overruns, reason: why }
}

export function signedPct(p: number): string {
  if (!Number.isFinite(p)) return 'new'
  const s = p.toFixed(1)
  return p > 0 && s !== '0.0' ? `+${s}%` : s === '-0.0' ? '0.0%' : `${s}%`
}

const kb = (n: number) => `${(n / 1024).toFixed(1)} KB`
const bytes = (n: number) => `${n} B (${kb(n)})`
const signedBytes = (d: number) => (d > 0 ? `+${d} B` : `${d} B`)
/** A median as the table prints it; the ledger stores the same figure. */
const msText = (s: Summary) => s.median.toFixed(s.median < 100 ? 2 : 1)
const ms = (s: Summary) => `${msText(s)} ms ±${s.madPct.toFixed(1)}%`

/** The markdown a PR pastes under `## Size`. */
export function markdown(
  input: GateInput,
  verdict: Verdict,
  meta: { base: string; head: string },
): string {
  const sizeRow = (name: string, p: Pair<number>, limit: string) =>
    `| ${name} | ${bytes(p.before)} | ${bytes(p.after)} | ${signedBytes(p.after - p.before)} (${signedPct(pctChange(p.before, p.after))}) | ${limit} |`
  const timeRow = (name: string, p: Pair<Summary>) =>
    `| ${name} | ${ms(p.before)} | ${ms(p.after)} | ${signedPct(pctChange(p.before.median, p.after.median))} | +${RENDER_LIMIT_PCT}% |`
  const pageName =
    input.page.file.before === input.page.file.after
      ? `largest page (gzip), \`${input.page.file.after}\``
      : `largest page (gzip), \`${input.page.file.before}\` → \`${input.page.file.after}\``
  const runs = input.node ?? input.browser
  const lines = [
    `Base \`${meta.base}\`, head \`${meta.head}\`. Sizes are gzip bytes.` +
      (runs
        ? ` Render times are the median of ${runs.after.n} runs per side over ${input.docs} benchmark documents; ± is the median absolute deviation.`
        : ''),
    '',
    '| Measure | Base | Head | Change | Limit |',
    '|---|---|---|---|---|',
    sizeRow('`parley.mjs` (gzip)', input.bundle, 'reported only'),
    sizeRow(pageName, input.page, `+${PAGE_LIMIT_PCT}%`),
  ]
  if (input.node) lines.push(timeRow('render in node (all documents)', input.node))
  else lines.push('| render in node | skipped | skipped | | |')
  if (input.browser) lines.push(timeRow('page ready in Chromium (all documents)', input.browser))
  else lines.push('| page ready in Chromium | skipped | skipped | | |')
  lines.push('')
  if (input.headOnly?.length) {
    lines.push(
      'The base cannot render these examples (a block type it does not know). They are measured on the head only and are not part of the gated change above:',
      '',
      '| Head-only example | Page (gzip) | Render in node |',
      '|---|---|---|',
      ...input.headOnly.map(
        (d) =>
          `| \`${d.file}\` | ${bytes(d.gzip)} | ${d.nodeMs.toFixed(d.nodeMs < 100 ? 2 : 1)} ms |`,
      ),
      '',
    )
  }
  if (!input.node || !input.browser)
    lines.push(
      "Partial run: a skipped measure is not gated. A PR's `## Size` section needs a full run.",
      '',
    )
  if (verdict.overruns.length === 0) lines.push('Soft gate: pass.')
  else {
    lines.push(`Soft gate: over the limit: ${verdict.overruns.join('; ')}.`)
    lines.push(
      verdict.reason
        ? `Reason: ${verdict.reason}`
        : 'No reason given: the PR does not merge until one is written (`--reason "<text>"`).',
    )
  }
  return lines.join('\n')
}

/** The `size` and `render` fields of a gate record, for a report that keeps one per run. */
export function ledgerFields(input: GateInput) {
  const round = (s: Summary) => Number(msText(s))
  const time = (p: Pair<Summary> | undefined) =>
    p ? { before: round(p.before), after: round(p.after) } : null
  return {
    size: {
      bundle: { before: input.bundle.before, after: input.bundle.after },
      page: { before: input.page.before, after: input.page.after },
    },
    render:
      input.node || input.browser ? { node: time(input.node), browser: time(input.browser) } : null,
  }
}
