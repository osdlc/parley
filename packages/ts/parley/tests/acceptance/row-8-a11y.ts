/**
 * Row 8, keyboard and WCAG AA basics. The accessibility work adds axe-core and
 * `tests/a11y.spec.ts`, which runs axe on every example in light and dark, tabs through every item
 * and checks `j`/`k`. This row runs that file. Until it lands, the row reports pending.
 */
import { existsSync } from 'node:fs'
import { join } from 'node:path'

import { runTests, counts, PKG, type RowResult, SEE_OUTPUT, whyFailed } from './lib.ts'

const FILE = 'a11y.spec.ts'
const TITLE = 'Keyboard and WCAG AA basics'

export async function run(): Promise<RowResult> {
  if (!existsSync(join(PKG, 'tests', FILE)))
    return {
      row: '8',
      title: TITLE,
      status: 'pending',
      summary: `Waits for the accessibility tests: tests/${FILE} is not on this branch.`,
      details: ['Rerun this row once the accessibility tests are on the branch.'],
      seconds: 0,
    }
  const t = await runTests([FILE])
  return {
    row: '8',
    title: TITLE,
    status: t.ok ? 'pass' : 'fail',
    summary: `axe-core, Tab order and j/k tests: ${counts(t)}.`,
    details: [`Tests: tests/${FILE}.`, ...(t.ok ? [] : [`Failure: ${whyFailed(t)}.`, SEE_OUTPUT])],
    output: t.ok ? [] : t.tail,
    seconds: t.seconds,
  }
}
