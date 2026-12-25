/**
 * Comments and replies render the prose markdown subset in the browser, from the one renderer the
 * server uses, and markup in them stays inert text. Prose tables render and scroll inside their box.
 * The question hover popup stays plain text.
 */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { chromium, expect, test } from '@playwright/test'

import { startServer, type Server } from '../src/commands/serve.ts'
import { emptyAnswers } from '../src/lib/doc.ts'
import { cspSafe } from './csp-wait.ts'

interface Page {
  goto(url: string): Promise<unknown>
  setViewportSize(size: { width: number; height: number }): Promise<void>
  addInitScript(script: string): Promise<void>
  evaluate<T>(fn: string): Promise<T>
  waitForFunction(expr: string, arg?: unknown, opts?: { timeout: number }): Promise<unknown>
  close(): Promise<void>
}
interface Browser {
  newPage(): Promise<Page>
  close(): Promise<void>
}

const SENT = '2026-10-21T00:00:00.000Z'
const REPLY =
  'Plan:\n\n- first `item`\n- second **bold**\n\nSee [docs](https://example.test/d).\n\n| Step | Owner |\n| :-: | --- |\n| write | agent |'
const HOSTILE =
  'Hi <script>window.__pwn = 1</script> <img src=x onerror="window.__pwn = 2"> [x](javascript:window.__pwn=3)'
const TABLE = '| a | b |\n| --- | ---: |\n| 1 | 2 |'
const WIDE = `| ${Array.from({ length: 12 }, (_, i) => `column number ${i}`).join(' | ')} |\n| ${Array.from({ length: 12 }, () => '---').join(' | ')} |\n| ${Array.from({ length: 12 }, (_, i) => `a long cell value ${i}`).join(' | ')} |`

const DOC = {
  id: 'demo',
  title: 'Demo',
  created: '2026-10-21',
  blocks: [
    { type: 'prose', id: 'intro', text: 'Hello world, this is the intro.' },
    { type: 'prose', id: 'tbl', text: TABLE },
    { type: 'prose', id: 'wide', text: WIDE },
  ],
}
const ANSWERS = {
  ...emptyAnswers('demo'),
  comments: [
    {
      id: 'c1',
      node: 'intro',
      text: 'Is this *fine*? `code` and **bold**',
      at: SENT,
      sent: SENT,
      selector: { type: 'TextQuoteSelector', exact: 'Hello' },
      replies: [{ id: 'm1', from: 'agent', text: REPLY, at: SENT }],
    },
    {
      id: 'c2',
      node: 'tbl',
      text: HOSTILE,
      at: SENT,
      sent: SENT,
      replies: [{ id: 'm2', from: 'agent', text: HOSTILE, at: SENT }],
    },
  ],
}

let browser: Browser | undefined
let base = ''
let server: Server | undefined
let port = 0
test.beforeAll(async () => {
  browser = (await chromium.launch()) as unknown as Browser
  base = mkdtempSync(join(tmpdir(), 'parley-prose-md-'))
  const dir = join(base, 'docs')
  mkdirSync(dir)
  writeFileSync(join(dir, 'demo.json'), JSON.stringify(DOC))
  writeFileSync(join(dir, 'demo.answers.json'), JSON.stringify(ANSWERS))
  server = startServer({ dir, port: 0, root: base })
  port = await server.ready
})
test.afterAll(async () => {
  test.setTimeout(60_000)
  await browser?.close()
  await server?.close()
  if (base) rmSync(base, { recursive: true, force: true })
})

async function open(): Promise<Page> {
  const page = cspSafe(await browser!.newPage())
  await page.addInitScript(
    `window.__violations = []; document.addEventListener('securitypolicyviolation', (e) => window.__violations.push(e.violatedDirective))`,
  )
  await page.goto(`http://127.0.0.1:${port}/d/demo`)
  await page.waitForFunction(`document.querySelectorAll('li.thread').length > 0`)
  return page
}

test.describe('markdown in comments and replies', () => {
  test('a reply with a list, code, a link and a table renders as elements', async () => {
    test.setTimeout(20_000)
    const page = await open()
    const q = (sel: string) => `document.querySelector('[data-comment="c1"] ${sel}')`
    expect(await page.evaluate<number>(`${q('.msg.agent .text ul')}.children.length`)).toBe(2)
    expect(await page.evaluate<string>(`${q('.msg.agent .text li code')}.textContent`)).toBe('item')
    expect(await page.evaluate<string>(`${q('.msg.agent .text li strong')}.textContent`)).toBe(
      'bold',
    )
    expect(await page.evaluate<string>(`${q('.msg.agent .text a')}.getAttribute('href')`)).toBe(
      'https://example.test/d',
    )
    expect(await page.evaluate<string>(`${q('.msg.agent .text a')}.rel`)).toBe('noopener')
    expect(
      await page.evaluate<number>(`${q('.msg.agent .text table tbody tr')}.children.length`),
    ).toBe(2)
    expect(await page.evaluate<string>(`${q('.msg.agent .text th')}.className`)).toBe('al-c')
    // The reviewer's own comment renders too.
    expect(await page.evaluate<string>(`${q('.msg.reviewer .text code')}.textContent`)).toBe('code')
    expect(await page.evaluate<string>(`${q('.msg.reviewer .text strong')}.textContent`)).toBe(
      'bold',
    )
    expect(await page.evaluate<string[]>('window.__violations')).toEqual([])
    await page.close()
  })

  test('markup in a comment and a reply stays inert text', async () => {
    test.setTimeout(20_000)
    const page = await open()
    expect(
      await page.evaluate<number>(
        `document.querySelectorAll('[data-comment="c2"] script, [data-comment="c2"] img').length`,
      ),
    ).toBe(0)
    const texts = await page.evaluate<string[]>(
      `Array.from(document.querySelectorAll('[data-comment="c2"] .text'), (t) => t.textContent)`,
    )
    expect(texts).toHaveLength(2)
    for (const t of texts) {
      expect(t).toContain('<script>window.__pwn = 1</script>')
      expect(t).toContain('<img src=x onerror="window.__pwn = 2">')
    }
    // A javascript: link has no anchor at all: only its label stays.
    expect(
      await page.evaluate<number>(`document.querySelectorAll('[data-comment="c2"] a').length`),
    ).toBe(0)
    expect(await page.evaluate<unknown>('window.__pwn')).toBeUndefined()
    expect(await page.evaluate<string[]>('window.__violations')).toEqual([])
    await page.close()
  })

  test('the hover popup on quoted words stays plain text', async () => {
    test.setTimeout(20_000)
    const page = await open()
    // Hover the quoted word "Hello" in the intro.
    await page.evaluate(`(() => {
      const w = document.createTreeWalker(document.querySelector('.prose-block[data-node="intro"]'), NodeFilter.SHOW_TEXT);
      let n; while ((n = w.nextNode())) if (n.textContent.includes('Hello')) break;
      const r = document.createRange(); r.setStart(n, n.textContent.indexOf('Hello') + 1); r.setEnd(n, n.textContent.indexOf('Hello') + 3);
      const b = r.getBoundingClientRect();
      document.dispatchEvent(new MouseEvent('mousemove', { clientX: b.left + 2, clientY: b.top + b.height / 2, bubbles: true }));
    })()`)
    await page.waitForFunction(`!document.querySelector('.qpop').hidden`)
    // The reply's list and table show as typed, escaped; no element came from them.
    expect(
      await page.evaluate<number>(
        `document.querySelectorAll('.qpop ul, .qpop table, .qpop code, .qpop strong').length`,
      ),
    ).toBe(0)
    expect(
      await page.evaluate<string>(`document.querySelector('.qpop .msg.agent .text').textContent`),
    ).toContain('- first `item`')
    await page.close()
  })
})

test.describe('tables in prose', () => {
  test('a table renders with alignment and a wide one scrolls inside its box', async () => {
    test.setTimeout(20_000)
    const page = await open()
    await page.setViewportSize({ width: 500, height: 800 })
    expect(
      await page.evaluate<number>(`document.querySelectorAll('[data-node="tbl"] table td').length`),
    ).toBe(2)
    expect(
      await page.evaluate<string>(
        `document.querySelector('[data-node="tbl"] th:last-child').className`,
      ),
    ).toBe('al-r')
    const box = await page.evaluate<{ scroll: number; client: number; page: number }>(
      `(() => { const t = document.querySelector('[data-node="wide"] .tbl'); return { scroll: t.scrollWidth, client: t.clientWidth, page: document.documentElement.scrollWidth - document.documentElement.clientWidth }; })()`,
    )
    expect(box.scroll).toBeGreaterThan(box.client)
    expect(box.page).toBeLessThanOrEqual(0)
    await page.close()
  })
})
