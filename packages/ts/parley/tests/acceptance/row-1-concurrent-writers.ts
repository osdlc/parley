/**
 * Row 1, no known way to lose an answer: the concurrent-writer tests pass `runs` times in a row
 * (the bar is 50), each run a fresh test run. The tests are the suite's own: two tabs
 * in a real browser, CLI replies landing while the page saves, and a PUT body split inside a
 * multibyte character. Every named test must run and pass in every run; a renamed or removed
 * test fails the row.
 */
import {
  runTests,
  counts,
  type RowOptions,
  type RowResult,
  SEE_OUTPUT,
  timed,
  whyFailed,
} from './lib.ts'

const FILES = ['two-tabs.spec.ts', 'one-writer.test.ts', 'serve-events.test.ts']
const EXPECTED = [
  "two tabs on one document > one tab answering between the other's keystrokes keeps both answers",
  'two tabs on one document > two tabs answering different questions at the same moments both keep their answers',
  'with a server running > ten tabs saving at once each keep their comment',
  'with a server running > 40 agent replies sent while the page saves all land, in order, and the CLI says so',
  'with no server running > 20 replies sent at once all land',
  'with no server running > replies, a reopen and a read mark at once all land',
  'a PUT whose body is split inside a multibyte character is stored intact',
]

export async function run({ runs }: RowOptions): Promise<RowResult> {
  const title = 'No known way to lose an answer'
  const [result, seconds] = await timed(async () => {
    let tests = 0
    for (let i = 1; i <= runs; i++) {
      const t = await runTests(FILES, EXPECTED)
      if (!t.ok)
        return {
          status: 'fail' as const,
          summary: `Run ${i} of ${runs} failed (${counts(t)}).`,
          details: [`Run ${i}: ${whyFailed(t)}.`, SEE_OUTPUT],
          output: t.tail,
        }
      tests = t.pass
    }
    return {
      status: 'pass' as const,
      summary: `${runs} of ${runs} runs in a row passed, ${tests} tests in each run.`,
      details: [],
      output: [],
    }
  })
  const rest = result
  return {
    row: '1',
    title,
    ...rest,
    details: [
      `Tests: ${FILES.join(', ')}, filtered to ${EXPECTED.length} named two-tab, CLI-reply-during-save and split UTF-8 tests. Each must run and pass in every run.`,
      ...rest.details,
    ],
    seconds,
  }
}
