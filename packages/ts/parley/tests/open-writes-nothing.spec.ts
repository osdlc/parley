/**
 * Opening a page is not a reviewer action. On an approved document with an open question the page
 * shows the fallback status (reviewing) and marks questions seen, but the answers file stays
 * byte-identical until the reviewer acts; the first real action then writes the file, fallback
 * included. Runs under `@playwright/test`.
 */
import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'

import { chromium, expect, test } from '@playwright/test'

import type { ParleyDoc } from '../src/lib/compose.ts'
import type { Answers } from '../src/lib/doc.ts'
import { emptyAnswers } from '../src/lib/doc.ts'
import { startServer, type Server } from '../src/commands/serve.ts'
import { cspSafe } from './csp-wait.ts'
import { openThread, showQuestions, showTab } from './panes.ts'

interface Page {
  goto(url: string): Promise<unknown>
  evaluate(js: string): Promise<unknown>
  click(selector: string): Promise<void>
  waitForFunction(fn: string, arg?: unknown, opts?: { timeout: number }): Promise<unknown>
}
interface Browser {
  newPage(opts: { viewport: { width: number; height: number } }): Promise<Page>
  close(): Promise<void>
}

const OPTIONS = [
  { id: 'a', title: 'A' },
  { id: 'b', title: 'B' },
]
const DOC: ParleyDoc = {
  id: 'demo',
  title: 'Demo',
  created: '2026-10-11',
  blocks: [
    { type: 'prose', id: 'intro', text: 'Hello.' },
    {
      type: 'question',
      id: 'asks',
      questions: [
        { id: 'done', kind: 'single', prompt: 'Which one?', options: OPTIONS },
        { id: 'open', kind: 'single', prompt: 'And here?', options: OPTIONS },
      ],
    },
  ],
}
const EARLIER = '2026-10-01T00:00:00.000Z'

let browser: Browser | undefined
let base: string
let server: Server
let port: number
const file = () => join(base, 'demo.answers.json')

test.beforeAll(async () => {
  browser = (await chromium.launch()) as unknown as Browser
  base = mkdtempSync(join(tmpdir(), 'parley-open-'))
  writeFileSync(join(base, 'demo.json'), JSON.stringify(DOC))
  // Approved earlier with one pick, sent with the verdict; `open` was never answered.
  writeFileSync(
    file(),
    JSON.stringify({
      ...emptyAnswers('demo'),
      verdict: 'approved',
      finished: EARLIER,
      choices: { done: { selected: ['a'], at: EARLIER, sent: EARLIER, revision: 1 } },
    } satisfies Answers),
  )
  server = startServer({ dir: base, port: 0, root: base })
  port = await server.ready
})
test.afterAll(async () => {
  test.setTimeout(60_000)
  await browser?.close()
  await server?.close()
  if (base) rmSync(base, { recursive: true, force: true })
})

test('opening a page writes nothing; a reviewer action does', async () => {
  test.setTimeout(60_000)
  const before = readFileSync(file(), 'utf8')
  const mtime = statSync(file()).mtimeMs
  const page = cspSafe(await browser!.newPage({ viewport: { width: 1280, height: 1100 } }))
  await page.goto(`http://127.0.0.1:${port}/d/demo`)
  await showQuestions(page)
  await page.waitForFunction(`document.querySelector('#persist').textContent === 'saved to server'`)
  // The page shows the fallback status: the approval does not hold while a question is open.
  await page.waitForFunction(`document.querySelector('#verdict-chip').hidden`)
  // Longer than the seen-mark dwell and the save debounce.
  await sleep(3500)
  expect(readFileSync(file(), 'utf8')).toBe(before)
  expect(statSync(file()).mtimeMs).toBe(mtime)

  const acted = new Date().toISOString()
  await page.click('#q-open input[value="b"]')
  const wrote = async () => {
    for (const end = Date.now() + 10_000; Date.now() < end; await sleep(100))
      if (readFileSync(file(), 'utf8') !== before) return
    throw new Error('the choice was not saved')
  }
  await wrote()
  const a = JSON.parse(readFileSync(file(), 'utf8')) as Answers
  expect(a.choices['open']?.selected).toEqual(['b'])
  expect(a.verdict).toBe('reviewing')
  expect(a.finished).toBeUndefined()
  expect(Object.keys(a.seen ?? {}).length).toBeGreaterThan(0)
  // The fallback keeps the pick that went with the verdict as sent, so Reopen question stays on it.
  expect(a.choices['done']?.sent).toBe(EARLIER)
  expect(a.choices['open']!.at >= acted).toBe(true)
})

test('a reply seen in view is saved with the next action, not on its own', async () => {
  test.setTimeout(60_000)
  const at = '2026-10-01T00:00:00.000Z'
  const doc = { ...DOC, id: 'replied' }
  writeFileSync(join(base, 'replied.json'), JSON.stringify(doc))
  const replied = join(base, 'replied.answers.json')
  writeFileSync(
    replied,
    JSON.stringify({
      ...emptyAnswers('replied'),
      comments: [
        {
          id: 'c1',
          node: 'intro',
          text: 'Is this right?',
          at,
          sent: at,
          replies: [{ id: 'r1', from: 'agent', text: 'Yes.', at, action: 'answered' }],
        },
      ],
    }),
  )
  const before = readFileSync(replied, 'utf8')
  const page = cspSafe(await browser!.newPage({ viewport: { width: 1280, height: 1100 } }))
  await page.goto(`http://127.0.0.1:${port}/d/replied`)
  await showTab(page, 'threads')
  await page.waitForFunction(`document.querySelector('#persist').textContent === 'saved to server'`)
  // In the list the reply is folded into its row; open, it is in view and counts as seen in the page, past its 1 s mark; the file is untouched.
  await openThread(page, 'c1')
  await sleep(3500)
  expect(readFileSync(replied, 'utf8')).toBe(before)
  await showQuestions(page)
  await page.click('#q-open input[value="b"]')
  for (const end = Date.now() + 10_000; Date.now() < end; await sleep(100))
    if (readFileSync(replied, 'utf8') !== before) break
  const a = JSON.parse(readFileSync(replied, 'utf8')) as Answers
  expect(a.choices['open']?.selected).toEqual(['b'])
  expect(Object.keys(a.seenReplies ?? {})).toEqual(['r1'])
})
