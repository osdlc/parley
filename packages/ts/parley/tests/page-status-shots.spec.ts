/**
 * Shots of the page states, at 375 and 1400 px, light and dark: no listener, the
 * server stopped, a static page, a document left half written, the change line after an update,
 * and a broken answers file. Runs only with PARLEY_SHOTS=<folder>; PARLEY_SHOTS_TAG names the
 * shots (default `after`; run it on the old code with `before`). It imports nothing the old code
 * lacks, and where the old page shows nothing to wait on it waits a fixed time.
 */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { setTimeout as sleep } from 'node:timers/promises'

import { chromium, test } from '@playwright/test'

import { startServer, type Server } from '../src/commands/serve.ts'
import type { ParleyDoc } from '../src/lib/compose.ts'
import { renderDoc } from '../src/lib/compose.ts'
import { emptyAnswers } from '../src/lib/doc.ts'
import { cspSafe } from './csp-wait.ts'
import { showQuestions } from './panes.ts'

interface Page {
  goto(url: string): Promise<unknown>
  setViewportSize(size: { width: number; height: number }): Promise<void>
  fill(selector: string, text: string): Promise<void>
  check(selector: string): Promise<void>
  evaluate<T>(fn: string): Promise<T>
  waitForFunction(fn: string, arg?: unknown, opts?: { timeout: number }): Promise<unknown>
  screenshot(opts: { path: string }): Promise<unknown>
  close(): Promise<void>
}

const SHOTS = process.env.PARLEY_SHOTS
const TAG = process.env.PARLEY_SHOTS_TAG ?? 'after'
const SENT = '2026-10-16T00:00:00.000Z'
const doc = (id: string, why = 'Why this way?', more = false): ParleyDoc => ({
  id,
  title: 'Storage plan',
  created: '2026-10-16',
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
        { id: 'why', kind: 'text', prompt: why },
        {
          id: 'how',
          kind: 'single',
          prompt: 'Which store?',
          options: [
            { id: 'a', title: 'A file' },
            { id: 'b', title: 'A database' },
          ],
        },
        ...(more ? [{ id: 'when', kind: 'text' as const, prompt: 'When does it ship?' }] : []),
      ],
    },
  ],
})
const answers = (id: string, over: object = {}) =>
  JSON.stringify({
    ...emptyAnswers(id),
    comments: [
      { id: 'c1', node: 'intro', text: 'Is one file per document enough?', at: SENT, sent: SENT },
    ],
    ...over,
  })

test('page status shots', async () => {
  test.skip(!SHOTS)
  test.setTimeout(300_000)
  const browser = (await chromium.launch()) as unknown as {
    newPage(): Promise<Page>
    close(): Promise<void>
  }
  const base = mkdtempSync(join(tmpdir(), 'parley-status-shots-'))
  const dir = join(base, 'docs')
  mkdirSync(dir)
  mkdirSync(SHOTS!, { recursive: true })
  let server: Server = startServer({ dir, port: 0, root: base })
  const port = await server.ready
  const settle = (page: Page, after: string, ms: number) =>
    page
      .evaluate<boolean>(`!!document.querySelector('#listener')`)
      .then((isNew) =>
        isNew ? page.waitForFunction(after, undefined, { timeout: 15000 }) : sleep(ms),
      )
  async function open(
    id: string,
    width: number,
    theme: string,
    url = `http://127.0.0.1:${port}/d/${id}`,
  ) {
    const page = cspSafe(await browser.newPage())
    await page.setViewportSize({ width, height: 800 })
    await page.goto(url)
    await page.waitForFunction(`document.querySelector('#persist').textContent !== '…'`)
    await page.evaluate(`document.querySelector('[data-theme-choice="${theme}"]').click()`)
    return page
  }
  const openRight = (page: Page) =>
    page.evaluate(
      `document.body.classList.contains('right-open') || document.querySelector('#talk').click()`,
    )
  const shot = (page: Page, name: string, width: number, theme: string) =>
    page.screenshot({ path: join(SHOTS!, `${name}--${width}--${theme}--${TAG}.png`) })

  for (const width of [375, 1400])
    for (const theme of ['light', 'dark']) {
      const key = `${width}-${theme}`
      const put = (id: string, a?: string) => {
        writeFileSync(join(dir, `${id}.json`), JSON.stringify(doc(id)))
        if (a) writeFileSync(join(dir, `${id}.answers.json`), a)
      }

      // No listener: a sent comment waits for a reply.
      put(`idle-${key}`, answers(`idle-${key}`))
      let page = await open(`idle-${key}`, width, theme)
      await openRight(page)
      await settle(
        page,
        `document.querySelector('#listener').textContent === 'No agent listening'`,
        500,
      )
      await shot(page, 'no-listener', width, theme)
      await page.close()

      // The server stops while a draft waits to be sent.
      put(
        `away-${key}`,
        answers(`away-${key}`, {
          comments: [{ id: 'c1', node: 'intro', text: 'Not sent yet', at: SENT }],
        }),
      )
      page = await open(`away-${key}`, width, theme)
      await openRight(page)
      await server.close()
      await settle(page, `!document.querySelector('#away').hidden`, 1500)
      await shot(page, 'server-stopped', width, theme)
      await page.close()
      server = startServer({ dir, port, root: base })
      await server.ready

      // A static page, with a pick and a note beside it.
      const html = join(base, `static-${key}.html`)
      writeFileSync(html, renderDoc(doc(`static-${key}`)))
      page = await open(`static-${key}`, width, theme, pathToFileURL(html).href)
      await showQuestions(page)
      await page.check('input[data-question="how"][value="a"]')
      await page.fill('[data-question-note="how"]', 'A file is easier to review.')
      await shot(page, 'static-page', width, theme)
      await page.close()

      // The agent leaves the document half written.
      put(`half-${key}`)
      page = await open(`half-${key}`, width, theme)
      writeFileSync(join(dir, `half-${key}.json`), JSON.stringify(doc(`half-${key}`)).slice(0, 80))
      await settle(page, `!document.querySelector('#stale').hidden`, 3000)
      await shot(page, 'unreadable-document', width, theme)
      await page.close()

      // The agent changes one question and adds one.
      put(`update-${key}`)
      page = await open(`update-${key}`, width, theme)
      writeFileSync(
        join(dir, `update-${key}.json`),
        JSON.stringify(doc(`update-${key}`, 'Why one file per document?', true)),
      )
      await page.waitForFunction(
        `document.body.textContent.includes('When does it ship?')`,
        undefined,
        { timeout: 15000 },
      )
      await settle(page, `!document.querySelector('#changes').hidden`, 0)
      await shot(page, 'change-notice', width, theme)
      await page.close()

      // A broken answers file, and an answer typed into it.
      put(`broken-${key}`, answers(`broken-${key}`, { comments: null }))
      page = await open(`broken-${key}`, width, theme)
      await showQuestions(page)
      await page.fill('[data-question-note="why"]', 'So the agent can read it with git.')
      // The old page may throw before it saves: then there is no push to wait for.
      await page
        .waitForFunction(
          `Number(document.querySelector('#persist').dataset.pushes) >= 1`,
          undefined,
          { timeout: 5000 },
        )
        .catch(() => {})
      await shot(page, 'broken-answers-file', width, theme)
      await page.close()
    }
  await browser.close()
  await server.close()
  rmSync(base, { recursive: true, force: true })
})
