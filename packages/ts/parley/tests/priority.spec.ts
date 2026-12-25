/**
 * Question priority in a real browser: a high question is listed first and marked in the Questions
 * tab, the meter and the contents tree, with words as well as colour; a low one is marked quietly;
 * answering a high question lowers the count of open high-priority questions.
 */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { chromium, expect, test } from '@playwright/test'

import { startServer, type Server } from '../src/commands/serve.ts'
import { cspSafe } from './csp-wait.ts'
import { PRIORITY_DOC, priorityDoc } from './priority-fixture.ts'

interface Page {
  goto(url: string): Promise<unknown>
  setViewportSize(size: { width: number; height: number }): Promise<void>
  waitForFunction(fn: string, arg?: unknown, opts?: { timeout: number }): Promise<unknown>
  evaluate<T>(fn: string): Promise<T>
  keyboard: { press(key: string): Promise<void> }
  on(event: 'pageerror', fn: (e: Error) => void): void
  close(): Promise<void>
}
interface Browser {
  newPage(): Promise<Page>
  close(): Promise<void>
}

const ANSWERING = `${PRIORITY_DOC}-answering`
const WAIT = { timeout: 45_000 }
const READY = `document.querySelector('#persist').textContent !== '…'`

let browser: Browser | undefined
let base: string
let server: Server
let port = 0

test.beforeAll(async () => {
  browser = (await chromium.launch()) as unknown as Browser
  base = mkdtempSync(join(tmpdir(), 'parley-priority-'))
  const dir = join(base, 'docs')
  mkdirSync(dir)
  writeFileSync(join(dir, `${PRIORITY_DOC}.json`), JSON.stringify(priorityDoc))
  // A copy the answering test writes to, so the others keep reading an unanswered document.
  writeFileSync(join(dir, `${ANSWERING}.json`), JSON.stringify({ ...priorityDoc, id: ANSWERING }))
  server = startServer({ dir, port: 0, root: base })
  port = await server.ready
})
test.afterAll(async () => {
  await server?.close()
  await browser?.close()
  rmSync(base, { recursive: true, force: true })
})

const open = async (width: number, id = PRIORITY_DOC) => {
  const page = cspSafe(await browser!.newPage())
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.setViewportSize({ width, height: 800 })
  await page.goto(`http://127.0.0.1:${port}/d/${id}`)
  await page.waitForFunction(READY, undefined, WAIT)
  await page.evaluate(`document.querySelector('#intro-close')?.click()`)
  return { page, errors }
}

test('the Questions tab and the meter list high first and mark priority in words', async () => {
  test.setTimeout(60_000)
  const { page, errors } = await open(1440)
  expect(
    await page.evaluate<string[]>(
      `[...document.querySelectorAll('#qpane .question')].map((q) => q.dataset.question)`,
    ),
  ).toEqual(['q-data', 'q-date', 'q-name', 'q-owner', 'q-colour'])
  expect(
    await page.evaluate<string[]>(
      `[...document.querySelectorAll('.qseg')].map((s) => s.dataset.navQuestion)`,
    ),
  ).toEqual(['q-data', 'q-date', 'q-name', 'q-owner', 'q-colour'])
  // A word on the card, not colour alone.
  const mark = (id: string) =>
    page.evaluate<string>(`(document.querySelector('#q-${id} .q-pri') || {}).textContent || ''`)
  expect(await mark('q-data')).toBe('High priority')
  expect(await mark('q-colour')).toBe('Low priority')
  expect(await mark('q-name')).toBe('')
  // The meter segment's name says it, and the tally counts the open high ones.
  expect(
    await page.evaluate<string>(
      `document.querySelector('.qseg[data-nav-question="q-data"]').getAttribute('aria-label')`,
    ),
  ).toMatch(/^Question 1: needs your answer, high priority\. /)
  expect(await page.evaluate<string>(`document.querySelector('#qbar-tally').textContent`)).toBe(
    '0 of 5 answered · 2 high priority open',
  )
  // The contents row of "Risks" has one open question, and it is high.
  expect(
    await page.evaluate<string>(
      `(() => { const a = [...document.querySelectorAll('#nav .nav-item')].find((n) => n.textContent.includes('Risks')); return a.querySelector('.nav-q').getAttribute('aria-label'); })()`,
    ),
  ).toBe('2 unanswered questions, 1 high priority')
  expect(errors).toEqual([])
  await page.close()
})

test('a high question has a taller meter bar than a normal one', async () => {
  test.setTimeout(60_000)
  const { page } = await open(1440)
  const h = (id: string) =>
    page.evaluate<string>(
      `getComputedStyle(document.querySelector('.qseg[data-nav-question="${id}"]'), '::before').height`,
    )
  expect(await h('q-data')).toBe('16px')
  expect(await h('q-name')).toBe('10px')
  await page.close()
})

test('answering a high question lowers the high count in the tally and the contents', async () => {
  test.setTimeout(60_000)
  const { page, errors } = await open(1440, ANSWERING)
  const tally = `document.querySelector('#qbar-tally').textContent`
  const risks = `(() => { const a = [...document.querySelectorAll('#nav .nav-item')].find((n) => n.textContent.includes('Risks')); return a.querySelector('.nav-q'); })()`
  expect(await page.evaluate<string>(tally)).toBe('0 of 5 answered · 2 high priority open')
  await page.evaluate(
    `(() => { const t = document.querySelector('[data-question-note="q-data"]'); t.value = 'Yes, after a backup.'; t.dispatchEvent(new Event('input', { bubbles: true })); })()`,
  )
  await page.waitForFunction(
    `${tally} === '1 of 5 answered · 1 high priority open'`,
    undefined,
    WAIT,
  )
  // Risks held q-data (high) and q-owner: one question is left and none of them is high.
  await page.waitForFunction(
    `${risks}.getAttribute('aria-label') === '1 unanswered question'`,
    undefined,
    WAIT,
  )
  expect(await page.evaluate<boolean>(`${risks}.classList.contains('pri-high')`)).toBe(false)
  expect(errors).toEqual([])
  await page.close()
})

test('n and p step through the questions in the listed order, high first', async () => {
  test.setTimeout(60_000)
  const { page, errors } = await open(1440)
  const current = () =>
    page.evaluate<string>(
      `(document.querySelector('.qseg.current') || {}).dataset?.navQuestion || ''`,
    )
  await page.evaluate(`document.activeElement?.blur()`)
  await page.evaluate(`document.activeElement?.blur()`)
  await page.keyboard.press('n')
  expect(await current()).toBe('q-data')
  await page.evaluate(`document.activeElement?.blur()`)
  await page.keyboard.press('n')
  expect(await current()).toBe('q-date')
  await page.evaluate(`document.activeElement?.blur()`)
  await page.keyboard.press('n')
  expect(await current()).toBe('q-name')
  await page.evaluate(`document.activeElement?.blur()`)
  await page.keyboard.press('p')
  expect(await current()).toBe('q-date')
  expect(errors).toEqual([])
  await page.close()
})

test("the reading's question link carries the high-priority label, and a normal one has none", async () => {
  test.setTimeout(60_000)
  const { page } = await open(1440)
  const label = (id: string) =>
    page.evaluate<string>(
      `(document.querySelector('.q-link[data-nav-question="${id}"] .q-pri') || {}).textContent || ''`,
    )
  expect(await label('q-data')).toBe('High priority')
  expect(await label('q-owner')).toBe('')
  expect(await label('q-colour')).toBe('')
  await page.close()
})
