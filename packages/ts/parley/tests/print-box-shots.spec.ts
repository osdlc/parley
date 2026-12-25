/**
 * Shots of the comment box on selected words at 1440 and 400 px, light and dark, and of
 * the page in print media with the dark theme picked. After only: the box moved by its
 * handle.
 * Runs only with PARLEY_SHOTS=<folder>; PARLEY_SHOTS_TAG names the shots (default `after`; run it
 * on the old code with `before`).
 */
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'

import { chromium, test } from '@playwright/test'

import { startServer } from '../src/commands/serve.ts'
import { emptyAnswers } from '../src/lib/doc.ts'
import { cspSafe } from './csp-wait.ts'
import { selectWords } from './select-words.ts'

interface Page {
  goto(url: string): Promise<unknown>
  setViewportSize(size: { width: number; height: number }): Promise<void>
  emulateMedia(opts: { media: 'print' | 'screen' }): Promise<void>
  evaluate<T>(fn: string): Promise<T>
  waitForFunction(fn: string, arg?: unknown, opts?: { timeout: number }): Promise<unknown>
  screenshot(opts: { path: string; fullPage?: boolean }): Promise<unknown>
  keyboard: { press(key: string): Promise<void> }
  close(): Promise<void>
}

const SHOTS = process.env.PARLEY_SHOTS
const TAG = process.env.PARLEY_SHOTS_TAG ?? 'after'
const SENT = '2026-10-20T10:00:00.000Z'
const DOC = 'orders-design-review'
const ANSWERS = {
  ...emptyAnswers(DOC),
  comments: [
    { id: 'c1', node: 'intro', text: 'Measured on production?', at: SENT, sent: SENT },
    {
      id: 'c2',
      node: 'op-backfill',
      text: 'Can the sleep follow replica lag?',
      at: SENT,
      sent: SENT,
      replies: [
        {
          id: 'm1',
          from: 'agent',
          text: 'Yes: the batch waits while lag is over two seconds.',
          at: SENT,
          action: 'answered',
        },
      ],
    },
  ],
  choices: { 'q-batch': { selected: ['10k'], at: SENT, note: 'Start small.', sent: SENT } },
}

test('comment box and print shots', async () => {
  test.skip(!SHOTS)
  test.setTimeout(300_000)
  const browser = (await chromium.launch()) as unknown as {
    newPage(): Promise<Page>
    close(): Promise<void>
  }
  const base = mkdtempSync(join(tmpdir(), 'parley-print-box-shots-'))
  const dir = join(base, 'docs')
  mkdirSync(dir)
  mkdirSync(SHOTS!, { recursive: true })
  copyFileSync(
    join(import.meta.dirname, '..', 'examples', 'sql', `${DOC}.json`),
    join(dir, `${DOC}.json`),
  )
  const server = startServer({ dir, port: 0, root: base })
  const port = await server.ready
  async function open(width: number, theme: string) {
    writeFileSync(join(dir, `${DOC}.answers.json`), JSON.stringify(ANSWERS))
    const page = cspSafe(await browser.newPage())
    await page.setViewportSize({ width, height: 900 })
    await page.goto(`http://127.0.0.1:${port}/d/${DOC}`)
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
  const shot = (page: Page, name: string, width: number, theme: string, fullPage = false) =>
    page.screenshot({ path: join(SHOTS!, `${name}--${width}--${theme}--${TAG}.png`), fullPage })

  for (const width of [1440, 400])
    for (const theme of ['light', 'dark']) {
      const page = await open(width, theme)
      if (width === 400) await page.evaluate(`document.querySelector('[data-view="read"]').click()`)
      await selectWords(page, '#left .seg[data-steps="w-cancel"]')
      await page.waitForFunction(`!document.querySelector('#anno').hidden`)
      await page.keyboard.press('c')
      await sleep(300)
      await shot(page, 'box', width, theme)
      if (TAG === 'after') {
        await page.evaluate(`(() => {
          const g = document.querySelector('#anno-move'); g.focus();
        })()`)
        for (let i = 0; i < 6; i++) await page.keyboard.press('Shift+ArrowRight')
        await sleep(200)
        await shot(page, 'moved', width, theme)
      }
      await page.close()
    }

  // Print: the dark theme is picked, so the shot shows print forcing light tokens.
  const page = await open(1000, 'dark')
  await page.emulateMedia({ media: 'print' })
  await page.evaluate(`window.dispatchEvent(new Event('beforeprint'))`)
  await sleep(300)
  await shot(page, 'print', 1000, 'dark', true)
  await page.close()

  await server.close()
  await browser.close()
  rmSync(base, { recursive: true, force: true })
})
