/**
 * What a reader sees in a `code` block in a real browser: the listing keeps its line breaks and
 * indentation, nothing in it is read as markdown or HTML, long lines scroll inside the block, and
 * the Copy button names the listing. With PARLEY_SHOTS=<folder> it also writes screenshots;
 * PARLEY_SHOTS_TAG=before shows the same text in a prose block, the only way to show it before the
 * `code` block existed. Runs under `@playwright/test`; a missing Chromium fails the run.
 */
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'

import {
  chromium,
  expect,
  test,
  type Browser as PwBrowser,
  type BrowserContext,
} from '@playwright/test'

import { startServer, type Server } from '../src/commands/serve.ts'
import type { ParleyDoc } from '../src/lib/compose.ts'
import { cspSafe } from './csp-wait.ts'

interface Page {
  goto(url: string): Promise<unknown>
  setViewportSize(size: { width: number; height: number }): Promise<void>
  evaluate<T>(fn: string): Promise<T>
  waitForFunction(fn: string, arg?: unknown, opts?: { timeout: number }): Promise<unknown>
  screenshot(opts: { path: string }): Promise<unknown>
}
interface Browser {
  newPage(): Promise<Page>
  close(): Promise<void>
}

const CODE = [
  'export function createOrder(',
  '\tcart: Cart,',
  '    opts?: { dryRun?: boolean },',
  '',
  '): Order {',
  '  // **not bold** [not a link](x) `not code` <b>not html</b> &amp;',
  "  return write(cart, { note: 'a very long line that is wider than the pane so the block has to scroll sideways and not wrap' })",
  '}',
].join('\n')

const CODE_DOC: ParleyDoc = {
  id: 'code',
  title: 'Order API',
  created: '2026-10-21',
  blocks: [
    { type: 'prose', id: 'intro', text: 'The public entry point is `createOrder`.' },
    {
      type: 'code',
      id: 'sig',
      title: 'createOrder',
      language: 'ts',
      code: CODE,
      caption: 'The entry point. `dryRun` skips the write.',
    },
  ],
} as unknown as ParleyDoc

/** The same text as a prose block: what a document could do before the `code` block. */
const PROSE_DOC: ParleyDoc = {
  ...CODE_DOC,
  id: 'prose',
  blocks: [
    CODE_DOC.blocks[0]!,
    {
      type: 'prose',
      id: 'sig',
      title: 'createOrder',
      text: `${CODE}\n\nThe entry point. \`dryRun\` skips the write.`,
    },
  ],
} as unknown as ParleyDoc

const LEAD = '\n\nfirst line after two blank lines\n  indented'
const LEAD_DOC: ParleyDoc = {
  ...CODE_DOC,
  id: 'lead',
  blocks: [{ type: 'code', id: 'sig', code: LEAD }],
} as unknown as ParleyDoc

test.describe('code block', () => {
  let base: string
  let server: Server
  let port: number
  let browser: Browser

  test.beforeAll(async () => {
    browser = (await chromium.launch()) as unknown as Browser
    base = mkdtempSync(join(tmpdir(), 'parley-code-'))
    writeFileSync(join(base, 'code.json'), JSON.stringify(CODE_DOC))
    writeFileSync(join(base, 'prose.json'), JSON.stringify(PROSE_DOC))
    writeFileSync(join(base, 'lead.json'), JSON.stringify(LEAD_DOC))
    server = startServer({ dir: base, port: 0 })
    port = await server.ready
  })
  test.afterAll(async () => {
    test.setTimeout(60_000)
    await browser?.close()
    await server?.close()
    rmSync(base, { recursive: true, force: true })
  })

  test('the reader sees the code verbatim', async () => {
    const page = cspSafe(await browser.newPage())
    await page.setViewportSize({ width: 1100, height: 700 })
    await page.goto(`http://127.0.0.1:${port}/d/code`)
    await page.waitForFunction(`document.querySelector('pre#code-sig')`)
    const seen = await page.evaluate<{
      text: string
      shown: string
      whiteSpace: string
      lines: number
      markup: number
      scrolls: boolean
      tab: number
      label: string | null
      copyTarget: string | null
      focusable: boolean
    }>(`(() => {
      const pre = document.querySelector('pre#code-sig')
      const style = getComputedStyle(pre)
      const line = parseFloat(style.lineHeight)
      const pad = parseFloat(style.paddingTop) + parseFloat(style.paddingBottom)
      return {
        text: pre.textContent,
        shown: pre.innerText,
        whiteSpace: style.whiteSpace,
        lines: Math.round((pre.getBoundingClientRect().height - pad) / line),
        markup: pre.querySelectorAll('strong, em, a, b, code, img').length,
        scrolls: pre.scrollWidth > pre.clientWidth,
        tab: parseInt(style.tabSize, 10),
        label: pre.getAttribute('aria-label'),
        copyTarget: document.querySelector('[data-copy]')?.dataset.copy ?? null,
        focusable: (pre.tabIndex === 0),
      }
    })()`)
    expect(seen.text).toBe(CODE)
    expect(seen.shown).toBe(CODE)
    expect(seen.whiteSpace).toBe('pre')
    // One rendered row per source line: no joined lines, none wrapped.
    expect(seen.lines).toBe(CODE.split('\n').length)
    // Markdown and HTML in the code are text, not elements (token spans are the only elements).
    expect(seen.markup).toBe(0)
    expect(seen.scrolls).toBe(true)
    expect(seen.tab).toBeGreaterThan(1)
    expect(seen.label).toBe('Code: createOrder')
    expect(seen.focusable).toBe(true)
    expect(seen.copyTarget).toBe('code-sig')
  })

  test('leading blank lines are kept in the text and on screen', async () => {
    const page = cspSafe(await browser.newPage())
    await page.goto(`http://127.0.0.1:${port}/d/lead`)
    await page.waitForFunction(`document.querySelector('pre#code-sig')`)
    const seen = await page.evaluate<{ text: string; first: number }>(`(() => {
      const pre = document.querySelector('pre#code-sig')
      const range = document.createRange()
      range.setStart(pre.firstChild, 2)
      range.setEnd(pre.firstChild, 3)
      // The first visible character sits two lines below the top of the listing.
      return { text: pre.textContent, first: range.getBoundingClientRect().top - pre.getBoundingClientRect().top }
    })()`)
    expect(seen.text).toBe(LEAD)
    expect(seen.first).toBeGreaterThan(30)
  })

  test('Copy copies the code; selecting text in the listing does not select the block', async () => {
    const page = cspSafe(await browser.newPage())
    await page.goto(`http://127.0.0.1:${port}/d/code`)
    await page.waitForFunction(`document.querySelector('pre#code-sig')`)
    const copied = await page.evaluate<string>(`(async () => {
      let got = ''
      Object.defineProperty(navigator, 'clipboard', { value: { writeText: async (t) => { got = t } }, configurable: true })
      document.querySelector('[data-copy="code-sig"]').click()
      await new Promise((r) => setTimeout(r, 50))
      return got
    })()`)
    expect(copied).toBe(CODE)
    const on = (js: string) => page.evaluate<boolean>(js)
    const block = `document.querySelector('.code-block').classList.contains('on')`
    await page.evaluate(`(() => {
      document.querySelector('.code-block').classList.remove('on')
      const pre = document.querySelector('pre#code-sig')
      const range = document.createRange()
      range.selectNodeContents(pre)
      getSelection().removeAllRanges(); getSelection().addRange(range)
      pre.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    })()`)
    // With text selected, the click is the end of a selection: it does not open the details.
    expect(await on(`(${block})`)).toBe(false)
    await page.evaluate(`(() => {
      getSelection().removeAllRanges()
      document.querySelector('pre#code-sig').dispatchEvent(new MouseEvent('click', { bubbles: true }))
    })()`)
    // A plain click on the block still selects it.
    expect(await on(`(${block})`)).toBe(true)
  })

  test('the screenshots', async () => {
    const shots = process.env.PARLEY_SHOTS
    test.skip(!shots, 'PARLEY_SHOTS names the folder to write')
    const tag = process.env.PARLEY_SHOTS_TAG ?? 'after'
    const page = cspSafe(await browser.newPage())
    await page.setViewportSize({ width: 1100, height: 700 })
    await page.goto(`http://127.0.0.1:${port}/d/${tag === 'before' ? 'prose' : 'code'}`)
    await page.waitForFunction(`document.querySelector('[data-node="sig"]')`)
    for (const theme of ['light', 'dark']) {
      await page.evaluate(`document.querySelector('[data-theme-choice="${theme}"]')?.click()`)
      await sleep(150)
      await page.screenshot({ path: join(shots!, `code-verbatim--document--${tag}--${theme}.png`) })
    }
  })
})

let pwBrowser: PwBrowser

const WIDE_LINE = `const note = "${'a long line that is wider than the pane '.repeat(12)}"`
const SELECT_CODE = [
  'function f(a: A) {',
  '\tif (a) {',
  '    return  <b>x</b> &amp;   ',
  '  }',
  WIDE_LINE,
  '}',
].join('\n')
const READY = `document.querySelector('#persist').textContent !== '…'`
const WAIT = { timeout: 45_000 }

test.describe('code block selection and layout in a browser', () => {
  let base: string
  let server: Server
  let port = 0
  let context: BrowserContext

  test.beforeAll(async () => {
    pwBrowser = await chromium.launch()
    base = mkdtempSync(join(tmpdir(), 'parley-code-browser-'))
    writeFileSync(
      join(base, 'listing.json'),
      JSON.stringify({
        id: 'listing',
        title: 'Listing',
        created: '2026-10-21',
        blocks: [
          { type: 'prose', id: 'intro', text: 'Some words to select outside the listing.' },
          { type: 'code', id: 'sig', title: 'f', language: 'ts', code: SELECT_CODE },
        ],
      }),
    )
    server = startServer({ dir: base, port: 0 })
    port = await server.ready
    context = await pwBrowser.newContext({ permissions: ['clipboard-read', 'clipboard-write'] })
  })
  test.afterAll(async () => {
    await context?.close()
    await pwBrowser.close()
    await server?.close()
    rmSync(base, { recursive: true, force: true })
  })

  const open = async () => {
    const page = cspSafe(await context.newPage())
    await page.setViewportSize({ width: 900, height: 700 })
    await page.goto(`http://127.0.0.1:${port}/d/listing`)
    await page.waitForFunction(READY, undefined, WAIT)
    return page
  }
  const SIG = `document.querySelector('#code-sig')`
  /** Selects the first `n` characters of a node's first text node (past any token spans); nothing is clicked. */
  const select = (el: string, n: number) =>
    `(() => { const t = document.createTreeWalker(${el}, NodeFilter.SHOW_TEXT).nextNode(); const r = document.createRange(); r.setStart(t, 0); r.setEnd(t, ${n}); const s = getSelection(); s.removeAllRanges(); s.addRange(r); })()`
  const on = `document.querySelector('.code-block[data-node="sig"]').classList.contains('on')`

  test('Copy puts exactly the code on the clipboard', async () => {
    const page = await open()
    await page.click('[data-copy="code-sig"]')
    await page.waitForFunction(
      `document.querySelector('[data-copy="code-sig"]').textContent === 'Copied'`,
      undefined,
      WAIT,
    )
    expect(await page.evaluate<string>(`navigator.clipboard.readText()`)).toBe(SELECT_CODE)
    await page.close()
  })

  test('a plain click selects the block', async () => {
    const page = await open()
    expect(await page.evaluate<boolean>(on)).toBe(false)
    await page.evaluate(`${SIG}.click()`)
    expect(await page.evaluate<boolean>(on)).toBe(true)
    await page.close()
  })

  test('selecting text in the listing does not select the block', async () => {
    const page = await open()
    await page.evaluate(select(`document.querySelector('#code-sig')`, 8))
    await page.evaluate(`${SIG}.click()`)
    expect(await page.evaluate<boolean>(on)).toBe(false)
    await page.close()
  })

  test('a selection elsewhere does not stop a click on the listing', async () => {
    const page = await open()
    await page.evaluate(select(`document.querySelector('.prose-block p')`, 8))
    expect(await page.evaluate<string>(`String(getSelection())`)).toHaveLength(8)
    await page.evaluate(`${SIG}.click()`)
    expect(await page.evaluate<boolean>(on)).toBe(true)
    await page.close()
  })

  test('a long line scrolls inside the listing and does not widen the page', async () => {
    const page = await open()
    const m = await page.evaluate<{
      scroll: number
      client: number
      page: number
      view: number
      rows: number
    }>(
      `(() => { const p = ${SIG}; const d = document.documentElement;
        const line = parseFloat(getComputedStyle(p).lineHeight);
        return { scroll: p.scrollWidth, client: p.clientWidth, page: d.scrollWidth, view: d.clientWidth,
          rows: Math.round((p.clientHeight - 20) / line) }; })()`,
    )
    expect(m.scroll).toBeGreaterThan(m.client)
    expect(m.page).toBeLessThanOrEqual(m.view)
    expect(m.rows).toBe(SELECT_CODE.split('\n').length)
    await page.close()
  })
})
