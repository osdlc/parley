/**
 * Shots of the header, progress and conversation pane, at 400 and 1440 px, light
 * and dark: the diff example on a first visit and with a finding selected, a page with questions and one answered, and the
 * Settings open, and the questions page with the whole status row showing. Runs only with PARLEY_SHOTS=<folder>; PARLEY_SHOTS_TAG
 * names the shots (default `after`; run it on the old code with `before`). It imports nothing the
 * old code lacks. Each shot logs the header's height.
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
const AT = '2026-10-16T00:00:00.000Z'
const EXAMPLES = join(import.meta.dirname, '..', 'examples')

test('orientation shots', async () => {
  test.skip(!SHOTS)
  test.setTimeout(300_000)
  const browser = (await chromium.launch()) as unknown as {
    newPage(): Promise<Page>
    close(): Promise<void>
  }
  const base = mkdtempSync(join(tmpdir(), 'parley-orientation-shots-'))
  const dir = join(base, 'docs')
  mkdirSync(dir)
  mkdirSync(SHOTS!, { recursive: true })
  copyFileSync(join(EXAMPLES, 'code', 'review-diff.json'), join(dir, 'review-diff.json'))
  copyFileSync(
    join(EXAMPLES, 'sql', 'orders-design-review.json'),
    join(dir, 'orders-design-review.json'),
  )
  const server = startServer({ dir, port: 0, root: base })
  const port = await server.ready
  async function open(id: string, width: number, theme: string) {
    // A new page is a new browser context: nothing stored, so this is a first visit.
    const page = cspSafe(await browser.newPage())
    await page.setViewportSize({ width, height: 800 })
    await page.goto(`http://127.0.0.1:${port}/d/${id}`)
    await page.waitForFunction(
      `document.querySelector('#persist').textContent !== '…'`,
      undefined,
      {
        timeout: 45_000,
      },
    )
    await page.evaluate(`document.querySelector('[data-theme-choice="${theme}"]').click()`)
    await sleep(300)
    return page
  }
  async function shot(page: Page, name: string, width: number, theme: string) {
    const h = await page.evaluate<number>(`document.querySelector('.top').offsetHeight`)
    process.stdout.write(`${name} ${width} ${theme} ${TAG}: header ${h}px\n`)
    await page.screenshot({ path: join(SHOTS!, `${name}--${width}--${theme}--${TAG}.png`) })
  }

  for (const width of [400, 1440])
    for (const theme of ['light', 'dark']) {
      let page = await open('review-diff', width, theme)
      await shot(page, 'diff-example', width, theme)
      // The first finding, selected: its details open beside the diff (over it when narrow).
      await page.evaluate(`document.querySelector('#left [data-select]').click()`)
      await sleep(400)
      await shot(page, 'diff-finding', width, theme)
      await page.close()

      writeFileSync(
        join(dir, 'orders-design-review.answers.json'),
        JSON.stringify({
          ...emptyAnswers('orders-design-review'),
          choices: { 'q-enum-vs-table': { selected: ['table'], at: AT } },
        }),
      )
      page = await open('orders-design-review', width, theme)
      await shot(page, 'questions', width, theme)
      // The whole status row at once: threads waiting, the listener, the save pill and Send all.
      await page.evaluate(`(() => {
          const p = document.querySelector('#review-progress'); p.textContent = '2 waiting for a reply'; p.dataset.short = '2 waiting'; p.hidden = false;
          const l = document.querySelector('#listener'); l.textContent = 'No agent listening'; l.dataset.short = 'Not listening'; l.hidden = false;
          const s = document.querySelector('#send-all'); s.textContent = 'Send 3 to agent'; s.dataset.short = 'Send 3'; s.hidden = false;
        })()`)
      await shot(page, 'questions-full', width, theme)
      await page.evaluate(`document.querySelector('#settings-btn').click()`)
      await sleep(200)
      await shot(page, 'settings', width, theme)
      await page.close()
    }
  await browser.close()
  await server.close()
  rmSync(base, { recursive: true, force: true })
})
