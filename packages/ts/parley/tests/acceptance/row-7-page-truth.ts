/**
 * Row 7, the page says what is true: the suite's page-status tests in a real browser. With no
 * listener the header says so; stopping the server shows a banner within 5 seconds; a static page
 * has no Send button. Every named test must run and pass.
 *
 * The script requires all 5 of 5 runs in a row to pass. That is stricter than the bar, which sets
 * no repeat count; it is here because the banner test can be slow to show, and one pass could hide it.
 */
import {
  runTests,
  counts,
  type RowResult,
  SEE_OUTPUT,
  type TestRun,
  timed,
  whyFailed,
} from './lib.ts'

const EXPECTED = [
  'the page says what is true > AC-1: with no listener the header says so and no thread shows a typing row',
  'the page says what is true > AC-2: stopping the server shows a line within 5 seconds; it goes once the server is back',
  'the page says what is true > AC-3: a static page has no Send button; Export is the main action and sends everything',
]

const RUNS = 5

export async function run(): Promise<RowResult> {
  const [runs, seconds] = await timed(async () => {
    const all: TestRun[] = []
    for (let i = 0; i < RUNS; i++) all.push(await runTests(['page-status.spec.ts'], EXPECTED))
    return all
  })
  const passed = runs.filter((t) => t.ok).length
  const failures = [...new Set(runs.flatMap((t) => (t.ok ? [] : [whyFailed(t)])))]
  return {
    row: '7',
    title: 'The page says what is true',
    status: passed === RUNS ? 'pass' : 'fail',
    summary: `No-listener header, server-stopped banner and static-page tests: ${passed} of ${RUNS} runs in a row passed.`,
    details: [
      'Tests: page-status.spec.ts AC-1, AC-2 and AC-3. Each must run and pass.',
      `The script requires ${RUNS} of ${RUNS} runs in a row to pass. This is stricter than the bar, which sets no repeat count.`,
      ...runs.map((t, i) => `Run ${i + 1}: ${counts(t)}.`),
      ...failures.map((f) => `Failure: ${f}.`),
      ...(failures.length ? [SEE_OUTPUT] : []),
    ],
    output: runs.flatMap((t) => (t.ok ? [] : t.tail)),
    seconds,
  }
}
