/**
 * Shots of a prose table and a rendered reply, light and dark. Runs only with
 * PARLEY_SHOTS=<folder>; PARLEY_SHOTS_TAG names the shots (default `after`; run it on the old
 * code with `before`).
 */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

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
const SENT = '2026-10-21T00:00:00.000Z'

const TABLE = `The two stores compared:

| Store | Reads | Cost |
| :--- | :---: | ---: |
| \`file\` | **fast** | free |
| [database](https://example.test/db) | medium | 12 per month |
| a \\| b | slow | n/a |`

const REPLY = `Two changes:

- the \`file\` store stays
- see [the notes](https://example.test/notes)

Use **one** call:

| Step | Owner |
| --- | --- |
| write | agent |`

test('prose markdown shots', async () => {
  test.skip(!SHOTS)
  test.setTimeout(120_000)
  const browser = (await chromium.launch()) as unknown as {
    newPage(): Promise<Page>
    close(): Promise<void>
  }
  const base = mkdtempSync(join(tmpdir(), 'parley-prose-shots-'))
  const dir = join(base, 'docs')
  mkdirSync(dir)
  mkdirSync(SHOTS!, { recursive: true })
  writeFileSync(
    join(dir, 'demo.json'),
    JSON.stringify({
      id: 'demo',
      title: 'Storage plan',
      created: '2026-10-21',
      blocks: [{ type: 'prose', id: 'intro', title: 'Stores', text: TABLE }],
    }),
  )
  writeFileSync(
    join(dir, 'demo.answers.json'),
    JSON.stringify({
      ...emptyAnswers('demo'),
      comments: [
        {
          id: 'c1',
          node: 'intro',
          text: 'Which is **cheaper**?',
          at: SENT,
          sent: SENT,
          replies: [{ id: 'm1', from: 'agent', text: REPLY, at: SENT }],
        },
      ],
    }),
  )
  const server = startServer({ dir, port: 0, root: base })
  const port = await server.ready
  for (const theme of ['light', 'dark']) {
    const page = cspSafe(await browser.newPage())
    await page.setViewportSize({ width: 1100, height: 900 })
    await page.goto(`http://127.0.0.1:${port}/d/demo`)
    await page.waitForFunction(`document.querySelector('#persist').textContent !== '…'`)
    await page.evaluate(`document.querySelector('[data-theme-choice="${theme}"]').click()`)
    await page.evaluate(`document.querySelector('.prose-block').click()`)
    await page.waitForFunction(`document.querySelectorAll('li.thread').length > 0`)
    await page.screenshot({ path: join(SHOTS!, `prose-markdown--${theme}--${TAG}.png`) })
    await page.close()
  }
  await browser.close()
  await server.close()
  rmSync(base, { recursive: true, force: true })
})
