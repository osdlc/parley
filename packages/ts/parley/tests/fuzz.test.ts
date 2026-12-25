/**
 * A short, fixed-seed run of each fuzzer in the unit suite. The properties are the ones
 * `npm run fuzz` runs long, with a random seed (see "Fuzzing" in docs/planning/development.md). A failure
 * here prints fast-check's seed and shrunk counterexample; `PARLEY_FUZZ_SEED=<n>` changes the seed
 * and `npm run fuzz -- <name> --seed <n>` replays it at length.
 */
import { describe, test } from 'vitest'

import { ALL } from '../fuzz/all.ts'

const seed = Number(process.env['PARLEY_FUZZ_SEED'] ?? 20261021)

describe('fuzz, quick run', () => {
  for (const f of ALL.filter((x) => x.quickRuns !== undefined))
    test(`${f.name}: ${f.about}`, { timeout: 60_000 }, async () => {
      await f.run({ runs: f.quickRuns!, seed, fixed: false })
    })
})
