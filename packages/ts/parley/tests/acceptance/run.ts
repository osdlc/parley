/**
 * `npm run acceptance -- [--only 1,3,smoke] [--runs N]`: runs the scripted rows of the alpha bar
 * (1 to 3, 7 to 9 and the Firefox and WebKit smoke run), prints pass or fail per row, and writes
 * the results page `alpha-bar-results.json`. Rows not run keep what the page held. Not part of
 * `npm test`.
 *
 * The exit code judges the whole bar as the page records it after the run, rows 1 to 9 and the
 * smoke run, not only the rows just run:
 *
 *   0  every row passed
 *   1  at least one row failed
 *   2  bad arguments
 *   3  no row failed, but some row is still pending (row 4 before its eval is recorded, row 5 until a person runs the cold review)
 *
 * The last line names the rows that are not met.
 */
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import type { RowOptions, RowResult } from './lib.ts'
import { secs } from './lib.ts'
import { readPageStatuses, RESULTS, ROWS, writeResults } from './results.ts'
import * as row1 from './row-1-concurrent-writers.ts'
import * as row2 from './row-2-no-script.ts'
import * as row3 from './row-3-server.ts'
import * as row7 from './row-7-page-truth.ts'
import * as row8 from './row-8-a11y.ts'
import * as row9 from './row-9-install.ts'
import * as smoke from './smoke-browsers.ts'

const SCRIPTED: [string, (o: RowOptions) => Promise<RowResult>][] = [
  ['1', row1.run],
  ['2', row2.run],
  ['3', row3.run],
  ['7', row7.run],
  ['8', row8.run],
  ['9', row9.run],
  ['smoke', smoke.run],
]

/** The bar's count for row 1. */
export const BAR_RUNS = 50

function parse(argv: string[]): { only?: string[]; runs: number } | string {
  let only: string[] | undefined
  let runs = BAR_RUNS
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]!
    if (a === '--only') only = (argv[++i] ?? '').split(',').filter(Boolean)
    else if (a === '--runs') runs = Number(argv[++i])
    else return `unknown argument ${a}`
  }
  if (!Number.isInteger(runs) || runs < 1) return '--runs needs a whole number from 1'
  const unknown = only?.filter((r) => !SCRIPTED.some(([n]) => n === r)) ?? []
  if (unknown.length)
    return `--only: no scripted row ${unknown.join(', ')} (rows 4 and 5 are recorded runs)`
  return only ? { only, runs } : { runs }
}

const args = parse(process.argv.slice(2))
if (typeof args === 'string') {
  process.stderr.write(`${args}\nusage: npm run acceptance -- [--only 1,3,smoke] [--runs N]\n`)
  process.exit(2)
}

// A server records itself under the user's state folder; keep these runs out of the real one.
const state = mkdtempSync(join(tmpdir(), 'parley-acceptance-state-'))
process.env['XDG_STATE_HOME'] = state

const results: RowResult[] = []
try {
  for (const [row, run] of SCRIPTED) {
    if (args.only && !args.only.includes(row)) continue
    process.stdout.write(`row ${row}: running…\n`)
    let r: RowResult
    try {
      r = await run({ runs: args.runs })
    } catch (e) {
      r = {
        row,
        title: '',
        status: 'fail',
        summary: `The script threw: ${String(e)}`,
        details: [],
        seconds: 0,
      }
    }
    results.push(r)
    process.stdout.write(
      `row ${row}: ${r.status.toUpperCase()} (${secs(r.seconds)}) ${r.summary}\n`,
    )
    for (const d of [...(r.status === 'fail' ? r.details : []), ...(r.output ?? [])])
      process.stdout.write(`    ${d.replaceAll('\n', '\n    ')}\n`)
  }
  if (args.runs !== BAR_RUNS && results.some((r) => r.row === '1'))
    results
      .find((r) => r.row === '1')!
      .details.unshift(`Ran with --runs ${args.runs}; the bar is ${BAR_RUNS}.`)
  await writeResults(results)
  process.stdout.write(`results: ${RESULTS}\n`)
} finally {
  rmSync(state, { recursive: true, force: true })
}
const label = (row: string) => (row === 'smoke' ? 'the smoke run' : `row ${row}`)
const statuses = readPageStatuses()
const rowsWith = (status: string) =>
  ROWS.map(([row]) => row).filter((row) => statuses.get(row) === status)
const failed = rowsWith('fail')
const pending = rowsWith('pending')
const notMet = [
  ...(failed.length ? [`failed: ${failed.map(label).join(', ')}`] : []),
  ...(pending.length ? [`not yet passed (pending): ${pending.map(label).join(', ')}`] : []),
]
process.stdout.write(
  notMet.length ? `bar not met. ${notMet.join('. ')}.\n` : 'bar met: every row passed.\n',
)
process.exit(failed.length ? 1 : pending.length ? 3 : 0)
