/**
 * `npm run fuzz -- [name…] [--seed N] [--runs N]` runs the fuzzers long. With no name it runs all
 * of them. It prints the seed first; a failure prints fast-check's seed, the shrunk counterexample
 * and a line that replays it. Exits 1 when any fuzzer fails. `tests/fuzz.test.ts` runs the same
 * properties briefly in the unit suite.
 */
import { ALL } from './all.ts'
import { out, parseArgs } from './lib.ts'

const args = parseArgs(process.argv.slice(2))
const unknown = args.names.filter((n) => !ALL.some((f) => f.name === n))
if (args.error || unknown.length) {
  process.stderr.write(
    `${args.error ?? `unknown fuzzer ${unknown.join(', ')}`}\n` +
      `usage: npm run fuzz -- [${ALL.map((f) => f.name).join('|')}] [--seed N] [--runs N]\n`,
  )
  process.exit(2)
}

const seed = args.seed ?? Math.floor(Math.random() * 2 ** 31)
const chosen = args.names.length ? ALL.filter((f) => args.names.includes(f.name)) : ALL
out(`seed ${seed}${args.seed === undefined ? ' (random; pass --seed to replay)' : ''}`)

let failed = 0
let skipped = 0
for (const f of chosen) {
  const runs = args.runs ?? f.runs
  out(`\n== ${f.name}: ${f.about} (${runs} runs)`)
  const t0 = performance.now()
  let skip: string | undefined
  let error: unknown
  try {
    const result = await f.run({ runs, seed, fixed: true })
    skip = result?.skipped
  } catch (e) {
    error = e
  }
  const secs = ((performance.now() - t0) / 1000).toFixed(1)
  if (skip) {
    out(`skip ${f.name}: ${skip}`)
    skipped++
  } else if (error) {
    failed++
    out(`FAIL ${f.name} [${secs}s]\n`)
    out(String((error as Error)?.message ?? error).replace(/^/gm, '  '))
    out(
      `\n  reproduce: npm run fuzz -- ${f.name} --seed ${seed}${args.runs === undefined ? '' : ` --runs ${args.runs}`}`,
    )
  } else out(`ok   ${f.name} [${secs}s]`)
}
out(
  `\n${failed ? `${failed} of ${chosen.length} fuzzers failed` : `all ${chosen.length - skipped} that ran passed`}${skipped ? `, ${skipped} skipped` : ''} (seed ${seed})`,
)
process.exit(failed ? 1 : 0)
