/**
 * Shots of the Seen mark on comment threads and of the page after the verdict, 1280 px, light and
 * dark. Runs only with PARLEY_SHOTS=<folder>; PARLEY_SHOTS_TAG names the shots (default `after`;
 * run it on the old code with `before`). It imports nothing the old code lacks.
 */
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'

import { chromium, test } from '@playwright/test'

import { startServer } from '../src/commands/serve.ts'
import type { ParleyDoc } from '../src/lib/compose.ts'
import { emptyAnswers } from '../src/lib/doc.ts'
import { cspSafe } from './csp-wait.ts'
import { pressIn } from './panes.ts'

interface Page {
  goto(url: string): Promise<unknown>
  setViewportSize(size: { width: number; height: number }): Promise<void>
  evaluate<T>(fn: string): Promise<T>
  click(selector: string): Promise<void>
  waitForFunction(fn: string, arg?: unknown, opts?: { timeout: number }): Promise<unknown>
  screenshot(opts: { path: string }): Promise<unknown>
  close(): Promise<void>
}

const SHOTS = process.env.PARLEY_SHOTS
const TAG = process.env.PARLEY_SHOTS_TAG ?? 'after'
const SENT = '2026-10-18T00:00:00.000Z'
const REPLIED = '2026-10-18T00:05:00.000Z'
const DOC: ParleyDoc = {
  id: 'ack',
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
    {
      type: 'question',
      id: 'asks',
      questions: [
        {
          id: 'store',
          kind: 'single',
          prompt: 'Where do answers live?',
          options: [
            { id: 'file', title: 'A file beside the document' },
            { id: 'db', title: 'A database' },
          ],
        },
      ],
    },
  ],
}
const ANSWERS = {
  ...emptyAnswers('ack'),
  comments: [
    {
      id: 'c1',
      node: 'intro',
      text: 'Is one file per document enough?',
      at: SENT,
      sent: SENT,
      replies: [
        { id: 'r1', from: 'agent', text: 'Yes. A document has one reviewer.', at: REPLIED },
      ],
    },
    { id: 'c2', node: 'intro', text: 'Naming note: use "answers".', at: SENT, sent: SENT },
  ],
}

test('seen mark shots', async () => {
  test.skip(!SHOTS)
  test.setTimeout(300_000)
  const browser = (await chromium.launch()) as unknown as {
    newPage(): Promise<Page>
    close(): Promise<void>
  }
  const base = mkdtempSync(join(tmpdir(), 'parley-ack-shots-'))
  const dir = join(base, 'docs')
  mkdirSync(dir)
  mkdirSync(SHOTS!, { recursive: true })
  writeFileSync(join(dir, 'ack.json'), JSON.stringify(DOC))
  const server = startServer({ dir, port: 0, root: base })
  const port = await server.ready
  const shot = (page: Page, name: string, theme: string) =>
    page.screenshot({ path: join(SHOTS!, `${name}--${theme}--${TAG}.png`) })

  for (const theme of ['light', 'dark']) {
    writeFileSync(join(dir, 'ack.answers.json'), JSON.stringify(ANSWERS))
    const page = cspSafe(await browser.newPage())
    await page.setViewportSize({ width: 1280, height: 760 })
    await page.goto(`http://127.0.0.1:${port}/d/ack`)
    await page.waitForFunction(`document.querySelector('#persist').textContent !== '…'`)
    await page.evaluate(`document.querySelector('[data-theme-choice="${theme}"]').click()`)
    await sleep(400)
    await shot(page, 'threads', theme)
    // Mark the agent's reply seen, if this build has the control.
    await page.evaluate(
      `(() => { const b = document.querySelector('[data-ack-comment="c1"]'); if (b) b.click(); })()`,
    )
    await sleep(400)
    await shot(page, 'threads-marked', theme)
    // The agent marks the second thread seen; the open page shows it.
    const file = join(dir, 'ack.answers.json')
    const disk = JSON.parse(readFileSync(file, 'utf8'))
    disk.comments[1].agentAck = new Date().toISOString()
    writeFileSync(file, JSON.stringify(disk))
    await sleep(3000)
    await shot(page, 'agent-seen', theme)
    await pressIn(page, '#finish')
    await page.click('#finish-changes')
    await sleep(400)
    // An edit after the verdict.
    await page.evaluate(`document.querySelector('input[value="db"]').click()`)
    await sleep(600)
    await shot(page, 'after-verdict', theme)
    await page.setViewportSize({ width: 400, height: 800 })
    await sleep(400)
    await shot(page, 'after-verdict-narrow', theme)
    await page.close()
  }
  await browser.close()
  await server.close()
  rmSync(base, { recursive: true, force: true })
})
