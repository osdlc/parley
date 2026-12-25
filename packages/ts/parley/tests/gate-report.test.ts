import { readdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { spawnRunner } from '@osdlc/command-seam'
import { describe, expect, test } from 'vitest'

import {
  evaluate,
  ledgerFields,
  markdown,
  pctChange,
  quantile,
  signedPct,
  summarize,
  type GateInput,
  type Summary,
} from '../scripts/gate-report.ts'
import { NODE_TS } from './node-ts.ts'

/** A summary with only the median set, for gate tests. */
const at = (median: number): Summary => ({ n: 10, median, madPct: 1, p10: median, p90: median })

function input(over: Partial<GateInput> = {}): GateInput {
  return {
    bundle: { before: 1000, after: 1000 },
    page: {
      before: 1000,
      after: 1000,
      file: { before: 'examples/a.json', after: 'examples/a.json' },
    },
    node: { before: at(10), after: at(10) },
    browser: { before: at(100), after: at(100) },
    docs: 7,
    ...over,
  }
}

describe('statistics', () => {
  test('quantile interpolates between neighbours', () => {
    expect(quantile([1, 2, 3, 4], 0.5)).toBe(2.5)
    expect(quantile([1, 2, 3, 4], 0)).toBe(1)
    expect(quantile([1, 2, 3, 4], 1)).toBe(4)
    expect(quantile([10, 20, 30, 40, 50, 60, 70, 80, 90, 100, 110], 0.1)).toBe(20)
    expect(() => quantile([], 0.5)).toThrow()
  })

  test('summarize gives the median and the median absolute deviation as a percent', () => {
    const s = summarize([12, 10, 11, 9, 8, 100])
    expect(s.n).toBe(6)
    expect(s.median).toBe(10.5)
    // deviations 1.5, 0.5, 0.5, 1.5, 2.5, 89.5: median 1.5, so 1.5 / 10.5.
    expect(s.madPct).toBeCloseTo((1.5 / 10.5) * 100)
    expect(s.p10).toBeLessThan(s.median)
    expect(s.p90).toBeGreaterThan(s.median)
  })

  test('pctChange and signedPct', () => {
    expect(pctChange(100, 102)).toBe(2)
    expect(pctChange(0, 0)).toBe(0)
    expect(signedPct(2)).toBe('+2.0%')
    expect(signedPct(-1.25)).toBe('-1.3%')
    expect(signedPct(-0.01)).toBe('0.0%')
    expect(signedPct(0.01)).toBe('0.0%')
    expect(signedPct(pctChange(0, 5))).toBe('new')
  })
})

describe('the soft gate', () => {
  test('no change passes', () => {
    expect(evaluate(input())).toEqual({ pass: true, overruns: [], reason: undefined })
  })

  test('page growth of exactly 2% passes; more fails', () => {
    const page = (after: number) => ({ ...input().page, after })
    expect(evaluate(input({ page: page(1020) })).pass).toBe(true)
    const v = evaluate(input({ page: page(1021) }))
    expect(v.pass).toBe(false)
    expect(v.overruns).toEqual(['largest page gzip +2.1% (limit +2%)'])
  })

  test('a render slowdown over 5% fails, in node or in the browser', () => {
    expect(evaluate(input({ node: { before: at(10), after: at(10.5) } })).pass).toBe(true)
    expect(evaluate(input({ node: { before: at(10), after: at(10.6) } })).overruns).toEqual([
      'render in node +6.0% (limit +5%)',
    ])
    expect(evaluate(input({ browser: { before: at(100), after: at(110) } })).overruns).toEqual([
      'page ready in Chromium +10.0% (limit +5%)',
    ])
  })

  test('a speed-up and a smaller page pass', () => {
    const v = evaluate(
      input({
        node: { before: at(10), after: at(5) },
        page: { ...input().page, after: 500 },
      }),
    )
    expect(v.pass).toBe(true)
  })

  test('bundle growth is reported, not gated', () => {
    expect(evaluate(input({ bundle: { before: 1000, after: 2000 } })).pass).toBe(true)
  })

  test('a written reason lets an overrun pass; a blank one does not', () => {
    const slow = input({ browser: { before: at(100), after: at(120) } })
    expect(evaluate(slow, 'new block needs it')).toEqual({
      pass: true,
      overruns: ['page ready in Chromium +20.0% (limit +5%)'],
      reason: 'new block needs it',
    })
    expect(evaluate(slow, '   ').pass).toBe(false)
  })

  test('the gate compares the rounded figure the table shows', () => {
    // +5.04% shows as +5.0% and passes; +5.06% shows as +5.1% and fails.
    expect(evaluate(input({ node: { before: at(100), after: at(105.04) } })).pass).toBe(true)
    expect(evaluate(input({ node: { before: at(100), after: at(105.06) } })).overruns).toEqual([
      'render in node +5.1% (limit +5%)',
    ])
    const page = (after: number) => ({ ...input().page, after })
    expect(evaluate(input({ page: page(1020.4) })).pass).toBe(true)
    expect(evaluate(input({ page: page(1020.6) })).pass).toBe(false)
  })

  test('a skipped measure is not gated', () => {
    expect(evaluate(input({ browser: undefined })).pass).toBe(true)
  })
})

describe('the report', () => {
  const meta = { base: 'origin/main (abc)', head: 'working tree' }

  test('head-only examples are listed apart and do not change the verdict', () => {
    const headOnly = [{ file: 'code/review-diff.json', gzip: 69378, nodeMs: 1.58 }]
    const withHeadOnly = input({ headOnly })
    expect(evaluate(withHeadOnly)).toEqual(evaluate(input()))
    const md = markdown(withHeadOnly, evaluate(withHeadOnly), meta)
    expect(md).toContain('| `code/review-diff.json` | 69378 B (67.8 KB) | 1.58 ms |')
    expect(markdown(input(), evaluate(input()), meta)).not.toContain('Head-only')
  })

  test('the markdown table has every measure and the verdict', () => {
    const md = markdown(input(), evaluate(input()), meta)
    expect(md).toContain('| Measure | Base | Head | Change | Limit |')
    expect(md).toContain(
      '| `parley.mjs` (gzip) | 1000 B (1.0 KB) | 1000 B (1.0 KB) | 0 B (0.0%) | reported only |',
    )
    expect(md).toContain('largest page (gzip), `examples/a.json`')
    expect(md).toContain(
      '| render in node (all documents) | 10.00 ms ±1.0% | 10.00 ms ±1.0% | 0.0% | +5% |',
    )
    expect(md).toContain('page ready in Chromium (all documents) | 100.0 ms ±1.0%')
    expect(md).toContain('median of 10 runs per side over 7 benchmark documents')
    expect(md).toContain('Soft gate: pass.')
    expect(md).not.toContain('Partial run')
  })

  test('an overrun names the measure and the reason, or asks for one', () => {
    const slow = input({ node: { before: at(10), after: at(12) } })
    expect(markdown(slow, evaluate(slow), meta)).toContain(
      'No reason given: the PR does not merge until one is written',
    )
    const md = markdown(slow, evaluate(slow, 'worth it'), meta)
    expect(md).toContain('Soft gate: over the limit: render in node +20.0% (limit +5%).')
    expect(md).toContain('Reason: worth it')
  })

  test('a skipped browser run says so', () => {
    const md = markdown(input({ browser: undefined }), evaluate(input()), meta)
    expect(md).toContain('| page ready in Chromium | skipped | skipped | | |')
    expect(md).toContain("A PR's `## Size` section needs a full run.")
  })

  test('a different largest page names both files', () => {
    const page = {
      before: 1,
      after: 2,
      file: { before: 'examples/a.json', after: 'examples/b.json' },
    }
    expect(markdown(input({ page }), evaluate(input({ page })), meta)).toContain(
      '`examples/a.json` → `examples/b.json`',
    )
  })

  test('ledger fields match the ledger README', () => {
    expect(ledgerFields(input())).toEqual({
      size: { bundle: { before: 1000, after: 1000 }, page: { before: 1000, after: 1000 } },
      render: { node: { before: 10, after: 10 }, browser: { before: 100, after: 100 } },
    })
    // The ledger holds the figure the table prints.
    expect(
      ledgerFields(input({ browser: { before: at(653.14), after: at(647.56) } })).render?.browser,
    ).toEqual({ before: 653.1, after: 647.6 })
    expect(ledgerFields(input({ browser: undefined })).render).toEqual({
      node: { before: 10, after: 10 },
      browser: null,
    })
  })
})

describe('the gate script', () => {
  const SCRIPT = join(import.meta.dirname, '..', 'scripts', 'gate.ts')
  const run = (...args: string[]) =>
    spawnRunner(process.execPath).run([...NODE_TS, SCRIPT, ...args], {
      cwd: join(import.meta.dirname, '..'),
    })
  const temps = () => readdirSync(tmpdir()).filter((f) => f.startsWith('parley-gate-'))

  test('a bad base fails clearly and leaves nothing behind', () => {
    const before = temps()
    const r = run('--base', 'no-such-ref-xyz')
    expect(r.exitCode).toBe(2)
    expect(r.stderr).toContain('no-such-ref-xyz')
    expect(temps()).toEqual(before)
  })

  test('a flag without its value exits 2', () => {
    expect(run('--reason').exitCode).toBe(2)
    expect(run('--rounds', '0').exitCode).toBe(2)
    expect(run('--browser-rounds', '4').exitCode).toBe(2)
  })
})
