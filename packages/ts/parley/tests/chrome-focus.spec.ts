/**
 * The chrome's rules that hold the page together: where the focus goes as a pane, a fold-out or a
 * sheet opens and closes, what one Esc does, how touch and hover differ, what a resize or a bad
 * stored value leaves. Each runs on a served page, where every control exists.
 */
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'

import { type Browser, chromium, expect, type Page, test } from '@playwright/test'

import { renderDoc } from '../src/lib/compose.ts'
import { emptyAnswers } from '../src/lib/doc.ts'
import { type Server, startServer } from '../src/server.ts'
import { cspSafe } from './csp-wait.ts'
import { BARS } from './panes.ts'

const DOC = 'orders-design-review'
const SENT = '2026-10-21T10:00:00.000Z'
const WAIT = { timeout: 45_000 }

let browser: Browser
let base: string
let server: Server
let port = 0

test.beforeAll(async () => {
  browser = await chromium.launch()
  base = mkdtempSync(join(tmpdir(), 'parley-chrome-focus-'))
  const dir = join(base, 'docs')
  mkdirSync(dir)
  copyFileSync(
    join(import.meta.dirname, '..', 'examples', 'sql', `${DOC}.json`),
    join(dir, `${DOC}.json`),
  )
  // The first-visit card is closed, so the conversation starts closed.
  writeFileSync(
    join(dir, `${DOC}.answers.json`),
    JSON.stringify({ ...emptyAnswers(DOC), settings: { intro: SENT } }),
  )
  // No answers yet: a first visit.
  writeFileSync(
    join(dir, 'first.json'),
    JSON.stringify({
      id: 'first',
      title: 'First visit',
      blocks: [{ id: 'p', type: 'prose', text: 'One line.' }],
      questions: [{ id: 'q', kind: 'text', prompt: 'Which?' }],
    }),
  )
  server = startServer({ dir, port: 0, root: base })
  port = await server.ready
})
test.afterAll(async () => {
  await server?.close()
  await browser?.close()
  rmSync(base, { recursive: true, force: true })
})

const open = async (opts: { init?: string; width?: number; touch?: boolean } = {}) => {
  const context = await browser.newContext({
    viewport: { width: opts.width ?? 1280, height: 900 },
    hasTouch: !!opts.touch,
  })
  const page = cspSafe(await context.newPage()) as Page
  if (opts.init) await page.addInitScript(opts.init)
  await page.goto(`http://127.0.0.1:${port}/d/${DOC}`)
  await page.waitForFunction(
    `document.querySelector('#persist').textContent === 'saved to server' && document.querySelector('#line .line-mark') && !document.querySelector('#me').hidden && !document.querySelector('#share').hidden`,
    undefined,
    WAIT,
  )
  return page
}
const has = (page: Page, cls: string) =>
  page.evaluate<boolean>(`document.body.classList.contains('${cls}')`)
const focused = (page: Page) => page.evaluate<string>(`document.activeElement.id`)
const focusIn = (page: Page, sel: string) =>
  page.evaluate<boolean>(`!!document.activeElement.closest('${sel}')`)
const shown = (page: Page, sel: string) => page.locator(sel).isVisible()
const selected = (page: Page) =>
  page.evaluate<number>(`document.querySelectorAll('#left [data-node].on').length`)

test.describe('a pane or a fold-out opened from the keyboard', () => {
  for (const [name, init] of [
    ['Islands', ''],
    ['Bars, floating', BARS],
  ] as const) {
    test(`takes the focus and gives it back: ${name}`, async () => {
      test.setTimeout(60_000)
      // Under 1000 px the conversation lies over the reading, so Esc closes it.
      const page = await open({ init, width: 990 })
      await page.focus('#thumb')
      await page.keyboard.press('Enter')
      expect(await focusIn(page, '#nav')).toBe(true)
      await page.keyboard.press('Escape')
      expect(await has(page, 'nav-open')).toBe(false)
      expect(await focused(page)).toBe('thumb')
      await page.focus('#talk')
      await page.keyboard.press(' ')
      // Questions to answer and no thread yet: it starts on the Questions tab.
      expect(await focused(page)).toBe('tab-questions')
      await page.keyboard.press('ArrowRight')
      expect(await focused(page)).toBe('tab-doc')
      await page.keyboard.press('Escape')
      expect(await has(page, 'right-open')).toBe(false)
      expect(await focused(page)).toBe('talk')
      // A fold-out sits right after its button: Tab enters it.
      for (const [button, more] of [
        ['#island-bar', '#island-more'],
        ['#corner-btn', '#corner-more'],
      ] as const) {
        await page.focus(button)
        await page.keyboard.press('Enter')
        await page.keyboard.press('Tab')
        expect(await focusIn(page, more), more).toBe(true)
        await page.keyboard.press('Escape')
        expect(await shown(page, more), more).toBe(false)
        expect(`#${await focused(page)}`).toBe(button)
      }
      await page.context().close()
    })
  }

  test('Esc gives the focus back from a pinned conversation, which stays open', async () => {
    test.setTimeout(60_000)
    const page = await open()
    await page.focus('#left [data-node="op-backfill"]')
    await page.keyboard.press(']')
    expect(await focusIn(page, '#conv')).toBe(true)
    await page.keyboard.press('Escape')
    expect(await page.evaluate<string>(`document.activeElement.dataset.node`)).toBe('op-backfill')
    expect(await has(page, 'right-open')).toBe(true)
    await page.context().close()
  })

  test('] from an item goes to the conversation, and ] again goes back to the item', async () => {
    test.setTimeout(60_000)
    const page = await open()
    await page.focus('#left [data-node="op-backfill"]')
    await page.keyboard.press(']')
    expect(await focused(page)).toBe('tab-questions')
    await page.keyboard.press(']')
    expect(await has(page, 'right-open')).toBe(false)
    expect(await page.evaluate<string>(`document.activeElement.dataset.node`)).toBe('op-backfill')
    // Opened with the mouse, it goes to its button.
    await page.click('#talk')
    await page.focus('#tab-threads')
    await page.keyboard.press(']')
    expect(await focused(page)).toBe('talk')
    await page.context().close()
  })

  test('a fold-out closes when Tab leaves it, so nothing it covers takes the focus', async () => {
    test.setTimeout(60_000)
    const page = await open()
    for (const [button, more] of [
      ['#island-bar', '#island-more'],
      ['#corner-btn', '#corner-more'],
    ] as const) {
      await page.focus(button)
      await page.keyboard.press('Enter')
      expect(await shown(page, more)).toBe(true)
      for (let i = 0; i < 40; i++) {
        await page.keyboard.press('Tab')
        if (!(await focusIn(page, more))) break
      }
      expect(await focusIn(page, more), more).toBe(false)
      expect(await shown(page, more), more).toBe(false)
    }
    await page.context().close()
  })
})

test.describe('Esc takes one step at a time', () => {
  test('the selection first, and a pinned conversation stays open', async () => {
    test.setTimeout(60_000)
    const page = await open()
    await page.click('#left [data-node="op-backfill"]')
    await page.waitForFunction(`document.body.classList.contains('right-open')`, undefined, WAIT)
    // Its details opened with it: Esc closes them, then clears the selection.
    for (let i = 0; i < 2 && (await selected(page)); i++) {
      await page.keyboard.press('Escape')
      expect(await has(page, 'right-open')).toBe(true)
    }
    expect(await selected(page)).toBe(0)
    await page.keyboard.press('Escape')
    expect(await has(page, 'right-open')).toBe(true)
    await page.context().close()
  })

  test('the meter’s legend and an open sheet take it alone', async () => {
    test.setTimeout(60_000)
    const page = await open()
    await page.click('#talk')
    await page.click('#left [data-node="op-backfill"]')
    const before = await selected(page)
    expect(before).toBeGreaterThan(0)
    await page.click('#island-bar')
    await page.click('#qbar-help')
    expect(await shown(page, '#qbar-legend')).toBe(true)
    await page.keyboard.press('Escape')
    expect(await shown(page, '#qbar-legend')).toBe(false)
    expect(await shown(page, '#island-more')).toBe(true)
    await page.click('#finish')
    await page.focus('#finish-cancel')
    await page.keyboard.press('Escape')
    expect(await shown(page, '#finish-sheet')).toBe(false)
    expect(await selected(page)).toBe(before)
    expect(await has(page, 'right-open')).toBe(true)
    await page.context().close()
  })
})

test.describe('a sheet gives the focus back to a control that shows', () => {
  for (const [name, button, more, sheet, close] of [
    ['Finish review', '#finish', '#island-bar', '#finish-sheet', '#finish-cancel'],
    ['your name', '#me', '#corner-btn', '#me-sheet', '#me-close'],
    ['Share', '#share', '#corner-btn', '#share-sheet', '#share-close'],
    ['Settings', '#settings-btn', '#corner-btn', '#settings', '#settings-close'],
  ] as const) {
    test(`${name}: by Esc, by its button and by the backdrop`, async () => {
      test.setTimeout(60_000)
      const page = await open()
      for (const how of ['Esc', 'button', 'backdrop']) {
        await page.focus(more)
        await page.keyboard.press('Enter')
        await page.focus(button)
        await page.keyboard.press('Enter')
        expect(await shown(page, sheet), how).toBe(true)
        expect(await focusIn(page, sheet), how).toBe(true)
        if (how === 'Esc') await page.keyboard.press('Escape')
        else if (how === 'button') await page.click(close)
        else await page.mouse.click(5, 890)
        expect(await shown(page, sheet), how).toBe(false)
        expect(`#${await focused(page)}`, how).toBe(more)
      }
      await page.context().close()
    })
  }

  test('the keys sheet, opened inside each fold-out', async () => {
    test.setTimeout(60_000)
    const page = await open()
    for (const [more, inside] of [
      ['#corner-btn', '#corner-more [data-style-choice="islands"]'],
      ['#island-bar', '#finish'],
    ] as const) {
      for (const how of ['button', 'backdrop']) {
        await page.focus(more)
        await page.keyboard.press('Enter')
        await page.focus(inside)
        await page.keyboard.press('?')
        expect(await shown(page, '#keys')).toBe(true)
        if (how === 'button') await page.click('#keys-close')
        else await page.mouse.click(5, 890)
        expect(await shown(page, '#keys')).toBe(false)
        expect(`#${await focused(page)}`, `${more} ${how}`).toBe(more)
      }
    }
    await page.context().close()
  })

  test('Export, opened from Settings: the focus goes into it, then back to the corner', async () => {
    test.setTimeout(60_000)
    const page = await open()
    await page.click('#corner-btn')
    await page.click('#settings-btn')
    await page.click('#export')
    expect(await shown(page, '#settings')).toBe(false)
    expect(await focused(page)).toBe('export-text')
    await page.click('#export-close')
    expect(await focused(page)).toBe('corner-btn')
    await page.context().close()
  })
})

test.describe('hover and touch', () => {
  for (const [button, open_] of [
    ['#thumb', '#nav-pane'],
    ['#island-bar', '#island-more'],
    ['#corner-btn', '#corner-more'],
  ] as const) {
    test(`${button}: after a press closed it, hover opens it and leaving closes it`, async () => {
      test.setTimeout(60_000)
      const page = await open()
      const hoverAndLeave = async () => {
        await page.mouse.move(640, 700)
        await page.hover(button)
        await page.waitForSelector(open_, { state: 'visible', ...WAIT })
        await page.mouse.move(640, 700)
        await page.waitForSelector(open_, { state: 'hidden', timeout: 5000 })
      }
      // Pressed twice: open, then closed, with the focus still on the button.
      await page.click(button)
      await page.click(button)
      expect(await shown(page, open_)).toBe(false)
      await hoverAndLeave()
      await page.focus(button)
      await page.keyboard.press('Enter')
      await page.keyboard.press('Escape')
      expect(`#${await focused(page)}`).toBe(button)
      await hoverAndLeave()
      await page.context().close()
    })

    test(`${button}: a tap opens and closes it, and a tap elsewhere closes it`, async () => {
      test.setTimeout(60_000)
      const page = await open({ touch: true })
      await page.tap(button)
      expect(await shown(page, open_)).toBe(true)
      await sleep(500)
      expect(await shown(page, open_)).toBe(true)
      await page.tap(button)
      expect(await shown(page, open_)).toBe(false)
      await page.tap(button)
      await page.touchscreen.tap(700, 860)
      await page.waitForSelector(open_, { state: 'hidden', ...WAIT })
      await page.context().close()
    })
  }

  test('a tap or a click on a line mark opens it once, however late its click event comes', async () => {
    test.setTimeout(60_000)
    for (const how of ['tap', 'mouse', 'late click']) {
      const page = await open({ width: 1000, touch: how === 'tap' })
      await page.evaluate(
        `(() => { window.scrolls = 0; const f = Element.prototype.scrollIntoView; Element.prototype.scrollIntoView = function (o) { if (this.closest('#left')) window.scrolls++; return f.call(this, o) } })()`,
      )
      const at = (await page.locator('.line-mark.q').first().boundingBox())!
      const [x, y] = [at.x + at.width / 2, at.y + at.height / 2]
      if (how === 'tap') await page.touchscreen.tap(x, y)
      else if (how === 'mouse') await page.mouse.click(x, y)
      // A finger's click event is a task of its own, some ms after its pointerup.
      else
        await page.evaluate(
          `(async () => { const m = document.querySelector('.line-mark.q'), o = { bubbles: true, cancelable: true, pointerId: 7, pointerType: 'touch', clientX: ${x}, clientY: ${y}, detail: 1 }; m.dispatchEvent(new PointerEvent('pointerdown', o)); m.dispatchEvent(new PointerEvent('pointerup', o)); await new Promise((r) => setTimeout(r, 30)); m.dispatchEvent(new MouseEvent('click', o)) })()`,
        )
      await page.waitForFunction(`document.body.classList.contains('right-open')`, undefined, WAIT)
      await sleep(300)
      expect(await page.evaluate<number>(`window.scrolls`), how).toBe(1)
      // With no pointer, as a screen reader presses it, the click alone opens it.
      await sleep(400)
      await page.evaluate(`document.querySelector('.line-mark.t, .line-mark.q').click()`)
      expect(await page.evaluate<number>(`window.scrolls`), how).toBe(2)
      await page.context().close()
    }
  })
})

test('on a first visit, a tab picked while the answers load stays picked', async () => {
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } })
  const page = cspSafe(await context.newPage())
  let release = () => {}
  const held = new Promise<void>((r) => (release = r))
  await page.route('**/a/*', async (route) => {
    await held
    await route.continue()
  })
  await page.goto(`http://127.0.0.1:${port}/d/first`)
  await expect(page.locator('#intro')).toHaveCount(1)
  await page.click('#talk')
  await page.click('#tab-questions')
  release()
  await expect(page.locator('#persist')).toHaveText('saved to server')
  await expect(page.locator('#tab-questions')).toHaveAttribute('aria-selected', 'true')
  await context.close()
})

test('down to a phone’s width with both floating panes open, only the conversation stays', async () => {
  test.setTimeout(60_000)
  const page = await open()
  await page.click('#talk')
  await page.click('#thumb')
  expect(await has(page, 'nav-open')).toBe(true)
  expect(await has(page, 'right-open')).toBe(true)
  await page.setViewportSize({ width: 390, height: 844 })
  await page.waitForFunction(`!document.body.classList.contains('nav-open')`, undefined, WAIT)
  expect(await has(page, 'right-open')).toBe(true)
  // The thumb still opens the contents, in place of the conversation.
  await page.click('#thumb')
  expect(await has(page, 'nav-open')).toBe(true)
  expect(await has(page, 'right-open')).toBe(false)
  await page.context().close()
})

test('the island keeps the focus on a question’s link while the page redraws', async () => {
  test.setTimeout(60_000)
  const page = await open()
  await page.focus('#island-bar')
  await page.keyboard.press('Enter')
  const second = page.locator('#island-open a').nth(1)
  await second.focus()
  const id = await second.getAttribute('data-go-question')
  const at = () => page.evaluate<string | undefined>(`document.activeElement.dataset.goQuestion`)
  // An answer to another question: the links are drawn again.
  const first = await page.locator('#island-open a').first().getAttribute('data-go-question')
  await page.evaluate(
    `document.querySelector('.question[data-question="${first}"] input[type="radio"]').click()`,
  )
  await page.waitForFunction(
    `!document.querySelector('#island-open [data-go-question="${first}"]')`,
    undefined,
    WAIT,
  )
  expect(await at()).toBe(id)
  // Its own answer: the next link takes the focus, and the island stays open.
  await page.evaluate(
    `document.querySelector('.question[data-question="${id}"] input[type="radio"]').click()`,
  )
  await page.waitForFunction(
    `!document.querySelector('#island-open [data-go-question="${id}"]')`,
    undefined,
    WAIT,
  )
  expect(await focusIn(page, '#island-open')).toBe(true)
  expect(await shown(page, '#island-more')).toBe(true)
  await page.context().close()
})

test('the name button is in the fold-out at a phone’s width', async () => {
  const page = await open({ width: 390 })
  await page.click('#corner-btn')
  expect(await shown(page, '#me')).toBe(true)
  await page.click('#me')
  expect(await shown(page, '#me-sheet')).toBe(true)
  await page.context().close()
})

test.describe('stored values', () => {
  test('one this page does not know falls back, before the first paint and after', async () => {
    const page = await open({
      init: `localStorage.setItem('parley:style', 'rail'); localStorage.setItem('parley:density', 'x"y'); localStorage.setItem('parley:pane:tab', 'gone')
        window.early = []; new MutationObserver((ms) => ms.forEach((m) => window.early.push(m.attributeName))).observe(document, { subtree: true, attributes: true, attributeFilter: ['data-style', 'data-density'] })`,
    })
    // Never set on the root, not even until the page's script runs.
    expect(await page.evaluate(`window.early`)).toEqual([])
    expect(await page.evaluate(`({ ...document.documentElement.dataset })`)).toEqual({})
    for (const sel of ['#style', '#corner-more [data-pref="style"]'])
      expect(await page.locator(`${sel} [aria-checked="true"]`).textContent()).toBe('Islands')
    expect(await has(page, 'right-float')).toBe(true)
    await page.context().close()
  })

  test('column widths are held to their limits, and the reading keeps room', async () => {
    test.setTimeout(60_000)
    const widths = (nav: string, right: string) =>
      `${BARS}; localStorage.setItem('parley:pane:nav:w', '${nav}'); localStorage.setItem('parley:pane:right:w', '${right}')`
    const width = async (page: Page, sel: string) => (await page.locator(sel).boundingBox())!.width
    for (const [nav, right, navIs, rightIs] of [
      ['9999', '9999', 480, 760],
      ['-50', '1', 180, 300],
      ['abc', '', 260, 400],
      ['Infinity', '1e9', 480, 760],
    ] as const) {
      const page = await open({ init: widths(nav, right), width: 1900 })
      expect(await width(page, '#nav-pane'), nav).toBe(navIs)
      expect(await width(page, '#conv'), right).toBe(rightIs)
      await page.context().close()
    }
    // Both as wide as a gutter allows, on a screen too narrow for that.
    const page = await open({ init: widths('480', '760'), width: 1200 })
    expect(await width(page, '.center')).toBeGreaterThanOrEqual(320)
    expect(await page.evaluate<number>(`document.documentElement.scrollWidth`)).toBe(1200)
    // The gutter tells and moves the width on screen, not the stored one.
    const gutter = page.locator('[data-gutter="right"]')
    const now = async () => Number(await gutter.getAttribute('aria-valuenow'))
    const at = await width(page, '#conv')
    expect(at).toBeLessThan(760)
    expect(await now()).toBe(Math.round(at))
    await gutter.press('ArrowRight')
    expect(await width(page, '#conv')).toBeCloseTo(at - 16, 0)
    expect(await now()).toBe(Math.round(at) - 16)
    const box = (await gutter.boundingBox())!
    await page.mouse.move(box.x + 3, 400)
    await page.mouse.down()
    await page.mouse.move(box.x + 43, 400, { steps: 4 })
    await page.mouse.up()
    expect(await width(page, '#conv')).toBeCloseTo(at - 56, 0)
    // At its limit a press changes nothing, and the gutter still tells what shows.
    for (let i = 0; i < 8; i++) await gutter.press('ArrowLeft')
    expect(await now()).toBe(Math.round(await width(page, '#conv')))
    await page.context().close()
  })
})

test('every mark stays on the line, however many share its end and however short it is', async () => {
  test.setTimeout(60_000)
  const file = join(base, 'marks.html')
  const questions = Array.from({ length: 24 }, (_, i) => ({
    id: `q${i}`,
    kind: 'text',
    prompt: `About the whole document, ${i + 1}?`,
  }))
  const doc = {
    id: 'marks',
    title: 'Marks',
    blocks: [{ id: 'p', type: 'prose', text: 'One line.' }],
    questions,
  }
  writeFileSync(file, renderDoc(doc as never, undefined, { static: true }))
  const context = await browser.newContext()
  const page = cspSafe(await context.newPage()) as Page
  for (const height of [844, 200, 150]) {
    await page.setViewportSize({ width: 1280, height })
    await page.goto(`file://${file}`)
    await page.waitForFunction(
      `document.querySelectorAll('.line-mark').length === 24`,
      undefined,
      WAIT,
    )
    const at = await page.evaluate<{ line: number[]; marks: number[] }>(
      `(() => { const l = document.querySelector('#line').getBoundingClientRect(); return { line: [l.top, l.bottom], marks: [...document.querySelectorAll('.line-mark')].map((m) => { const r = m.getBoundingClientRect(); return r.top + r.height / 2 }) } })()`,
    )
    expect(Math.min(...at.marks), `${height}`).toBeGreaterThanOrEqual(at.line[0]!)
    expect(Math.max(...at.marks), `${height}`).toBeLessThanOrEqual(at.line[1]! + 0.01)
    expect(
      at.marks.every((y, i) => !i || y > at.marks[i - 1]!),
      `${height}`,
    ).toBe(true)
  }
  await context.close()
})
