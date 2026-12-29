/**
 * The line down the right edge under a finger, on a phone, with real touch events. A swipe on the
 * line scrolls the reading as a swipe anywhere else does; a drag from the span in view, or after a
 * hold, scrubs. The mouse's drag and the finger's tap are in `chrome.spec.ts`.
 */
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'

import { type Browser, type CDPSession, chromium, expect, type Page, test } from '@playwright/test'

import { renderDoc } from '../src/lib/compose.ts'
import { cspSafe } from './csp-wait.ts'

const WAIT = { timeout: 45_000 }
const FROM = 3000

let browser: Browser
let base: string
let file: string

test.beforeAll(async () => {
  browser = await chromium.launch()
  base = mkdtempSync(join(tmpdir(), 'parley-line-touch-'))
  file = join(base, 'long.html')
  // About a hundred blocks, with a question on every fifteenth, so the line has marks.
  const blocks = Array.from({ length: 100 }, (_, i) => ({
    id: `p${i}`,
    type: 'prose',
    text: `Part ${i}. ${'A few words to read, long enough to wrap on a phone. '.repeat(4)}`,
  }))
  const questions = Array.from({ length: 7 }, (_, i) => ({
    id: `q${i}`,
    kind: 'text',
    prompt: `About part ${i * 15}?`,
    about: `p${i * 15}`,
  }))
  writeFileSync(
    file,
    renderDoc({ id: 'long', title: 'Long', blocks, questions } as never, undefined, {
      static: true,
    }),
  )
})
test.afterAll(async () => {
  test.setTimeout(60_000)
  await browser?.close()
  rmSync(base, { recursive: true, force: true })
})

const open = async (): Promise<{ page: Page; cdp: CDPSession }> => {
  const context = await browser.newContext({
    viewport: { width: 390, height: 664 },
    hasTouch: true,
    isMobile: true,
  })
  const page = cspSafe(await context.newPage()) as Page
  await page.goto(`file://${file}`)
  await page.waitForFunction(`document.querySelector('#line .line-mark')`, undefined, WAIT)
  return { page, cdp: await context.newCDPSession(page) }
}
const top = (page: Page) => page.evaluate<number>(`document.querySelector('#left').scrollTop`)
/** Puts the reading at FROM and waits for the span in view to follow. */
const at = async (page: Page) => {
  await page.evaluate(`document.querySelector('#left').scrollTop = ${FROM}`)
  await sleep(200)
}
/** Waits until the reading stops: a flick glides on for a moment. */
const still = async (page: Page) => {
  for (let last = NaN; ; await sleep(250)) {
    const now = await top(page)
    if (now === last) return now
    last = now
  }
}
/** A finger down at (x, y), held for `hold` ms, then moved by dy in steps of 10 px, then up. */
const drag = async (cdp: CDPSession, x: number, y: number, dy: number, hold = 0) => {
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] })
  if (hold) await sleep(hold)
  const steps = Math.abs(dy) / 10
  for (let i = 1; i <= steps; i++) {
    await cdp.send('Input.dispatchTouchEvent', {
      type: 'touchMove',
      touchPoints: [{ x, y: y + (dy / steps) * i }],
    })
    await sleep(16)
  }
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
}
/** Where a scrub to the point y on the line puts the reading. */
const scrubbedTo = (page: Page, y: number) =>
  page.evaluate<number>(
    `(() => { const r = document.querySelector('#line').getBoundingClientRect(), left = document.querySelector('#left'); return Math.max(0, (${y} - r.top) / r.height * left.scrollHeight - left.clientHeight / 2) })()`,
  )
const view = (page: Page) =>
  page.evaluate<{ top: number; bottom: number }>(
    `(() => { const r = document.querySelector('.line-view').getBoundingClientRect(); return { top: r.top, bottom: r.bottom } })()`,
  )

test('a swipe on the line scrolls the reading as far as a swipe beside it', async () => {
  test.setTimeout(90_000)
  const { page, cdp } = await open()
  const line = (await page.locator('#line').boundingBox())!
  expect(line.x).toBeLessThanOrEqual(370)
  const moved: number[] = []
  for (const x of [200, 340, 382]) {
    await at(page)
    // Not on the span in view: that part scrubs.
    const v = await view(page)
    expect(v.bottom + 12 < 300 || v.top - 12 > 450).toBe(true)
    await drag(cdp, x, 450, -150)
    moved.push((await still(page)) - FROM)
  }
  // Each swipe goes 150 px and a little more as it glides; a scrub would go thousands.
  for (const d of moved) expect(d, `${moved}`).toBeGreaterThan(100)
  for (const d of moved) expect(d, `${moved}`).toBeLessThan(450)
  expect(Math.abs(moved[2]! - moved[0]!), `${moved}`).toBeLessThan(200)
  await page.context().close()
})

test('a finger held still on the line, then dragged, scrubs', async () => {
  test.setTimeout(90_000)
  const { page, cdp } = await open()
  await at(page)
  await drag(cdp, 382, 450, -150, 600)
  const want = await scrubbedTo(page, 300)
  expect(Math.abs((await still(page)) - want)).toBeLessThan(60)
  expect(await page.evaluate<boolean>(`document.body.classList.contains('right-open')`)).toBe(false)
  await page.context().close()
})

test('a drag from the span in view scrubs at once', async () => {
  test.setTimeout(90_000)
  const { page, cdp } = await open()
  await at(page)
  const v = await view(page)
  const y = (v.top + v.bottom) / 2
  await drag(cdp, 382, y, 150)
  const want = await scrubbedTo(page, y + 150)
  expect(Math.abs((await still(page)) - want)).toBeLessThan(60)
  await page.context().close()
})
