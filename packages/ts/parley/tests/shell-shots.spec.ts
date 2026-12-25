/**
 * Shots of the page shell at 1440 and 400 px, light and dark, on the orders design review with a
 * review in progress: first open, an item selected, commenting on it, the questions, and the
 * whole document. Runs only with PARLEY_SHOTS=<folder>; PARLEY_SHOTS_TAG names the shots (default
 * `after`; run it on the old code with `before`). Every step works on the old shell and the new.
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
const REPLIED = '2026-10-20T10:04:00.000Z'
const EXAMPLES = join(import.meta.dirname, '..', 'examples')
const agent = (id: string, text: string) => ({ id, from: 'agent', text, at: REPLIED })
const ANSWERS = {
  ...emptyAnswers('orders-design-review'),
  comments: [
    {
      id: 'c1',
      node: 'intro',
      text: 'Is 0.4% measured on production or on the replica?',
      at: SENT,
      sent: SENT,
      replies: [agent('r1', 'Production, from the nightly snapshot on 2026-10-18.')],
    },
    {
      id: 'c2',
      node: 'problem',
      text: 'Name the dashboard that hides shipped orders.',
      at: SENT,
      sent: SENT,
    },
    {
      id: 'c3',
      node: 'op-backfill',
      text: 'Can the sleep follow replica lag instead of a fixed 100 ms?',
      at: SENT,
    },
  ],
  choices: {
    'q-enum-vs-table': { selected: ['table'], at: SENT },
    'q-batch': {
      selected: [],
      ask: 'What is the write load on orders at peak?',
      at: SENT,
      sent: SENT,
      replies: [agent('r2', 'About 400 writes/s at 18:00 UTC.')],
    },
  },
}

test('shell shots', async () => {
  test.skip(!SHOTS)
  test.setTimeout(300_000)
  const browser = (await chromium.launch()) as unknown as {
    newPage(): Promise<Page>
    close(): Promise<void>
  }
  const base = mkdtempSync(join(tmpdir(), 'parley-shell-shots-'))
  const dir = join(base, 'docs')
  mkdirSync(dir)
  mkdirSync(SHOTS!, { recursive: true })
  copyFileSync(
    join(EXAMPLES, 'sql', 'orders-design-review.json'),
    join(dir, 'orders-design-review.json'),
  )
  const server = startServer({ dir, port: 0, root: base })
  const port = await server.ready
  async function open(width: number, theme: string) {
    writeFileSync(join(dir, 'orders-design-review.answers.json'), JSON.stringify(ANSWERS))
    const page = cspSafe(await browser.newPage())
    await page.setViewportSize({ width, height: 900 })
    await page.goto(`http://127.0.0.1:${port}/d/orders-design-review`)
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
  const shot = (page: Page, name: string, width: number, theme: string) =>
    page.screenshot({ path: join(SHOTS!, `${name}--${width}--${theme}--${TAG}.png`) })

  for (const width of [1440, 400])
    for (const theme of ['light', 'dark']) {
      const page = await open(width, theme)
      await shot(page, 'first-open', width, theme)
      await page.evaluate(
        `document.querySelector('#left [data-node="op-backfill"] .node-btn, #left [data-node="op-backfill"]').click()`,
      )
      await sleep(500)
      await shot(page, 'selected', width, theme)
      // Commenting on the selected item: the old shell has a Comment button per section, the new one button.
      await page.evaluate(`(() => {
        const b = document.querySelector('#comment-here') || document.querySelector('#node-op-backfill [data-comment-on]');
        b.click();
        const ta = document.querySelector('.comment-form:not([hidden]) textarea');
        ta.value = 'Does the backfill pause while a deploy runs?';
      })()`)
      await sleep(300)
      await shot(page, 'commenting', width, theme)
      await page.evaluate(`document.querySelector('[data-nav-question="q-batch"]').click()`)
      await sleep(500)
      await shot(page, 'questions', width, theme)
      await page.close()
    }
  await browser.close()
  await server.close()
  rmSync(base, { recursive: true, force: true })
})
