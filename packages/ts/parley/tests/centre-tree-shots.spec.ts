/**
 * Shots of an item's detail and the contents tree at 1440 and 400 px, light and dark: the orders
 * design review with an operation selected and the contents open, the review diff on first open
 * and with a finding selected, and the nested sections example (after only: the old page has no
 * heading block).
 * Runs only with PARLEY_SHOTS=<folder>; PARLEY_SHOTS_TAG names the shots (default `after`; run it
 * on the old code with `before`). Every step works on the old page and the new.
 */
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'

import { chromium, test } from '@playwright/test'

import { startServer } from '../src/commands/serve.ts'
import { emptyAnswers } from '../src/lib/doc.ts'
import { cspSafe } from './csp-wait.ts'

interface Page {
  goto(url: string): Promise<unknown>
  setViewportSize(size: { width: number; height: number }): Promise<void>
  evaluate<T>(fn: string): Promise<T>
  waitForFunction(fn: string, arg?: unknown, opts?: { timeout: number }): Promise<unknown>
  screenshot(opts: { path: string }): Promise<unknown>
  close(): Promise<void>
}

const SHOTS = process.env.PARLEY_SHOTS
const TAG = process.env.PARLEY_SHOTS_TAG ?? 'after'
const SENT = '2026-10-20T10:00:00.000Z'
const EXAMPLES = join(import.meta.dirname, '..', 'examples')
const DOCS = {
  'orders-design-review': join(EXAMPLES, 'sql', 'orders-design-review.json'),
  'review-diff': join(EXAMPLES, 'code', 'review-diff.json'),
  'release-plan': join(EXAMPLES, 'process', 'release-plan.json'),
}
const ANSWERS: Record<string, unknown> = {
  'orders-design-review': {
    ...emptyAnswers('orders-design-review'),
    comments: [
      { id: 'c1', node: 'intro', text: 'Measured on production?', at: SENT, sent: SENT },
      { id: 'c2', node: 'op-backfill', text: 'Can the sleep follow replica lag?', at: SENT },
      { id: 'c3', node: 'w-load', text: 'What if the row is locked?', at: SENT, sent: SENT },
    ],
  },
  'review-diff': {
    ...emptyAnswers('review-diff'),
    comments: [{ id: 'c1', node: 'd-swallow', text: 'Agreed, log it too.', at: SENT, sent: SENT }],
  },
  'release-plan': emptyAnswers('release-plan'),
}

test('centre detail and contents tree shots', async () => {
  test.skip(!SHOTS)
  test.setTimeout(400_000)
  const browser = (await chromium.launch()) as unknown as {
    newPage(): Promise<Page>
    close(): Promise<void>
  }
  const base = mkdtempSync(join(tmpdir(), 'parley-centre-shots-'))
  const dir = join(base, 'docs')
  mkdirSync(dir)
  mkdirSync(SHOTS!, { recursive: true })
  for (const [id, path] of Object.entries(DOCS))
    if (TAG !== 'before' || id !== 'release-plan') copyFileSync(path, join(dir, `${id}.json`))
  const server = startServer({ dir, port: 0, root: base })
  const port = await server.ready
  async function open(doc: string, width: number, theme: string) {
    writeFileSync(join(dir, `${doc}.answers.json`), JSON.stringify(ANSWERS[doc]))
    const page = cspSafe(await browser.newPage())
    await page.setViewportSize({ width, height: 900 })
    await page.goto(`http://127.0.0.1:${port}/d/${doc}`)
    await page.waitForFunction(
      `document.querySelector('#persist').textContent !== '…'`,
      undefined,
      {
        timeout: 45_000,
      },
    )
    await page.evaluate(`document.querySelector('[data-theme-choice="${theme}"]').click()`)
    await page.evaluate(`document.querySelector('#intro-close')?.click()`)
    await sleep(300)
    return page
  }
  const shot = (page: Page, name: string, width: number, theme: string) =>
    page.screenshot({ path: join(SHOTS!, `${name}--${width}--${theme}--${TAG}.png`) })
  const click = (page: Page, sel: string) =>
    page.evaluate(`document.querySelector(${JSON.stringify(sel)}).click()`)
  /** Closes whichever pane lies over the reading. */
  const closePanes = (page: Page) =>
    page.evaluate(
      `document.querySelectorAll('[data-toggle][aria-expanded="true"]').forEach((b) => b.click())`,
    )
  // Scroll the reading so the first match of `sel` is near its top, leaving the window as it is.
  const reach = (page: Page, sel: string) =>
    page.evaluate(`(() => {
      const el = document.querySelector(${JSON.stringify(sel)});
      const l = document.querySelector('#left');
      l.scrollTop += el.getBoundingClientRect().top - l.getBoundingClientRect().top - 24;
    })()`)

  for (const width of [1440, 400])
    for (const theme of ['light', 'dark']) {
      let page = await open('orders-design-review', width, theme)
      await click(page, '#left [data-node="op-backfill"]')
      await sleep(500)
      // On a phone the detail shows in the reading, behind the conversation the click opened.
      if (width === 400) await closePanes(page)
      await reach(page, '#left [data-node="op-backfill"]')
      await sleep(300)
      await shot(page, 'selected', width, theme)
      if (width === 400) {
        await click(page, '#talk')
        await sleep(300)
        await shot(page, 'threads', width, theme)
        await click(page, '#thumb')
        await sleep(300)
        // At 1440 the contents are in the selected shot.
        await shot(page, 'contents', width, theme)
      }
      await page.close()

      page = await open('review-diff', width, theme)
      await reach(page, '#left .udiff')
      await sleep(300)
      await shot(page, 'diff', width, theme)
      // A finding's badge selects it; the new page opens its fold under its lines.
      await click(page, '#left .badge[data-select="d-idempotent"]')
      await sleep(500)
      if (width === 400) await closePanes(page)
      await reach(page, '#left .badge[data-select="d-idempotent"]')
      await sleep(300)
      await shot(page, 'finding', width, theme)
      await page.close()

      // The old page has no heading block, so the nested example has no before shot.
      if (TAG === 'before') continue
      page = await open('release-plan', width, theme)
      if (width === 400) await click(page, '#thumb')
      await sleep(300)
      await shot(page, 'nested', width, theme)
      await page.close()
    }
  await browser.close()
  await server.close()
  rmSync(base, { recursive: true, force: true })
})
