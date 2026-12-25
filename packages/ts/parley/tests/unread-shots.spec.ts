/**
 * Shots of agent replies the reviewer has not seen, at 400 and 1440 px, light and dark: the page as
 * it opens with two new replies, and after `u`. Runs only with PARLEY_SHOTS=<folder>;
 * PARLEY_SHOTS_TAG names the shots (default `after`; run it on the old code with `before`). It
 * imports nothing the old code lacks. The page runs without IntersectionObserver, so nothing turns
 * seen while it is shot.
 */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'

import { chromium, test } from '@playwright/test'

import { startServer } from '../src/commands/serve.ts'
import type { ParleyDoc } from '../src/lib/compose.ts'
import { emptyAnswers } from '../src/lib/doc.ts'
import { cspSafe } from './csp-wait.ts'

interface Page {
  goto(url: string): Promise<unknown>
  setViewportSize(size: { width: number; height: number }): Promise<void>
  addInitScript(script: string): Promise<void>
  evaluate<T>(fn: string): Promise<T>
  keyboard: { press(key: string): Promise<void> }
  waitForFunction(fn: string, arg?: unknown, opts?: { timeout: number }): Promise<unknown>
  screenshot(opts: { path: string }): Promise<unknown>
  close(): Promise<void>
}

const SHOTS = process.env.PARLEY_SHOTS
const TAG = process.env.PARLEY_SHOTS_TAG ?? 'after'
const SENT = '2026-10-18T00:00:00.000Z'
const REPLIED = '2026-10-18T00:05:00.000Z'
const DOC: ParleyDoc = {
  id: 'replies',
  title: 'Storage plan',
  created: '2026-10-18',
  summary: 'Where the answers live and how they reach the agent.',
  blocks: [
    {
      type: 'prose',
      id: 'intro',
      title: 'Overview',
      text: 'The server writes one answers file per document.',
    },
    { type: 'prose', id: 'tabs', title: 'Two tabs', text: 'Each tab merges its own edits.' },
    {
      type: 'question',
      id: 'asks',
      questions: [{ id: 'why', kind: 'text', prompt: 'Why one file per document?' }],
    },
  ],
}
const agent = (id: string, text: string) => ({ id, from: 'agent', text, at: REPLIED })
const ANSWERS = {
  ...emptyAnswers('replies'),
  comments: [
    {
      id: 'c1',
      node: 'intro',
      text: 'Is one file per document enough?',
      at: SENT,
      sent: SENT,
      replies: [agent('r1', 'Yes. A document has one reviewer at a time.')],
    },
  ],
  choices: {
    why: {
      selected: [],
      ask: 'What happens with two tabs open?',
      at: SENT,
      sent: SENT,
      replies: [agent('r2', 'Each save merges into what the server has.')],
    },
  },
}

test('new reply shots', async () => {
  test.skip(!SHOTS)
  test.setTimeout(300_000)
  const browser = (await chromium.launch()) as unknown as {
    newPage(): Promise<Page>
    close(): Promise<void>
  }
  const base = mkdtempSync(join(tmpdir(), 'parley-unread-shots-'))
  const dir = join(base, 'docs')
  mkdirSync(dir)
  mkdirSync(SHOTS!, { recursive: true })
  writeFileSync(join(dir, 'replies.json'), JSON.stringify(DOC))
  const server = startServer({ dir, port: 0, root: base })
  const port = await server.ready
  const shot = (page: Page, name: string, width: number, theme: string) =>
    page.screenshot({ path: join(SHOTS!, `${name}--${width}--${theme}--${TAG}.png`) })

  for (const width of [400, 1440])
    for (const theme of ['light', 'dark']) {
      writeFileSync(join(dir, 'replies.answers.json'), JSON.stringify(ANSWERS))
      const page = cspSafe(await browser.newPage())
      await page.setViewportSize({ width, height: 900 })
      await page.addInitScript('delete window.IntersectionObserver')
      await page.goto(`http://127.0.0.1:${port}/d/replies`)
      await page.waitForFunction(`document.querySelector('#persist').textContent !== '…'`)
      await page.evaluate(`document.querySelector('[data-theme-choice="${theme}"]').click()`)
      // Wide, the contents are open so their dots show.
      if (width > 1100)
        await page.evaluate(
          `document.body.classList.contains('nav-open') || document.querySelector('[data-toggle="nav"]').click()`,
        )
      await sleep(400)
      await shot(page, 'new-replies', width, theme)
      // u steps to the first new reply, then to the next; the old page does nothing.
      await page.keyboard.press('u')
      await page.keyboard.press('u')
      await sleep(600)
      await shot(page, 'after-u', width, theme)
      await page.close()
    }
  await browser.close()
  await server.close()
  rmSync(base, { recursive: true, force: true })
})
