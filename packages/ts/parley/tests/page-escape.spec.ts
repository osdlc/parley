/**
 * The page script prints values from the answers file and the document as text, in a real browser
 * under the page's CSP. A hostile comment id, comment and reply timestamps, a revision in a
 * question's earlier answers and the document's own revision each carry markup; none of it may
 * become an element, and the thread still renders. Runs under `@playwright/test`; a missing
 * Chromium fails the run. The page script takes the "None of these" value from the page data, not
 * from copies of its own.
 */
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { chromium, expect, test } from '@playwright/test'

import { emptyAnswers } from '../src/lib/doc.ts'
import { ASK_VALUE } from '../src/lib/question.ts'
import { startServer, type Server } from '../src/commands/serve.ts'
import { cspSafe } from './csp-wait.ts'

interface Page {
  goto(url: string): Promise<unknown>
  addInitScript(script: string): Promise<void>
  evaluate<T>(fn: string): Promise<T>
  waitForFunction(expr: string, arg?: unknown, opts?: { timeout: number }): Promise<unknown>
  close(): Promise<void>
}
interface Browser {
  newPage(): Promise<Page>
  close(): Promise<void>
}

let browser: Browser | undefined
test.beforeAll(async () => {
  browser = (await chromium.launch()) as unknown as Browser
})

// Each value would add an element with a data-pwn attribute if it reached markup unescaped. The
// timestamps are 16 characters, the length the page cuts them to.
const ID = 'x"><b data-pwn="id">X</b><img src=x onerror="window.__pwn=1">'
const AT = '<b data-pwn=at>x'
const REPLY_AT = '<i data-pwn=m>xx'
const HISTORY_REVISION = '<b data-pwn=rev>'
const DOC_REVISION = '<b data-pwn=doc>'
const SENT = '2026-10-11T00:00:00.000Z'

const DOC = {
  id: 'demo',
  title: 'Demo',
  created: '2026-10-11',
  revision: DOC_REVISION,
  blocks: [
    { type: 'prose', id: 'intro', text: 'Hello world, this is the intro.' },
    {
      type: 'question',
      id: 'asks',
      questions: [
        {
          id: 'pick',
          kind: 'single',
          prompt: 'Pick',
          options: [
            { id: 'a', title: 'A' },
            { id: 'b', title: 'B' },
          ],
        },
      ],
    },
  ],
}
const ANSWERS = {
  ...emptyAnswers('demo'),
  comments: [
    {
      id: ID,
      node: 'intro',
      text: 'hi',
      at: AT,
      sent: SENT,
      selector: { type: 'TextQuoteSelector', exact: 'Hello' },
      replies: [{ id: 'm9', from: 'agent', text: 'hello back', at: REPLY_AT }],
    },
  ],
  choices: {
    pick: {
      selected: ['b'],
      at: SENT,
      history: [{ selected: ['a'], at: SENT, revision: HISTORY_REVISION }],
    },
  },
}

const VIOLATIONS = `window.__violations = []; document.addEventListener('securitypolicyviolation', (e) => window.__violations.push(e.violatedDirective + ' ' + e.blockedURI))`

test.describe('answers file and document values on the page', () => {
  let base: string
  let server: Server | undefined
  let port = 0
  test.beforeAll(async () => {
    if (!browser) throw new Error('Chromium did not launch')
    base = mkdtempSync(join(tmpdir(), 'parley-page-escape-'))
    const dir = join(base, 'docs')
    mkdirSync(dir)
    writeFileSync(join(dir, 'demo.json'), JSON.stringify(DOC))
    writeFileSync(join(dir, 'demo.answers.json'), JSON.stringify(ANSWERS))
    writeFileSync(
      join(dir, 'done.json'),
      JSON.stringify({ ...DOC, id: 'done', blocks: [DOC.blocks[0]] }),
    )
    writeFileSync(
      join(dir, 'done.answers.json'),
      JSON.stringify({
        ...emptyAnswers('done'),
        verdict: 'changes',
        finished: { not: 'a string' },
      }),
    )
    server = startServer({ dir, port: 0, root: base })
    port = await server.ready
  })
  test.afterAll(async () => {
    test.setTimeout(60_000)
    await browser?.close()
    await server?.close()
    if (base) rmSync(base, { recursive: true, force: true })
  })

  test('render as text: no element, no script, and the thread still shows', async () => {
    test.setTimeout(20_000)
    const page = cspSafe(await browser!.newPage())
    await page.addInitScript(VIOLATIONS)
    await page.goto(`http://127.0.0.1:${port}/d/demo`)
    await page.waitForFunction(`document.querySelectorAll('li.thread').length > 0`)
    await page.waitForFunction(`!document.querySelector('.q-history').hidden`)
    expect(await page.evaluate<number>(`document.querySelectorAll('[data-pwn]').length`)).toBe(0)
    expect(await page.evaluate<number>(`document.querySelectorAll('li.thread').length`)).toBe(1)
    expect(
      await page.evaluate<string>(`document.querySelector('.thread .show-in').dataset.show`),
    ).toBe(`t:${ID}`)
    expect(await page.evaluate<string>(`document.querySelector('li.thread').dataset.comment`)).toBe(
      ID,
    )
    expect(
      await page.evaluate<string[]>(
        `Array.from(document.querySelectorAll('li.thread time'), (t) => t.textContent)`,
      ),
    ).toEqual([AT, REPLY_AT])
    expect(
      await page.evaluate<string>(`document.querySelector('.q-history li .muted').textContent`),
    ).toBe(`2026-10-11 00:00 · revision ${HISTORY_REVISION}`)
    expect(
      await page.evaluate<string>(`document.querySelector('.doc-head .byline').textContent`),
    ).toContain(`Revision ${DOC_REVISION}`)
    expect(await page.evaluate<unknown>('window.__pwn')).toBeUndefined()
    expect(await page.evaluate<string[]>('window.__violations')).toEqual([])
    await page.close()
  })

  test('a finished time that is not a string does not stop the page', async () => {
    test.setTimeout(20_000)
    const page = cspSafe(await browser!.newPage())
    await page.goto(`http://127.0.0.1:${port}/d/done`)
    await page.waitForFunction(`!document.querySelector('#verdict-chip').hidden`)
    expect(
      await page.evaluate<string>(`document.querySelector('#verdict-chip .vc-label').textContent`),
    ).toBe('Changes requested')
    await page.close()
  })
})

test('the page script has no copy of the ask value', () => {
  const folder = join(import.meta.dirname, '../src/lib/page')
  const copies = readdirSync(folder).filter((f) =>
    readFileSync(join(folder, f), 'utf8').includes(ASK_VALUE),
  )
  expect(copies).toEqual([])
})
