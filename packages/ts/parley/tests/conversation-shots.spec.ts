/**
 * Shots of the Chat tab, the conversation about the whole document, at 1440 and 400 px,
 * light and dark, on the orders design review. Runs only with PARLEY_SHOTS=<folder>;
 * PARLEY_SHOTS_TAG names the shots (default `after`; `before` on the old code).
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
const SRC = join(import.meta.dirname, '..', 'examples', 'sql', 'orders-design-review.json')
const at = (m: number) => `2026-10-20T10:${String(m).padStart(2, '0')}:00.000Z`

test('whole document conversation shots', async () => {
  test.skip(!SHOTS)
  test.setTimeout(300_000)
  const browser = (await chromium.launch()) as unknown as {
    newPage(): Promise<Page>
    close(): Promise<void>
  }
  const base = mkdtempSync(join(tmpdir(), 'parley-conversation-shots-'))
  const dir = join(base, 'docs')
  mkdirSync(dir)
  mkdirSync(SHOTS!, { recursive: true })
  copyFileSync(SRC, join(dir, 'orders-design-review.json'))
  const doc = 'orders-design-review'
  writeFileSync(
    join(dir, `${doc}.answers.json`),
    JSON.stringify({
      ...emptyAnswers(doc),
      comments: [
        {
          id: 'c1',
          node: doc,
          text: 'Is the rollback plan tested anywhere?',
          at: at(0),
          sent: at(0),
          replies: [
            {
              id: 'm1',
              from: 'agent',
              text: 'Only by hand on staging. I can add a dry run to the plan.',
              at: at(2),
            },
            {
              id: 'm2',
              from: 'reviewer',
              text: 'Yes, add it. And say who signs off.',
              at: at(3),
              sent: at(3),
            },
            {
              id: 'm3',
              from: 'agent',
              text: 'Added a dry-run step and named the on-call lead as the sign-off.',
              at: at(5),
            },
          ],
        },
      ],
    }),
  )
  const server = startServer({ dir, port: 0, root: base })
  const port = await server.ready

  for (const width of [1440, 400])
    for (const theme of ['light', 'dark']) {
      const page = cspSafe(await browser.newPage())
      await page.setViewportSize({ width, height: 900 })
      await page.goto(`http://127.0.0.1:${port}/d/${doc}`)
      await page.waitForFunction(
        `document.querySelector('#persist').textContent !== '…'`,
        undefined,
        { timeout: 45_000 },
      )
      await page.evaluate(`document.documentElement.dataset.theme = ${JSON.stringify(theme)}`)
      await page.evaluate(`document.querySelector('#intro-close')?.click()`)
      if (width < 760)
        await page.evaluate(`document.querySelector('[data-view="threads"]').click()`)
      else if (!(await page.evaluate<boolean>(`document.body.classList.contains('right-open')`)))
        await page.evaluate(`document.querySelector('[data-toggle="right"]').click()`)
      await page.evaluate(`document.querySelector('#tab-doc').click()`)
      await sleep(400)
      await page.screenshot({
        path: join(SHOTS!, `whole-document--${width}--${theme}--${TAG}.png`),
      })
      await page.close()
    }
  await browser.close()
  await server.close()
  rmSync(base, { recursive: true, force: true })
})
