/**
 * The render-time benchmark behind `gate.ts`. Two measures, each over the same benchmark
 * documents for both sides (`selectBench` drops examples the base cannot render):
 *
 * - render in node: `renderDoc` turning every benchmark document into its HTML page, in process.
 *   This is the work `parley render` and `parley serve` do per page.
 * - page ready in Chromium: a fresh browser context opens each document from that side's own
 *   `parley serve` server, and the time runs from navigation start to the first frame after both
 *   the load event and the page's first answers fetch (the `#persist` pill leaves '…', the marker
 *   the browser tests wait on). This is what the reviewer waits for.
 *
 * A sample is one pass over every document. Warm-up samples are dropped. Rounds alternate the
 * order of the two sides (AB, BA, AB, ...), so drift on the machine falls on both equally.
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { gzipSync } from 'node:zlib'

import type { ParleyDoc } from '../src/lib/compose.ts'
import { median, type HeadOnlyDoc } from './gate-report.ts'

/** The examples the benchmark renders: the largest, and one of each other block family. */
export const BENCH_EXAMPLES = [
  'sql/orders-design-review.json',
  'routing/model-routing.json',
  'numbers/checkout-perf-review.json',
  'code/review-diff.json',
  'code/ship-order-flow.json',
  'code/order-api.json',
  'process/pr-review.json',
] as const

/** How many copies of the examples' blocks the synthetic large document holds. */
export const LARGE_COPIES = 3

/**
 * A large document: every block of `sources`, `copies` times. Ids must be unique across the
 * document, so each copy rewrites every id it holds, and every value equal to one of them (the
 * references), to `c<copy>-<doc id>-<id>`; inside a `values` map the keys are ids too.
 */
export function largeDoc(sources: readonly ParleyDoc[], copies = LARGE_COPIES): ParleyDoc {
  const blocks: unknown[] = []
  for (let c = 0; c < copies; c++)
    for (const doc of sources) {
      const ids = new Set<string>()
      collectIds(doc.blocks, ids)
      const map = new Map([...ids].map((id) => [id, `c${c}-${doc.id}-${id}`]))
      blocks.push(...(rewrite(doc.blocks, map, undefined) as unknown[]))
    }
  return {
    id: 'large',
    title: 'Large synthetic document',
    summary: `Every block of the benchmark examples, ${copies} times.`,
    created: '2026-10-21',
    blocks,
    questions: [],
  } as unknown as ParleyDoc
}

function collectIds(x: unknown, ids: Set<string>): void {
  if (Array.isArray(x)) for (const v of x) collectIds(v, ids)
  else if (x && typeof x === 'object')
    for (const [k, v] of Object.entries(x)) {
      if (k === 'id' && typeof v === 'string') ids.add(v)
      collectIds(v, ids)
    }
}

function rewrite(x: unknown, map: Map<string, string>, parentKey: string | undefined): unknown {
  if (Array.isArray(x)) return x.map((v) => rewrite(v, map, parentKey))
  if (x && typeof x === 'object')
    return Object.fromEntries(
      Object.entries(x).map(([k, v]) => [
        parentKey === 'values' ? (map.get(k) ?? k) : k,
        k === 'type' ? v : rewrite(v, map, k),
      ]),
    )
  return typeof x === 'string' ? (map.get(x) ?? x) : x
}

/** A benchmark example: its file under `examples/` and the parsed document. */
export interface BenchExample {
  file: string
  doc: ParleyDoc
}

/** The benchmark examples, read from the package at `pkg`. */
export function benchExamples(pkg: string): BenchExample[] {
  return BENCH_EXAMPLES.map((file) => ({
    file,
    doc: JSON.parse(readFileSync(join(pkg, 'examples', file), 'utf8')) as ParleyDoc,
  }))
}

/** The benchmark documents, read from the package at `pkg`: the examples, then the large one. */
export function benchDocs(pkg: string): ParleyDoc[] {
  const docs = benchExamples(pkg).map((e) => e.doc)
  return [...docs, largeDoc(docs)]
}

/**
 * Splits the examples by what the base can render. The comparison set is the examples both sides
 * render, then the large document built from that set only, so it stays comparable. An example
 * the base rejects (a block type it does not know yet) is head-only: the gate reports it
 * separately and does not gate it.
 */
export function selectBench(
  examples: readonly BenchExample[],
  baseRenders: (doc: ParleyDoc) => boolean,
): { common: ParleyDoc[]; headOnly: BenchExample[] } {
  const docs = examples.filter((e) => baseRenders(e.doc)).map((e) => e.doc)
  return {
    common: [...docs, largeDoc(docs)],
    headOnly: examples.filter((e) => !docs.includes(e.doc)),
  }
}

/** The error `compose` throws for a block type the renderer does not know. */
const UNKNOWN_BLOCK = /unknown type/

/**
 * The page, or undefined when the renderer does not know a block type in the document. Any other
 * error is a bug in the renderer and propagates, so it cannot hide a common example.
 */
export function tryRender(render: (doc: ParleyDoc) => string, doc: ParleyDoc): string | undefined {
  try {
    return render(doc)
  } catch (e) {
    if (e instanceof Error && UNKNOWN_BLOCK.test(e.message)) return undefined
    throw e
  }
}

/** True when the renderer renders the document; see `tryRender`. */
export function rendersWith(render: (doc: ParleyDoc) => string): (doc: ParleyDoc) => boolean {
  return (doc) => tryRender(render, doc) !== undefined
}

/** Head-only examples: gzip page size and median node render time, on the head only. */
export function timeHeadOnly(
  render: (doc: ParleyDoc) => string,
  examples: readonly BenchExample[],
  opts: { warmup: number; rounds: number },
): HeadOnlyDoc[] {
  return examples.map(({ file, doc }) => {
    const times: number[] = []
    let page = ''
    for (let i = 0; i < opts.warmup + opts.rounds; i++) {
      const t = performance.now()
      page = render(doc)
      if (i >= opts.warmup) times.push(performance.now() - t)
    }
    return { file, gzip: gzipSync(page).length, nodeMs: median(times) }
  })
}

/** The sides in the order round `i` runs them: AB on even rounds, BA on odd ones. */
export function roundOrder<T>(i: number, a: T, b: T): [T, T] {
  return i % 2 === 0 ? [a, b] : [b, a]
}

export interface Samples {
  before: number[]
  after: number[]
}

/** Run `warmup + rounds` interleaved rounds of `sample` per side; keep the measured ones. */
export async function interleaved(
  sample: (side: 'before' | 'after') => Promise<number> | number,
  opts: { warmup: number; rounds: number },
): Promise<Samples> {
  const out: Samples = { before: [], after: [] }
  for (let i = 0; i < opts.warmup + opts.rounds; i++)
    for (const side of roundOrder(i, 'before' as const, 'after' as const)) {
      const ms = await sample(side)
      if (i >= opts.warmup) out[side].push(ms)
    }
  return out
}

type Render = (doc: ParleyDoc) => string

/** Render in node: one sample renders every document once. */
export function timeNode(
  render: { before: Render; after: Render },
  docs: readonly ParleyDoc[],
  opts: { warmup: number; rounds: number },
): Promise<Samples> {
  let sink = 0
  return interleaved((side) => {
    const r = render[side]
    const t = performance.now()
    for (const d of docs) sink += r(d).length
    const ms = performance.now() - t
    // Uses the output so the engine cannot drop the render as dead code; never true.
    if (sink < 0) throw new Error('unreachable')
    return ms
  }, opts)
}

/**
 * Runs in the page before its own scripts: records `__parleyReady` (ms since navigation start)
 * at the first frame after the load event and the first answers fetch. A string, not a function:
 * tsx adds helper calls to a function's source that do not exist in the page.
 */
export const READY_PROBE = `(() => {
  const settled = () => {
    const pill = document.querySelector('#persist');
    return !pill || pill.textContent !== '\u2026';
  };
  const done = () => requestAnimationFrame(() => setTimeout(() => { window.__parleyReady = performance.now(); }, 0));
  addEventListener('load', () => {
    if (settled()) return done();
    const watch = new MutationObserver(() => {
      if (!settled()) return;
      watch.disconnect();
      done();
    });
    watch.observe(document.body, { subtree: true, childList: true, characterData: true });
  });
})();`

/** Page ready in Chromium: one sample opens every document once, each in a fresh context. */
export async function timeBrowser(
  urls: { before: string[]; after: string[] },
  opts: { warmup: number; rounds: number; onLaunch?: (close: () => Promise<void>) => void },
): Promise<Samples> {
  const { chromium } = await import('@playwright/test')
  const browser = await chromium.launch()
  opts.onLaunch?.(() => browser.close())
  try {
    const open = async (url: string): Promise<number> => {
      const context = await browser.newContext({ viewport: { width: 1440, height: 900 } })
      try {
        await context.addInitScript({ content: READY_PROBE })
        const page = await context.newPage()
        await page.goto(url)
        // `evaluate` is not blocked by the page's CSP; `waitForFunction` is.
        const end = Date.now() + 30_000
        for (;;) {
          const t = await page.evaluate<number | undefined>('window.__parleyReady')
          if (t !== undefined) return t
          if (Date.now() > end) throw new Error(`page never became ready: ${url}`)
          await new Promise((r) => setTimeout(r, 10))
        }
      } finally {
        await context.close()
      }
    }
    return await interleaved(async (side) => {
      let total = 0
      for (const url of urls[side]) total += await open(url)
      return total
    }, opts)
  } finally {
    await browser.close()
  }
}
