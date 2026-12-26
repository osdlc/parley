/**
 * The reading and its two panes in a real browser. In Bars on a wide screen the panes are columns
 * that open, close and resize, and each browser keeps that; the conversation tabs switch; at
 * 400 px the thumb and the conversation button open one pane at a time; Tab moves through the bar,
 * the contents, the reading and the conversation in that order; questions live in the Questions
 * tab only; one comment box serves every item; Settings opens from the corner island. The chrome
 * itself (the islands, the line, the pins) is in `chrome.spec.ts`.
 */
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { chromium, expect, test } from '@playwright/test'

import { emptyAnswers } from '../src/lib/doc.ts'
import { startServer, type Server } from '../src/commands/serve.ts'
import { cspSafe } from './csp-wait.ts'
import { BARS, pressIn, showConversation } from './panes.ts'

interface Page {
  addInitScript(script: string): Promise<void>
  goto(url: string): Promise<unknown>
  reload(): Promise<unknown>
  click(selector: string): Promise<void>
  fill(selector: string, value: string): Promise<void>
  focus(selector: string): Promise<void>
  keyboard: { press(key: string): Promise<void> }
  mouse: {
    move(x: number, y: number, opts?: { steps: number }): Promise<void>
    down(): Promise<void>
    up(): Promise<void>
  }
  waitForFunction(fn: string, arg?: unknown, opts?: { timeout: number }): Promise<unknown>
  evaluate<T>(fn: string): Promise<T>
  on(event: 'pageerror', fn: (e: Error) => void): void
  close(): Promise<void>
}
interface Context {
  newPage(): Promise<Page>
  close(): Promise<void>
}
interface Browser {
  newContext(opts: { viewport: { width: number; height: number } }): Promise<Context>
  close(): Promise<void>
}

const EXAMPLES = join(import.meta.dirname, '..', 'examples')
const DOC = 'orders-design-review'
const WAIT = { timeout: 45_000 }
const READY = `document.querySelector('#persist').textContent !== '…'`
const shown = (sel: string) =>
  `(() => { const e = document.querySelector(${JSON.stringify(sel)}); return !!e && e.getClientRects().length > 0; })()`

let browser: Browser | undefined
let base: string
let server: Server
let port = 0

test.beforeAll(async () => {
  browser = (await chromium.launch()) as unknown as Browser
  base = mkdtempSync(join(tmpdir(), 'parley-shell-'))
  const dir = join(base, 'docs')
  mkdirSync(dir)
  copyFileSync(join(EXAMPLES, 'sql', `${DOC}.json`), join(dir, `${DOC}.json`))
  // The first-visit card is closed: `orientation.spec.ts` has the loads with it due.
  writeFileSync(
    join(dir, `${DOC}.answers.json`),
    JSON.stringify({ ...emptyAnswers(DOC), settings: { intro: '2026-10-10T00:00:00.000Z' } }),
  )
  server = startServer({ dir, port: 0, root: base })
  port = await server.ready
})
test.afterAll(async () => {
  await server?.close()
  await browser?.close()
  rmSync(base, { recursive: true, force: true })
})

/** A fresh browser context (nothing stored) at the given width, and a page in it. `init` runs before the page's script. */
async function open(width: number, height = 900, init = '') {
  const context = await browser!.newContext({ viewport: { width, height } })
  const page = cspSafe(await context.newPage())
  if (init) await page.addInitScript(init)
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto(`http://127.0.0.1:${port}/d/${DOC}`)
  await page.waitForFunction(READY, undefined, WAIT)
  return { page, errors, context }
}
const hasClass = (page: Page, cls: string) =>
  page.evaluate<boolean>(`document.body.classList.contains('${cls}')`)
const width = (page: Page, sel: string) =>
  page.evaluate<number>(
    `Math.round(document.querySelector('${sel}').getBoundingClientRect().width)`,
  )

test.describe('the shell', () => {
  test('wide, in Bars: both panes open beside the reading; toggles and [ ] close them, and a reload keeps that', async () => {
    test.setTimeout(60_000)
    const { page, errors, context } = await open(1440, 900, BARS)
    expect(await hasClass(page, 'nav-open')).toBe(true)
    expect(await hasClass(page, 'right-open')).toBe(true)
    expect(await page.evaluate<boolean>(shown('#nav'))).toBe(true)
    expect(await page.evaluate<boolean>(shown('#conv'))).toBe(true)
    // The reading sits between them, not under them.
    const box = await page.evaluate<{ nav: number; left: number; right: number; conv: number }>(
      `(() => { const r = (s) => document.querySelector(s).getBoundingClientRect(); return { nav: r('#nav-pane').right, left: r('.center').left, right: r('.center').right, conv: r('#conv').left }; })()`,
    )
    expect(box.left).toBeGreaterThanOrEqual(box.nav)
    expect(box.right).toBeLessThanOrEqual(box.conv)
    await page.click('[data-toggle="nav"]')
    expect(await hasClass(page, 'nav-open')).toBe(false)
    expect(await page.evaluate<boolean>(shown('#nav'))).toBe(false)
    expect(
      await page.evaluate<string>(
        `document.querySelector('[data-toggle="nav"]').getAttribute('aria-expanded')`,
      ),
    ).toBe('false')
    await page.evaluate(`document.activeElement.blur()`)
    await page.keyboard.press(']')
    expect(await hasClass(page, 'right-open')).toBe(false)
    // The reading takes the freed width, up to the line down the right edge.
    expect(await width(page, '.center')).toBe(1412)
    await page.reload()
    await page.waitForFunction(READY, undefined, WAIT)
    expect(await hasClass(page, 'nav-open')).toBe(false)
    expect(await hasClass(page, 'right-open')).toBe(false)
    await page.keyboard.press('[')
    await page.keyboard.press(']')
    await page.reload()
    await page.waitForFunction(READY, undefined, WAIT)
    expect(await hasClass(page, 'nav-open')).toBe(true)
    expect(await hasClass(page, 'right-open')).toBe(true)
    expect(errors).toEqual([])
    await context.close()
  })

  test('wide, in Bars: a gutter resizes its pane by drag or arrow keys, and a reload keeps the width', async () => {
    test.setTimeout(60_000)
    const { page, errors, context } = await open(1440, 900, BARS)
    const before = await width(page, '#conv')
    expect(before).toBe(400)
    const g = await page.evaluate<{ x: number; y: number }>(
      `(() => { const r = document.querySelector('[data-gutter="right"]').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + 200 }; })()`,
    )
    await page.mouse.move(g.x, g.y)
    await page.mouse.down()
    await page.mouse.move(g.x - 120, g.y, { steps: 6 })
    await page.mouse.up()
    expect(await width(page, '#conv')).toBe(520)
    // Past the limit, the width stops at it.
    await page.mouse.move(g.x - 120, g.y)
    await page.mouse.down()
    await page.mouse.move(g.x - 900, g.y, { steps: 6 })
    await page.mouse.up()
    expect(await width(page, '#conv')).toBe(760)
    await page.evaluate(`document.querySelector('[data-gutter="nav"]').focus()`)
    await page.keyboard.press('ArrowRight')
    expect(await width(page, '#nav-pane')).toBe(276)
    expect(
      await page.evaluate<string>(
        `document.querySelector('[data-gutter="nav"]').getAttribute('aria-valuenow')`,
      ),
    ).toBe('276')
    await page.reload()
    await page.waitForFunction(READY, undefined, WAIT)
    expect(await width(page, '#conv')).toBe(760)
    expect(await width(page, '#nav-pane')).toBe(276)
    expect(errors).toEqual([])
    await context.close()
  })

  test('the conversation tabs switch by click and arrow keys, with one panel shown', async () => {
    test.setTimeout(60_000)
    const { page, errors, context } = await open(1440)
    const panels = () =>
      page.evaluate<string[]>(
        `[...document.querySelectorAll('#conv [role=tabpanel]')].filter((p) => !p.hidden).map((p) => p.id)`,
      )
    // Questions to answer and no thread yet: it starts there.
    expect(await panels()).toEqual(['panel-questions'])
    await showConversation(page)
    await page.click('#tab-threads')
    expect(await panels()).toEqual(['panel-threads'])
    await page.click('#tab-questions')
    expect(await panels()).toEqual(['panel-questions'])
    expect(
      await page.evaluate<string>(`document.querySelector('#tab-questions').ariaSelected`),
    ).toBe('true')
    await page.keyboard.press('ArrowRight')
    expect(await panels()).toEqual(['panel-doc'])
    expect(await page.evaluate<string>(`document.activeElement.id`)).toBe('tab-doc')
    await page.keyboard.press('ArrowRight')
    expect(await panels()).toEqual(['panel-threads'])
    // Only the selected tab takes Tab.
    expect(
      await page.evaluate<number[]>(
        `[...document.querySelectorAll('[role=tab]')].map((t) => t.tabIndex)`,
      ),
    ).toEqual([0, -1, -1])
    expect(errors).toEqual([])
    await context.close()
  })

  test('at 400 px the thumb and the conversation button open one pane at a time', async () => {
    test.setTimeout(60_000)
    const { page, errors, context } = await open(400, 860)
    expect(await page.evaluate<boolean>(shown('#conv'))).toBe(false)
    expect(await page.evaluate<boolean>(shown('#nav'))).toBe(false)
    await page.click('#talk')
    // As wide as the screen, less its margins.
    expect(await page.evaluate<number>(`document.querySelector('#conv').offsetWidth`)).toBe(384)
    expect(await page.evaluate<boolean>(shown('#panel-questions'))).toBe(true)
    await page.click('#tab-threads')
    expect(await page.evaluate<boolean>(shown('#panel-threads'))).toBe(true)
    await page.click('#thumb')
    expect(await page.evaluate<boolean>(shown('#nav'))).toBe(true)
    expect(await page.evaluate<boolean>(shown('#conv'))).toBe(false)
    // An item picked in the contents closes it and shows the item in the reading, with nothing over it.
    await page.click('#nav [data-node="op-backfill"]')
    expect(await page.evaluate<boolean>(shown('#nav'))).toBe(false)
    expect(await page.evaluate<boolean>(shown('#conv'))).toBe(false)
    await page.waitForFunction(
      `(() => { const r = document.querySelector('#left [data-node="op-backfill"]').getBoundingClientRect(); return r.top > 50 && r.top < innerHeight })()`,
    )
    await page.click('#talk')
    await page.click('#tab-threads')
    expect(await page.evaluate<boolean>(shown('#node-op-backfill'))).toBe(true)
    await page.click('[data-conv-close]')
    expect(await page.evaluate<boolean>(shown('#conv'))).toBe(false)
    // Nothing on the page is wider than the screen.
    expect(await page.evaluate<number>(`document.documentElement.scrollWidth`)).toBe(400)
    expect(errors).toEqual([])
    await context.close()
  })

  test('in Bars, Tab moves through the bar, contents, reading and conversation in order', async () => {
    test.setTimeout(60_000)
    const { page, errors, context } = await open(1440, 900, BARS)
    const region = `(() => { const a = document.activeElement; const r = a.closest('.bar, #nav-pane, .gutter, .center, #conv'); return r ? (r.classList.contains('gutter') ? 'gutter-' + r.dataset.gutter : r.id || r.className.split(' ')[0]) : a.tagName; })()`
    const seen: string[] = []
    for (let i = 0; i < 400; i++) {
      await page.keyboard.press('Tab')
      const r = await page.evaluate<string>(region)
      if (seen[seen.length - 1] !== r) seen.push(r)
      if (r === 'conv') break
    }
    expect(seen).toEqual(['bar', 'nav-pane', 'gutter-nav', 'center', 'gutter-right', 'conv'])
    expect(errors).toEqual([])
    await context.close()
  })

  test('in Islands, Tab moves through the pieces, the reading and the floating conversation in order', async () => {
    test.setTimeout(60_000)
    const { page, errors, context } = await open(1440)
    const region = `(() => { const a = document.activeElement; const r = a.closest('#thumb, #island, #corner, #nav-pane, .center, #conv'); return r ? r.id || r.className.split(' ')[0] : a.tagName; })()`
    const walk = async (key: string, last: string) => {
      const seen: string[] = []
      for (let i = 0; i < 400; i++) {
        const r = await page.evaluate<string>(region)
        if (seen[seen.length - 1] !== r) seen.push(r)
        if (r === last) break
        await page.keyboard.press(key)
      }
      return seen
    }
    await page.click('#talk')
    await page.focus('#thumb')
    expect(await walk('Tab', 'conv')).toEqual(['thumb', 'island', 'corner', 'center', 'conv'])
    // The contents come before the reading. Opened from the keyboard, the focus is in them; Tab
    // past their last row goes on to the reading and they close.
    await page.focus('#thumb')
    await page.keyboard.press('Enter')
    expect(await walk('Tab', 'center')).toEqual(['nav-pane', 'center'])
    expect(await hasClass(page, 'nav-open')).toBe(false)
    expect(errors).toEqual([])
    await context.close()
  })

  test('questions live in the Questions tab; the reading and items link there', async () => {
    test.setTimeout(60_000)
    const { page, errors, context } = await open(1440)
    expect(
      await page.evaluate<boolean>(
        `[...document.querySelectorAll('article.question')].every((q) => q.closest('#qpane'))`,
      ),
    ).toBe(true)
    expect(
      await page.evaluate<number>(`document.querySelectorAll('#left article.question').length`),
    ).toBe(0)
    // The contents lists no questions; the item a question is about links to it.
    expect(
      await page.evaluate<number>(`document.querySelectorAll('#nav [data-nav-question]').length`),
    ).toBe(0)
    await page.click('#left [data-node="op-backfill"] .node-btn, #left [data-node="op-backfill"]')
    expect(await page.evaluate<boolean>(shown('#node-op-backfill .q-link'))).toBe(true)
    await page.click('#node-op-backfill .q-link')
    expect(await page.evaluate<boolean>(shown('#panel-questions'))).toBe(true)
    expect(
      await page.evaluate<string>(`document.activeElement.closest('.question').dataset.question`),
    ).toBe('q-batch')
    expect(errors).toEqual([])
    await context.close()
  })

  test('one comment box: c on a selected item opens it at the top of Threads, and Send adds the thread', async () => {
    test.setTimeout(60_000)
    const { page, errors, context } = await open(1440)
    expect(await page.evaluate<number>(`document.querySelectorAll('.comment-form').length`)).toBe(1)
    expect(await page.evaluate<number>(`document.querySelectorAll('.comment-btn').length`)).toBe(0)
    await page.click('#left [data-node="op-backfill"] .node-btn, #left [data-node="op-backfill"]')
    await page.evaluate(`document.activeElement.blur()`)
    await page.keyboard.press('c')
    expect(await page.evaluate<boolean>(shown('#panel-threads #composer'))).toBe(true)
    expect(await page.evaluate<string>(`document.querySelector('#composer-on').textContent`)).toBe(
      'Backfill in batches of 10k by id',
    )
    await page.fill('#composer textarea', 'Pause during deploys?')
    await page.click('#composer button[value="send"]')
    await page.waitForFunction(
      `document.querySelector('#node-op-backfill .thread')?.textContent.includes('Pause during deploys?')`,
      undefined,
      WAIT,
    )
    expect(await page.evaluate<boolean>(`document.querySelector('#composer').hidden`)).toBe(true)
    // The whole document has its own message box under its conversation, not the comment box.
    await page.click('#tab-doc')
    expect(await page.evaluate<boolean>(shown('#panel-doc #chat'))).toBe(true)
    expect(await page.evaluate<boolean>(`!!document.querySelector('#panel-doc #composer')`)).toBe(
      false,
    )
    expect(errors).toEqual([])
    await context.close()
  })

  test('Esc on the comment box keeps the words and gives the focus back to what opened it', async () => {
    test.setTimeout(60_000)
    const { page, errors, context } = await open(1440)
    const focused = `(() => { const a = document.activeElement; return a.id || a.dataset.node || a.tagName })()`
    // Opened with c: the focus goes back to the selected item.
    await page.click('#left [data-node="op-backfill"]')
    await page.evaluate(`document.activeElement.blur()`)
    await page.keyboard.press('c')
    await page.fill('#composer textarea', 'half a thought')
    await page.keyboard.press('Escape')
    expect(await page.evaluate<boolean>(`document.querySelector('#composer').hidden`)).toBe(true)
    expect(await page.evaluate<string>(focused)).toBe('op-backfill')
    // Opened with its button: the focus goes back to the button, and the words are still there.
    await page.focus('#comment-here')
    await page.keyboard.press('Enter')
    expect(await page.evaluate<string>(`document.querySelector('#composer textarea').value`)).toBe(
      'half a thought',
    )
    await page.keyboard.press('Escape')
    expect(await page.evaluate<string>(focused)).toBe('comment-here')
    // Cancel clears the words and also gives the focus back.
    await page.click('#comment-here')
    await page.click('#composer .cancel')
    expect(await page.evaluate<string>(`document.querySelector('#composer textarea').value`)).toBe(
      '',
    )
    expect(await page.evaluate<string>(focused)).toBe('comment-here')
    expect(errors).toEqual([])
    await context.close()
  })

  test('every aria-controls and aria-labelledby names an element, and every landmark has a name', async () => {
    test.setTimeout(60_000)
    for (const width of [1440, 400]) {
      const { page, errors, context } = await open(width)
      const missing = await page.evaluate<
        string[]
      >(`[...document.querySelectorAll('[aria-controls], [aria-labelledby]')]
        .flatMap((e) => [e.getAttribute('aria-controls'), e.getAttribute('aria-labelledby')])
        .filter(Boolean).flatMap((v) => v.split(' ')).filter((id) => !document.getElementById(id))`)
      expect(missing).toEqual([])
      const unnamed = await page.evaluate<string[]>(
        `[...document.querySelectorAll('aside, nav')].filter((e) => !e.getAttribute('aria-label') && !e.getAttribute('aria-labelledby')).map((e) => e.className)`,
      )
      expect(unnamed).toEqual([])
      expect(errors).toEqual([])
      await context.close()
    }
  })

  test('Settings opens from the corner island and Esc gives the focus back to its fold-out', async () => {
    test.setTimeout(60_000)
    const { page, errors, context } = await open(1440)
    await pressIn(page, '#settings-btn')
    expect(await page.evaluate<boolean>(shown('#settings [role=dialog]'))).toBe(true)
    expect(await page.evaluate<boolean>(shown('#settings #theme'))).toBe(true)
    expect(await page.evaluate<boolean>(shown('#settings #export'))).toBe(true)
    await page.keyboard.press('Escape')
    expect(await page.evaluate<boolean>(shown('#settings [role=dialog]'))).toBe(false)
    expect(await page.evaluate<string>(`document.activeElement.id`)).toBe('corner-btn')
    expect(errors).toEqual([])
    await context.close()
  })
})
