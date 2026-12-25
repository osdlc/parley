/**
 * Pinned panes and rails in a real browser: a rail opens its pane over the reading on hover after a
 * delay, on focus, and on a click that holds it open; leaving, Esc and a click elsewhere close it;
 * the choice is kept across a reload and set from the pane, Settings or the palette; what opens the
 * conversation opens its overlay; print and the 400 px layout ignore rails; axe passes in both
 * states. Runs under `@playwright/test`; a missing Chromium fails the run.
 */
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'

import { chromium, expect, test } from '@playwright/test'

import { renderDoc } from '../src/lib/compose.ts'
import { cspSafe } from './csp-wait.ts'

interface Page {
  goto(url: string): Promise<unknown>
  reload(): Promise<unknown>
  setViewportSize(size: { width: number; height: number }): Promise<void>
  click(selector: string): Promise<void>
  hover(selector: string): Promise<void>
  tap(selector: string): Promise<void>
  focus(selector: string): Promise<void>
  mouse: { move(x: number, y: number): Promise<void> }
  keyboard: { press(key: string): Promise<void>; type(text: string): Promise<void> }
  addInitScript(script: string): Promise<void>
  emulateMedia(opts: { media?: 'print' | 'screen'; colorScheme?: 'light' | 'dark' }): Promise<void>
  waitForFunction(fn: string, arg?: unknown, opts?: { timeout: number }): Promise<unknown>
  evaluate<T>(fn: string): Promise<T>
  close(): Promise<void>
}
interface Browser {
  newPage(opts?: { hasTouch?: boolean }): Promise<Page>
  close(): Promise<void>
}

let browser: Browser | undefined
let base: string
let file: string
const WAIT = { timeout: 45_000 }
const AXE = readFileSync(createRequire(import.meta.url).resolve('axe-core/axe.min.js'), 'utf8')
const RAILS = `localStorage.setItem('parley:pane:nav:mode', 'rail'); localStorage.setItem('parley:pane:right:mode', 'rail')`

test.beforeAll(async () => {
  browser = (await chromium.launch()) as unknown as Browser
  base = mkdtempSync(join(tmpdir(), 'parley-rails-'))
  file = join(base, 'page.html')
  const doc = join(import.meta.dirname, '..', 'examples', 'sql', 'orders-design-review.json')
  writeFileSync(file, renderDoc(JSON.parse(readFileSync(doc, 'utf8'))))
})
test.afterAll(async () => {
  await browser?.close()
  rmSync(base, { recursive: true, force: true })
})

/** A fresh browser profile on the static page; `init` runs before the page's own script. */
const open = async (init = '', width = 1440, hasTouch = false): Promise<Page> => {
  const page = cspSafe(await browser!.newPage({ hasTouch }))
  if (init) await page.addInitScript(init)
  await page.setViewportSize({ width, height: 900 })
  await page.goto(`file://${file}`)
  await page.waitForFunction(`document.querySelector('#settings-btn')`, undefined, WAIT)
  return page
}
const has = (page: Page, cls: string) =>
  page.evaluate<boolean>(`document.body.classList.contains('${cls}')`)
const attr = (page: Page, sel: string, name: string) =>
  page.evaluate<string | null>(`document.querySelector('${sel}').getAttribute('${name}')`)
const active = (page: Page) =>
  page.evaluate<string>(
    `(() => { const a = document.activeElement; return a.closest('#nav-pane') ? 'nav-pane' : a.closest('#conv') ? 'conv' : a.dataset.rail ? 'rail-' + a.dataset.rail : a.tagName })()`,
  )
const width = (page: Page, sel: string) =>
  page.evaluate<number>(`document.querySelector('${sel}').getBoundingClientRect().width`)
/** Logs, with times, each pointer enter and leave on the rail and each open and close of `k`. */
const watch = (page: Page, k: string) =>
  page.evaluate(`(() => {
    window.railLog = []; const t0 = performance.now(), r = document.querySelector('[data-rail="${k}"]');
    const at = (what) => window.railLog.push([what, performance.now() - t0]);
    r.addEventListener('pointerenter', () => at('enter')); r.addEventListener('pointerleave', () => at('leave'));
    let was = document.body.classList.contains('${k}-open');
    new MutationObserver(() => { const on = document.body.classList.contains('${k}-open'); if (on !== was) { was = on; at(on ? 'open' : 'close'); } }).observe(document.body, { attributes: true });
  })()`)
const log = (page: Page) => page.evaluate<[string, number][]>(`window.railLog`)
const time = (l: [string, number][], what: string) => l.find(([w]) => w === what)?.[1]

test.describe('pinned panes and rails', () => {
  test('pinned is the default and keeps today’s columns', async () => {
    const page = await open()
    expect(await has(page, 'nav-rail')).toBe(false)
    expect(await attr(page, '[data-pin="nav"]', 'aria-pressed')).toBe('true')
    expect(
      await page.evaluate<boolean>(
        `!document.querySelector('[data-rail="nav"]').getClientRects().length`,
      ),
    ).toBe(true)
    expect(await width(page, '#nav-pane')).toBe(260)
    // The contents pin button sits in a head row above the tree, which never scrolls under it.
    expect(
      await page.evaluate<boolean>(
        `document.querySelector('[data-pin="nav"]').getBoundingClientRect().bottom <= document.querySelector('#nav').getBoundingClientRect().top`,
      ),
    ).toBe(true)
    await page.close()
  })

  test('a rail gives the reading the space and is kept across a reload', async () => {
    test.setTimeout(60_000)
    const page = await open()
    const before = await width(page, '.center')
    await page.click('#settings-btn')
    await page.click('#nav-mode [data-mode="rail"]')
    await page.click('#right-mode [data-mode="rail"]')
    await page.click('#settings-close')
    expect(await has(page, 'nav-rail')).toBe(true)
    expect(await has(page, 'nav-open')).toBe(false)
    expect(await width(page, '[data-rail="nav"]')).toBe(40)
    expect(await width(page, '.center')).toBeGreaterThan(before + 500)
    await page.reload()
    await page.waitForFunction(`document.querySelector('#settings-btn')`, undefined, WAIT)
    expect(await has(page, 'nav-rail')).toBe(true)
    expect(await has(page, 'right-rail')).toBe(true)
    expect(await has(page, 'right-open')).toBe(false)
    expect(await attr(page, '#nav-mode [data-mode="rail"]', 'aria-checked')).toBe('true')
    expect(await attr(page, '[data-pin="right"]', 'aria-pressed')).toBe('false')
    // The open checkboxes are for pinned panes: with both as rails their row is hidden.
    expect(
      await page.evaluate<boolean>(
        `document.querySelector('[data-pane="nav"]').closest('.menu-row').hidden`,
      ),
    ).toBe(true)
    await page.close()
  })

  test('hover opens the pane after a delay and leaving closes it', async () => {
    test.setTimeout(60_000)
    const page = await open(RAILS)
    const centre = await page.evaluate<number>(
      `document.querySelector('.center').getBoundingClientRect().width`,
    )
    await watch(page, 'right')
    await page.hover('[data-rail="right"]')
    await page.waitForFunction(`document.body.classList.contains('right-open')`, undefined, WAIT)
    let l = await log(page)
    expect(time(l, 'open')! - time(l, 'enter')!).toBeGreaterThanOrEqual(200)
    expect(await attr(page, '[data-rail="right"]', 'aria-expanded')).toBe('true')
    // An overlay: the reading keeps its width.
    expect(await width(page, '.center')).toBe(centre)
    // Moving from the rail into the pane keeps it open.
    await page.hover('#conv .tabs')
    await sleep(600)
    expect(await has(page, 'right-open')).toBe(true)
    await page.mouse.move(600, 400)
    await page.waitForFunction(`!document.body.classList.contains('right-open')`, undefined, WAIT)
    l = await log(page)
    expect(time(l, 'close')! - l.filter(([w]) => w === 'leave').pop()![1]).toBeGreaterThanOrEqual(
      200,
    )
    await page.close()
  })

  test('leaving the rail before the delay opens nothing', async () => {
    test.setTimeout(60_000)
    const page = await open(RAILS)
    await watch(page, 'right')
    await page.hover('[data-rail="right"]')
    await page.mouse.move(600, 400)
    await sleep(700)
    const l = await log(page)
    // On a loaded machine the move can land after the delay; then the pane opened and closed.
    if (time(l, 'leave')! - time(l, 'enter')! < 200) expect(time(l, 'open')).toBeUndefined()
    expect(await has(page, 'right-open')).toBe(false)
    await page.close()
  })

  test('focus opens the rail; Enter moves into the pane; Esc closes it and returns the focus', async () => {
    test.setTimeout(60_000)
    const page = await open(RAILS)
    expect(await attr(page, '[data-rail="nav"]', 'aria-controls')).toBe('nav-pane')
    expect(
      await page.evaluate<string>(`document.querySelector('[data-rail="nav"]').textContent.trim()`),
    ).toBe('Contents')
    await page.focus('[data-rail="nav"]')
    expect(await has(page, 'nav-open')).toBe(true)
    await page.keyboard.press('Enter')
    expect(await active(page)).toBe('nav-pane')
    await page.keyboard.press('ArrowDown')
    expect(await active(page)).toBe('nav-pane')
    await page.keyboard.press('Escape')
    expect(await has(page, 'nav-open')).toBe(false)
    expect(await active(page)).toBe('rail-nav')
    expect(await attr(page, '[data-rail="nav"]', 'aria-expanded')).toBe('false')
    // Focus that leaves the rail and a pane it does not hold closes it.
    await page.focus('#settings-btn')
    await page.focus('[data-rail="right"]')
    expect(await has(page, 'right-open')).toBe(true)
    await page.focus('#settings-btn')
    expect(await has(page, 'right-open')).toBe(false)
    await page.close()
  })

  test('Esc closes a pane opened by hover', async () => {
    test.setTimeout(60_000)
    const page = await open(RAILS)
    await page.hover('[data-rail="nav"]')
    await page.waitForFunction(`document.body.classList.contains('nav-open')`, undefined, WAIT)
    await page.keyboard.press('Escape')
    expect(await has(page, 'nav-open')).toBe(false)
    await page.close()
  })

  // Focus on the rail must not hold a pane that hover opened: leaving closes it.
  test('after a click closes the pane, hover opens it and leaving closes it', async () => {
    test.setTimeout(60_000)
    const page = await open(RAILS)
    await page.click('[data-rail="right"]')
    await page.click('[data-rail="right"]')
    expect(await has(page, 'right-open')).toBe(false)
    expect(await active(page)).toBe('rail-right')
    await page.mouse.move(600, 400)
    await page.hover('[data-rail="right"]')
    await page.waitForFunction(`document.body.classList.contains('right-open')`, undefined, WAIT)
    await page.mouse.move(600, 400)
    await page.waitForFunction(`!document.body.classList.contains('right-open')`, undefined, {
      timeout: 3000,
    })
    await page.close()
  })

  test('after focus and Esc, hover opens the pane and leaving closes it', async () => {
    test.setTimeout(60_000)
    const page = await open(RAILS)
    await page.focus('[data-rail="nav"]')
    await page.keyboard.press('Escape')
    expect(await has(page, 'nav-open')).toBe(false)
    expect(await active(page)).toBe('rail-nav')
    await page.hover('[data-rail="nav"]')
    await page.waitForFunction(`document.body.classList.contains('nav-open')`, undefined, WAIT)
    await page.mouse.move(800, 400)
    await page.waitForFunction(`!document.body.classList.contains('nav-open')`, undefined, {
      timeout: 3000,
    })
    await page.close()
  })

  test('a click on the rail holds the pane open until a click elsewhere', async () => {
    test.setTimeout(60_000)
    const page = await open(RAILS)
    await page.click('[data-rail="right"]')
    expect(await active(page)).toBe('conv')
    await page.mouse.move(600, 400)
    await sleep(700)
    expect(await has(page, 'right-open')).toBe(true)
    // A second click on the rail closes it.
    await page.click('[data-rail="right"]')
    expect(await has(page, 'right-open')).toBe(false)
    await page.click('[data-rail="right"]')
    await page.click('.doc-title')
    await page.waitForFunction(`!document.body.classList.contains('right-open')`, undefined, WAIT)
    await page.close()
  })

  test('touch: a tap opens and closes the pane, and a tap elsewhere closes it', async () => {
    test.setTimeout(60_000)
    const page = await open(RAILS, 1440, true)
    await page.tap('[data-rail="right"]')
    expect(await has(page, 'right-open')).toBe(true)
    await sleep(700)
    expect(await has(page, 'right-open')).toBe(true)
    await page.tap('[data-rail="right"]')
    expect(await has(page, 'right-open')).toBe(false)
    await page.tap('[data-rail="nav"]')
    expect(await has(page, 'nav-open')).toBe(true)
    await page.tap('.doc-title')
    await page.waitForFunction(`!document.body.classList.contains('nav-open')`, undefined, WAIT)
    await page.close()
  })

  test('the pane’s pin button and the palette switch between pinned and rail', async () => {
    test.setTimeout(60_000)
    const page = await open()
    await page.click('[data-pin="right"]')
    expect(await has(page, 'right-rail')).toBe(true)
    expect(await has(page, 'right-open')).toBe(false)
    expect(await active(page)).toBe('rail-right')
    expect(await page.evaluate<string>(`localStorage.getItem('parley:pane:right:mode')`)).toBe(
      'rail',
    )
    // Settings hides the rail pane's open checkbox and keeps the pinned one's.
    expect(
      await page.evaluate<boolean[]>(
        `['nav', 'right'].map((k) => document.querySelector('[data-pane="' + k + '"]').parentElement.hidden)`,
      ),
    ).toEqual([false, true])
    for (const [command, cls, on] of [
      ['Contents: rail', 'nav-rail', true],
      ['Conversation: pin', 'right-rail', false],
    ] as const) {
      await page.focus('#settings-btn')
      await page.keyboard.press('ControlOrMeta+k')
      await page.keyboard.type(command)
      expect(
        await page.evaluate<string[]>(
          `Array.from(document.querySelectorAll('#palette-list [role=option]'), (o) => o.textContent)`,
        ),
      ).toEqual([expect.stringContaining(command)])
      await page.keyboard.press('Enter')
      expect(await has(page, cls)).toBe(on)
    }
    // Pinned again, the conversation is open as a column.
    expect(await has(page, 'right-open')).toBe(true)
    expect(await width(page, '#conv')).toBe(400)
    await page.close()
  })

  test('m, c, ] and the toggle open the conversation overlay; selecting an item does too', async () => {
    test.setTimeout(90_000)
    const page = await open(RAILS)
    // m: the whole document's conversation, focus in its box.
    await page.click('.doc-title')
    await page.keyboard.press('m')
    expect(await has(page, 'right-open')).toBe(true)
    expect(
      await page.evaluate<string>(`document.activeElement.closest('#chat') ? 'chat' : ''`),
    ).toBe('chat')
    await page.keyboard.press('Escape')
    expect(await has(page, 'right-open')).toBe(false)
    expect(await active(page)).toBe('rail-right')
    // Selecting an item opens the conversation, as it does in pinned mode.
    await page.click('#left [data-node="orders"]')
    expect(await has(page, 'right-open')).toBe(true)
    await page.keyboard.press('Escape')
    expect(await has(page, 'right-open')).toBe(false)
    // c: the comment box opens in the overlay.
    await page.keyboard.press('c')
    expect(await has(page, 'right-open')).toBe(true)
    await page.keyboard.type('Why a flag?')
    await page.click('#composer button[value="send"]')
    expect(await page.evaluate<string>(`document.querySelector('#r-threads').textContent`)).toBe(
      '1',
    )
    expect(await attr(page, '#r-threads', 'aria-label')).toBe('1 thread')
    await page.click('[data-rail="right"]')
    expect(await has(page, 'right-open')).toBe(false)
    // An item with threads, and j, open it too.
    await page.click('#left [data-node="orders"]')
    expect(await has(page, 'right-open')).toBe(true)
    await page.keyboard.press('Escape')
    expect(await has(page, 'right-open')).toBe(false)
    await page.keyboard.press('j')
    expect(await has(page, 'right-open')).toBe(true)
    await page.keyboard.press('Escape')
    expect(await has(page, 'right-open')).toBe(false)
    // ] and the top-bar toggle open and close it, as they do a pinned pane.
    await page.keyboard.press(']')
    expect(await has(page, 'right-open')).toBe(true)
    await page.keyboard.press(']')
    expect(await has(page, 'right-open')).toBe(false)
    await page.click('[data-toggle="right"]')
    expect(await has(page, 'right-open')).toBe(true)
    await page.close()
  })

  test('choosing an item in the contents overlay closes it', async () => {
    test.setTimeout(60_000)
    const page = await open(RAILS)
    await page.click('[data-rail="nav"]')
    await page.click('#nav [data-node="orders"]')
    expect(await has(page, 'nav-open')).toBe(false)
    await page.close()
  })

  test('print ignores rails', async () => {
    test.setTimeout(60_000)
    const pinned = await open()
    await pinned.emulateMedia({ media: 'print' })
    const railed = await open(RAILS)
    await railed.emulateMedia({ media: 'print' })
    for (const page of [pinned, railed])
      expect(
        await page.evaluate<boolean>(
          `[...document.querySelectorAll('.rail, .pin-btn, .nav-pane')].every((e) => !e.getClientRects().length)`,
        ),
      ).toBe(true)
    expect(await width(railed, '.left')).toBe(await width(pinned, '.left'))
    await pinned.close()
    await railed.close()
  })

  for (const w of [400, 900]) {
    test(`at ${w} px a stored rail changes nothing`, async () => {
      test.setTimeout(60_000)
      const shape = `JSON.stringify(['.top', '.center', '.left', '.tabbar', '[data-rail="nav"]', '[data-rail="right"]', '.pin-btn'].map((s) => { const r = document.querySelector(s).getBoundingClientRect(); return [s, r.x, r.y, r.width, r.height] }))`
      const pinned = await open('', w)
      const railed = await open(RAILS, w)
      expect(await railed.evaluate<string>(shape)).toBe(await pinned.evaluate<string>(shape))
      // The panes still float over the reading, one at a time.
      await railed.click(w < 760 ? '[data-view="threads"]' : '[data-toggle="right"]')
      expect(await has(railed, 'right-open')).toBe(true)
      expect(await width(railed, '.center')).toBe(await width(pinned, '.center'))
      await pinned.close()
      await railed.close()
    })
  }

  for (const scheme of ['light', 'dark'] as const) {
    test(`no serious or critical axe issue with rails closed and open, ${scheme}`, async () => {
      test.setTimeout(90_000)
      const page = await open(RAILS)
      await page.emulateMedia({ colorScheme: scheme })
      await page.evaluate(AXE)
      const audit = () =>
        page.evaluate<string[]>(
          `axe.run(document, { runOnly: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'best-practice'], resultTypes: ['violations'] }).then((r) => r.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical').map((v) => v.id + ': ' + v.nodes.map((n) => n.target.join(' ')).join(', ')))`,
        )
      expect(await audit()).toEqual([])
      await page.click('[data-rail="right"]')
      await page.focus('[data-rail="nav"]')
      await sleep(300)
      expect(await audit()).toEqual([])
      await page.close()
    })
  }
})
