/**
 * Blocking questions in a real browser: listed first and marked in words, a tallest meter bar,
 * counted in the tally and the contents; Finish review warns while one has no current answer,
 * names it with a link, and still lets the reviewer request changes.
 */
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { chromium, expect, test } from '@playwright/test'

import { startServer, type Server } from '../src/commands/serve.ts'
import { allQuestions, sentItems } from '../src/lib/answers.ts'
import { emptyAnswers, type Answers } from '../src/lib/doc.ts'
import { cspSafe } from './csp-wait.ts'
import { BLOCKING_DOC, blockingDoc } from './priority-fixture.ts'
import { pressIn } from './panes.ts'

interface Page {
  goto(url: string): Promise<unknown>
  setViewportSize(size: { width: number; height: number }): Promise<void>
  waitForFunction(fn: string, arg?: unknown, opts?: { timeout: number }): Promise<unknown>
  evaluate<T>(fn: string): Promise<T>
  click(selector: string): Promise<void>
  on(event: 'pageerror', fn: (e: Error) => void): void
  close(): Promise<void>
}
interface Browser {
  newPage(): Promise<Page>
  close(): Promise<void>
}

const WAIT = { timeout: 45_000 }
const READY = `document.querySelector('#persist').textContent !== '…'`

let browser: Browser | undefined
let base: string
let dir: string
let server: Server
let port = 0

/** Each test reads or writes its own copy of the document. */
const COPIES = ['marks', 'warn', 'go', 'answer', 'finish', 'done', 'stale', 'asked']
/** Answers seeded before the page opens: one given to an older wording, one asked back. */
const AT = '2026-10-23T09:00:00.000Z'
const SEEDED: Record<string, Answers['choices']> = {
  stale: { 'q-stop': { selected: [], note: 'Yes.', at: AT, hash: 'aaaaaaaaaaaa', revision: 1 } },
  asked: { 'q-stop': { selected: [], ask: 'For how long?', at: AT, revision: 1 } },
}
test.beforeAll(async () => {
  browser = (await chromium.launch()) as unknown as Browser
  base = mkdtempSync(join(tmpdir(), 'parley-blocking-'))
  dir = join(base, 'docs')
  mkdirSync(dir)
  for (const c of COPIES)
    writeFileSync(
      join(dir, `${BLOCKING_DOC}-${c}.json`),
      JSON.stringify({ ...blockingDoc, id: `${BLOCKING_DOC}-${c}` }),
    )
  for (const [c, choices] of Object.entries(SEEDED))
    writeFileSync(
      join(dir, `${BLOCKING_DOC}-${c}.answers.json`),
      JSON.stringify({ ...emptyAnswers(`${BLOCKING_DOC}-${c}`), choices }),
    )
  server = startServer({ dir, port: 0, root: base })
  port = await server.ready
})
test.afterAll(async () => {
  await server?.close()
  await browser?.close()
  rmSync(base, { recursive: true, force: true })
})

const open = async (copy: string) => {
  const page = cspSafe(await browser!.newPage())
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.setViewportSize({ width: 1440, height: 800 })
  await page.goto(`http://127.0.0.1:${port}/d/${BLOCKING_DOC}-${copy}`)
  await page.waitForFunction(READY, undefined, WAIT)
  await page.evaluate(`document.querySelector('#intro-close')?.click()`)
  return { page, errors }
}
const openSheet = async (page: Page) => {
  await pressIn(page, '#finish')
  await page.waitForFunction(`!document.querySelector('#finish-sheet').hidden`, undefined, WAIT)
}
const answer = (page: Page, id: string, text: string) =>
  page.evaluate(
    `(() => { const t = document.querySelector('[data-question-note="${id}"]'); t.value = ${JSON.stringify(text)}; t.dispatchEvent(new Event('input', { bubbles: true })); })()`,
  )

test('a blocking question is listed first, marked in words, and counted apart', async () => {
  test.setTimeout(60_000)
  const { page, errors } = await open('marks')
  expect(
    await page.evaluate<string[]>(
      `[...document.querySelectorAll('#qpane .question')].map((q) => q.dataset.question)`,
    ),
  ).toEqual(['q-stop', 'q-data', 'q-name', 'q-colour'])
  expect(
    await page.evaluate<string>(`document.querySelector('#q-q-stop .q-pri').textContent`),
  ).toBe('Blocking')
  const seg = `document.querySelector('.qseg[data-nav-question="q-stop"]')`
  expect(await page.evaluate<string>(`${seg}.getAttribute('aria-label')`)).toMatch(
    /^Question 1: needs your answer, blocking\. /,
  )
  expect(await page.evaluate<string>(`getComputedStyle(${seg}, '::before').height`)).toBe('22px')
  expect(await page.evaluate<string>(`document.querySelector('#qbar-tally').textContent`)).toBe(
    '0 of 4 answered · 1 blocking, 1 high priority open',
  )
  expect(
    await page.evaluate<string>(
      `(() => { const a = [...document.querySelectorAll('#nav .nav-item')].find((n) => n.textContent.includes('Risks')); return a.querySelector('.nav-q').getAttribute('aria-label'); })()`,
    ),
  ).toBe('2 unanswered questions, 1 blocking, 1 high priority')
  expect(
    await page.evaluate<string>(
      `document.querySelector('.q-link[data-nav-question="q-stop"] .q-pri').textContent`,
    ),
  ).toBe('Blocking')
  expect(errors).toEqual([])
  await page.close()
})

test('Finish review warns about an open blocking question and names it once', async () => {
  test.setTimeout(60_000)
  const { page, errors } = await open('warn')
  await openSheet(page)
  const warn = `document.querySelector('#finish-blocking')`
  expect(await page.evaluate<boolean>(`${warn}.hidden`)).toBe(false)
  expect(await page.evaluate<string>(`${warn}.textContent`)).toContain(
    '1 blocking question has no current answer',
  )
  expect(
    await page.evaluate<string[]>(
      `[...${warn}.querySelectorAll('[data-go-question]')].map((a) => a.dataset.goQuestion)`,
    ),
  ).toEqual(['q-stop'])
  // Listed in the warning, not again in the list of open questions under it.
  expect(
    await page.evaluate<number>(
      `document.querySelectorAll('#finish-open [data-go-question="q-stop"]').length`,
    ),
  ).toBe(0)
  // A warning, not a block: Request changes stays on.
  expect(await page.evaluate<boolean>(`document.querySelector('#finish-changes').disabled`)).toBe(
    false,
  )
  expect(errors).toEqual([])
  await page.close()
})

test("the warning's link closes the sheet and goes to the question", async () => {
  test.setTimeout(60_000)
  const { page } = await open('go')
  await openSheet(page)
  await page.click('#finish-blocking [data-go-question="q-stop"]')
  await page.waitForFunction(`document.querySelector('#finish-sheet').hidden`, undefined, WAIT)
  await page.waitForFunction(
    `document.querySelector('.qseg.current')?.dataset.navQuestion === 'q-stop'`,
    undefined,
    WAIT,
  )
  await page.close()
})

for (const [copy, stale] of [
  ['stale', true],
  ['asked', false],
] as const)
  test(`Finish review warns about a blocking question that is ${stale ? 'out of date' : 'asked back'}`, async () => {
    test.setTimeout(60_000)
    const { page, errors } = await open(copy)
    // The seeded answer took effect: the question shows as out of date or asked back, not open.
    expect(
      await page.evaluate<boolean>(
        `document.querySelector('.qseg[data-nav-question="q-stop"]').classList.contains('${stale ? 'out-of-date' : 'asked'}')`,
      ),
    ).toBe(true)
    await openSheet(page)
    const warn = `document.querySelector('#finish-blocking')`
    expect(await page.evaluate<boolean>(`${warn}.hidden`)).toBe(false)
    expect(
      await page.evaluate<string[]>(
        `[...${warn}.querySelectorAll('[data-go-question]')].map((a) => a.dataset.goQuestion)`,
      ),
    ).toEqual(['q-stop'])
    expect(await page.evaluate<boolean>(`${warn}.textContent.includes('out of date')`)).toBe(stale)
    expect(errors).toEqual([])
    await page.close()
  })

test('with the blocking question answered there is no warning', async () => {
  test.setTimeout(60_000)
  const { page, errors } = await open('answer')
  await answer(page, 'q-stop', 'Yes, on Sunday night.')
  await page.waitForFunction(
    `document.querySelector('#qbar-tally').textContent === '1 of 4 answered · 1 high priority open'`,
    undefined,
    WAIT,
  )
  await openSheet(page)
  expect(await page.evaluate<boolean>(`document.querySelector('#finish-blocking').hidden`)).toBe(
    true,
  )
  expect(errors).toEqual([])
  await page.close()
})

test('requesting changes with a blocking question open tells the agent which one', async () => {
  test.setTimeout(60_000)
  const { page } = await open('finish')
  await openSheet(page)
  await page.click('#finish-changes')
  const id = `${BLOCKING_DOC}-finish`
  const onDisk = (): Answers | undefined => {
    try {
      return JSON.parse(readFileSync(join(dir, `${id}.answers.json`), 'utf8')) as Answers
    } catch {
      return undefined
    }
  }
  await expect.poll(() => onDisk()?.verdict, WAIT).toBe('changes-requested')
  const verdict = sentItems(onDisk()!, allQuestions(blockingDoc), 1).find(
    (i) => i.kind === 'verdict',
  )
  expect(verdict?.blocking).toEqual(['q-stop'])
  expect(onDisk()?.blocking).toEqual(['q-stop'])
  // Change verdict takes the list back with the verdict.
  await pressIn(page, '#change-verdict')
  await expect.poll(() => onDisk()?.verdict, WAIT).toBe('reviewing')
  expect(onDisk()?.blocking).toBeUndefined()
  await page.close()
})

test('a verdict given with the blocking question answered stores no blocking list', async () => {
  test.setTimeout(60_000)
  const { page } = await open('done')
  await answer(page, 'q-stop', 'Yes, on Sunday night.')
  await page.waitForFunction(
    `document.querySelector('#qbar-tally').textContent === '1 of 4 answered · 1 high priority open'`,
    undefined,
    WAIT,
  )
  await openSheet(page)
  await page.click('#finish-changes')
  const file = join(dir, `${BLOCKING_DOC}-done.answers.json`)
  const onDisk = (): Answers | undefined => {
    try {
      return JSON.parse(readFileSync(file, 'utf8')) as Answers
    } catch {
      return undefined
    }
  }
  await expect.poll(() => onDisk()?.verdict, WAIT).toBe('changes-requested')
  expect(onDisk()?.blocking).toBeUndefined()
  await page.close()
})
