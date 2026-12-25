/**
 * Shots of the command palette, Settings and About at 1440 and 400 px, light and dark, on the
 * orders design review. Runs only with PARLEY_SHOTS=<folder>; PARLEY_SHOTS_TAG names the shots
 * (default `after`; run it on the old code with `before`, where the palette and About do not exist
 * and only the page and Settings are taken).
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
  keyboard: { type(text: string): Promise<void>; press(key: string): Promise<void> }
  close(): Promise<void>
}

const SHOTS = process.env.PARLEY_SHOTS
const TAG = process.env.PARLEY_SHOTS_TAG ?? 'after'
const SENT = '2026-10-20T10:00:00.000Z'
const SRC = join(import.meta.dirname, '..', 'examples', 'sql', 'orders-design-review.json')

test('palette, settings and about shots', async () => {
  test.skip(!SHOTS)
  test.setTimeout(300_000)
  const browser = (await chromium.launch()) as unknown as {
    newPage(): Promise<Page>
    close(): Promise<void>
  }
  const base = mkdtempSync(join(tmpdir(), 'parley-palette-shots-'))
  const dir = join(base, 'docs')
  mkdirSync(dir)
  mkdirSync(SHOTS!, { recursive: true })
  copyFileSync(SRC, join(dir, 'orders-design-review.json'))
  writeFileSync(
    join(dir, 'orders-design-review.answers.json'),
    JSON.stringify({
      ...emptyAnswers('orders-design-review'),
      comments: [
        { id: 'c1', node: 'intro', text: 'Measured on production?', at: SENT, sent: SENT },
      ],
    }),
  )
  const server = startServer({ dir, port: 0, root: base })
  const port = await server.ready
  async function open(width: number, theme: string) {
    const page = cspSafe(await browser.newPage())
    await page.setViewportSize({ width, height: 900 })
    await page.goto(`http://127.0.0.1:${port}/d/orders-design-review`)
    await page.waitForFunction(
      `document.querySelector('#persist').textContent !== '…'`,
      undefined,
      { timeout: 45_000 },
    )
    await page.evaluate(`document.querySelector('[data-theme-choice="${theme}"]')?.click()`)
    await page.evaluate(`document.documentElement.dataset.theme = ${JSON.stringify(theme)}`)
    await page.evaluate(`document.querySelector('#intro-close')?.click()`)
    await sleep(300)
    return page
  }
  const shot = (page: Page, name: string, width: number, theme: string) =>
    page.screenshot({ path: join(SHOTS!, `${name}--${width}--${theme}--${TAG}.png`) })

  for (const width of [1440, 400])
    for (const theme of ['light', 'dark']) {
      let page = await open(width, theme)
      await shot(page, 'page', width, theme)
      await page.evaluate(`document.querySelector('#settings-btn').click()`)
      await sleep(300)
      await shot(page, 'settings', width, theme)
      await page.close()
      if (TAG === 'before') continue

      page = await open(width, theme)
      await page.keyboard.press('ControlOrMeta+k')
      await sleep(300)
      await shot(page, 'palette', width, theme)
      await page.keyboard.type('threads')
      await sleep(300)
      await shot(page, 'palette-filtered', width, theme)
      await page.keyboard.press('Escape')
      await page.keyboard.press('ControlOrMeta+k')
      await page.keyboard.type('bkfl')
      await sleep(300)
      await shot(page, 'palette-items', width, theme)
      await page.close()

      page = await open(width, theme)
      await page.evaluate(`document.querySelector('#settings-btn').click()`)
      await page.evaluate(`document.querySelector('#about').scrollIntoView()`)
      await sleep(300)
      await shot(page, 'about', width, theme)
      await page.close()
    }
  await browser.close()
  await server.close()
  rmSync(base, { recursive: true, force: true })
})
