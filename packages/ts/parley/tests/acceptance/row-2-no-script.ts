/**
 * Row 2, no script runs from content. The suite's escape tests render every block field and every
 * answers-file field with hostile strings, in the HTML and in a real browser under the page CSP;
 * the file tests check that an `x/` SVG is served sandboxed; the CSP tests run every example and
 * the file viewer on a text file and a PDF with no violation, and check `/d/` sends a CSP. The
 * escape and CSP fuzzers then run with a fixed seed. Every named test must run and pass.
 */
import {
  runTests,
  counts,
  fuzz,
  FUZZ_SEED,
  type RowResult,
  SEE_OUTPUT,
  timed,
  whyFailed,
} from './lib.ts'

const FILES = [
  'escape.test.ts',
  'page-escape.spec.ts',
  'page-csp.spec.ts',
  'files.test.ts',
  'server-input.test.ts',
]
const EXPECTED = [
  'no markup leaks from content > a document with every block type and hostile text adds no element, handler or URL',
  'no markup leaks from content > enum and URL fields that fail check render as plain text, never as markup',
  'no markup leaks from content > a non-http(s) serve --storybook reaches no frame',
  'no markup leaks from content > fields that should be numbers print nothing from a hostile string',
  'no markup leaks from content > check reserves the option id the page uses for asking back',
  'no markup leaks from content > an option label that is not a string is a check problem, not a crash',
  'no markup leaks from content > the index page prints every answers-file and document field as text',
  'answers file and document values on the page > render as text: no element, no script, and the thread still shows',
  'answers file and document values on the page > a finished time that is not a string does not stop the page',
  'the page script has no copy of the ask value',
  "pages under their CSP > the shell's scripts run with no violation; an injected handler does not",
  'pages under their CSP > every example, and the file viewer on a text file and a PDF, run with no violation',
  'the server > /x/ is nosniff and sandboxed as /f/ is',
  'the server > a page carries a CSP that allows only the shell scripts by hash',
  'the server > the index and a file page run only their own script',
  'the page CSP > every script in every example page is allowed by the policy',
  'the page CSP > a script a document smuggles in has no matching hash',
]

export async function run(): Promise<RowResult> {
  const [[t, f], seconds] = await timed(async () => [
    await runTests(FILES, EXPECTED),
    await fuzz(['escape', 'csp']),
  ])
  return {
    row: '2',
    title: 'No script runs from content',
    status: t.ok && f.ok ? 'pass' : 'fail',
    summary: `Escape, SVG and CSP tests: ${counts(t)}. Escape and CSP fuzzers: ${f.ok ? 'passed' : 'failed'}.`,
    details: [
      `Tests: ${FILES.join(', ')}, filtered to ${EXPECTED.length} named escape, x/ SVG, PDF viewer and CSP tests. Each must run and pass.`,
      `Fuzzers (seed ${FUZZ_SEED}):`,
      ...f.lines.map((l) => `  ${l}`),
      ...(t.ok ? [] : [`Tests: ${whyFailed(t)}.`]),
      ...(t.ok && f.ok ? [] : [SEE_OUTPUT]),
    ],
    output: [...t.tail, ...f.output],
    seconds,
  }
}
