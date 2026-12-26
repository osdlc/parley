/**
 * Where the side panels sit: the panel button and its menu, the same on the contents and on the
 * conversation, in Islands and in Bars. Pinned moves the reading over and stays; Rail leaves a
 * strip whose icons open the panel over the reading; Hover hides it behind its button. Each is kept
 * per browser and per panel, and a phone has none of them.
 */
import { copyFileSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { type Browser, chromium, expect, type Page, test } from '@playwright/test'

import { startServer, type Server } from '../src/commands/serve.ts'
import { emptyAnswers } from '../src/lib/doc.ts'
import { cspSafe } from './csp-wait.ts'
import { SETTLED } from './panes.ts'

const ID = 'orders-design-review'
type Panel = 'nav' | 'right'
type Mode = 'pinned' | 'rail' | 'hover'
const PANEL = { nav: '#nav-pane', right: '#conv' } as const
const BUTTON = { nav: '#thumb', right: '#talk' } as const
const STYLES = ['islands', 'bars'] as const
const SIDES: Panel[] = ['nav', 'right']

let browser: Browser
let base: string
let server: Server
let port = 0
test.beforeAll(async () => {
  browser = await chromium.launch()
  base = mkdtempSync(join(tmpdir(), 'parley-panels-'))
  copyFileSync(join(import.meta.dirname, `../examples/sql/${ID}.json`), join(base, `${ID}.json`))
  // The first-visit card is dismissed: it opens the conversation by itself.
  const answers = { ...emptyAnswers(ID), settings: { intro: '2026-10-20T10:00:00.000Z' } }
  writeFileSync(join(base, `${ID}.answers.json`), JSON.stringify(answers))
  server = startServer({ dir: base, port: 0 })
  port = await server.ready
})
test.afterAll(async () => {
  await browser?.close()
  await server?.close()
  rmSync(base, { recursive: true, force: true })
})
test.describe.configure({ timeout: 45_000 })

async function open(
  style: string,
  modes: Partial<Record<Panel, Mode>> = {},
  width = 1400,
): Promise<Page> {
  const context = await browser.newContext({ viewport: { width, height: 844 } })
  const page = cspSafe(await context.newPage()) as Page
  const set = [
    ['parley:style', style],
    ...Object.entries(modes).map(([k, m]) => [`parley:pane:${k}:mode`, m]),
  ]
  await page.addInitScript(
    `if (!sessionStorage.getItem('set')) { sessionStorage.setItem('set', '1'); for (const [k, v] of ${JSON.stringify(set)}) localStorage.setItem(k, v) }`,
  )
  await page.goto(`http://127.0.0.1:${port}/d/${ID}`)
  await page.waitForFunction(
    `document.querySelector('#persist')?.textContent === 'saved to server'`,
  )
  return page
}
const settled = (page: Page) => page.waitForFunction(SETTLED)
/** The reading's words: the left and right edge of its column. */
const words = (page: Page) =>
  page.evaluate<[number, number]>(
    `(() => { const r = document.querySelector('.left-inner').getBoundingClientRect(); return [Math.round(r.left), Math.round(r.right)] })()`,
  )
const isOpen = (page: Page, k: Panel) =>
  page.evaluate<boolean>(`document.body.classList.contains('${k}-open')`)
async function setOpen(page: Page, k: Panel, on: boolean) {
  if ((await isOpen(page, k)) !== on) await page.keyboard.press(k === 'nav' ? '[' : ']')
  await settled(page)
}
async function pick(page: Page, k: Panel, mode: Mode) {
  await setOpen(page, k, true)
  await page.locator(`${PANEL[k]} [data-panel-btn]`).click()
  await page.locator(`${PANEL[k]} [data-panel-mode="${mode}"]`).click()
  await page.mouse.move(700, 700)
  await settled(page)
}

for (const style of STYLES)
  for (const k of SIDES) {
    test(`${style}, ${k}: Pinned keeps the panel beside the reading, across a reload`, async () => {
      const page = await open(style, { nav: 'hover', right: 'hover' })
      await expect(page.locator(PANEL[k])).toBeHidden()
      await pick(page, k, 'pinned')
      await expect(page.locator(PANEL[k])).toBeVisible()
      const clear = async () => {
        const [left, right] = await words(page)
        const box = (await page.locator(PANEL[k]).boundingBox())!
        return k === 'nav' ? box.x + box.width <= left : right <= box.x
      }
      expect(await clear()).toBe(true)
      // A press in the reading does not close it, and it is there after a reload.
      await page.mouse.click(700, 820)
      await expect(page.locator(PANEL[k])).toBeVisible()
      await page.reload()
      await expect(page.locator(PANEL[k])).toBeVisible()
      await settled(page)
      expect(await clear()).toBe(true)
      // Closed by its key, it stays closed too.
      await setOpen(page, k, false)
      await page.reload()
      await expect(page.locator('#left h1, #left .doc-title').first()).toBeVisible()
      await expect(page.locator(PANEL[k])).toBeHidden()
      await page.context().close()
    })

    test(`${style}, ${k}: Rail leaves a strip clear of the words; an icon opens the panel over the reading`, async () => {
      const page = await open(style, { nav: 'hover', right: 'hover' })
      await pick(page, k, 'rail')
      const rail = page.locator(`[data-rail="${k}"]`)
      await expect(rail).toBeVisible()
      await expect(page.locator(PANEL[k])).toBeHidden()
      const box = (await rail.boundingBox())!
      const at = await words(page)
      expect(k === 'nav' ? box.x + box.width <= at[0] : at[1] <= box.x).toBe(true)
      expect(box.width).toBeLessThanOrEqual(44)
      // The pointer alone opens nothing; a press does, and moves no words.
      await rail.locator('button').last().hover()
      await page.waitForTimeout(400)
      await expect(page.locator(PANEL[k])).toBeHidden()
      await rail.locator('button').last().click()
      await expect(page.locator(PANEL[k])).toBeVisible()
      await settled(page)
      expect(await words(page)).toEqual(at)
      if (k === 'right') await expect(page.locator('#panel-doc')).toBeVisible()
      // It closes back to the strip.
      await page.mouse.click(700, 820)
      await expect(page.locator(PANEL[k])).toBeHidden()
      await expect(rail).toBeVisible()
      await page.reload()
      await expect(rail).toBeVisible()
      await page.context().close()
    })

    test(`${style}, ${k}: Hover opens the panel over the reading under the pointer or with the focus`, async () => {
      const page = await open(style, { nav: 'rail', right: 'rail' })
      await pick(page, k, 'hover')
      await expect(page.locator(PANEL[k])).toBeHidden()
      await expect(page.locator(`[data-rail="${k}"]`)).toBeHidden()
      const at = await words(page)
      await page.locator(BUTTON[k]).hover()
      await expect(page.locator(PANEL[k])).toBeVisible()
      expect(await words(page)).toEqual(at)
      await page.mouse.move(700, 820, { steps: 4 })
      await expect(page.locator(PANEL[k])).toBeHidden()
      // With the keyboard: the focus on the button opens it, and leaving closes it.
      await page.locator('#island-bar').focus()
      await page.keyboard.press(k === 'nav' ? 'Shift+Tab' : 'Tab')
      await expect(page.locator(BUTTON[k])).toBeFocused()
      await expect(page.locator(PANEL[k])).toBeVisible()
      await page.keyboard.press(k === 'nav' ? 'Tab' : 'Shift+Tab')
      await expect(page.locator(PANEL[k])).toBeHidden()
      await page.context().close()
    })
  }

test('the menu: arrow keys move, Esc closes it and nothing else, the mode in use is checked', async () => {
  const page = await open('islands')
  await setOpen(page, 'right', true)
  const btn = page.locator('#conv [data-panel-btn]')
  await btn.focus()
  await page.keyboard.press('Enter')
  const item = (name: string) => page.locator('#conv').getByRole('menuitemradio', { name })
  await expect(item('Pinned')).toBeFocused()
  await expect(item('Pinned')).toHaveAttribute('aria-checked', 'true')
  await page.keyboard.press('ArrowDown')
  await expect(item('Rail')).toBeFocused()
  await page.keyboard.press('ArrowUp')
  await page.keyboard.press('ArrowUp')
  await expect(item('Hover')).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(btn).toBeFocused()
  await expect(btn).toHaveAttribute('aria-expanded', 'false')
  await expect(page.locator('#conv')).toBeVisible()
  await page.context().close()
})

test('a mode the reader picked holds when the style changes; one not picked follows the style', async () => {
  const page = await open('islands')
  await pick(page, 'right', 'rail')
  await page.evaluate(`document.querySelector('#corner [data-style-choice="bars"]').click()`)
  await expect(page.locator('[data-rail="right"]')).toBeVisible()
  // The contents were not picked: Hover in Islands, a column in Bars.
  await expect(page.locator('#nav-pane')).toBeVisible()
  await page.evaluate(`document.querySelector('#corner [data-style-choice="islands"]').click()`)
  await expect(page.locator('#nav-pane')).toBeHidden()
  await expect(page.locator('[data-rail="right"]')).toBeVisible()
  await page.context().close()
})

test('a pointer that passes over a button does not close a panel the reader is typing in', async () => {
  const page = await open('islands', { right: 'hover' })
  await page.locator('#left [data-node="op-backfill"]').click()
  await expect(page.locator('#conv')).toBeHidden()
  await page.keyboard.press('c')
  await expect(page.locator('#composer textarea')).toBeFocused()
  await page.keyboard.type('Half a thought')
  await page.locator('#thumb').hover()
  await page.waitForTimeout(500)
  await expect(page.locator('#composer textarea')).toBeFocused()
  await expect(page.locator('#nav-pane')).toBeHidden()
  await page.context().close()
})

test('the rails count what is open, and the keys open a panel from its rail', async () => {
  const page = await open('bars', { nav: 'rail', right: 'rail' })
  await expect(page.locator('[data-rail="nav"] .nav-q')).toHaveText('5')
  await expect(page.locator('[data-rail="right"] [data-n="questions"]')).toHaveText('5')
  for (const [key, k] of [
    ['[', 'nav'],
    [']', 'right'],
  ] as const) {
    await page.keyboard.press(key)
    await expect(page.locator(PANEL[k])).toBeVisible()
    await page.keyboard.press(key)
    await expect(page.locator(PANEL[k])).toBeHidden()
  }
  await page.context().close()
})

test('with both panels pinned the reading keeps some room, and nothing of the chrome overlaps', async () => {
  for (const style of STYLES)
    for (const width of [1101, 1280]) {
      const page = await open(style, { nav: 'pinned', right: 'pinned' }, width)
      await setOpen(page, 'nav', true)
      await setOpen(page, 'right', true)
      const [left, right] = await words(page)
      expect(right - left, `${style} ${width}`).toBeGreaterThan(200)
      const over = await page.evaluate<string[]>(`(() => {
        const at = ['#thumb', '.top-title h1', '#island-bar', '#talk', '#corner-btn'].map((s) => [s, document.querySelector(s).getBoundingClientRect()]), out = []
        for (const [a, r] of at) for (const [b, o] of at) if (a < b && Math.min(r.right, o.right) - Math.max(r.left, o.left) > 1 && Math.min(r.bottom, o.bottom) - Math.max(r.top, o.top) > 1) out.push(a + ' over ' + b)
        return out
      })()`)
      expect(over, `${style} ${width}`).toEqual([])
      await page.context().close()
    }
})

test('a rail shows icons and counts, whatever the Buttons setting', async () => {
  const page = await open('islands', { nav: 'rail', right: 'rail' })
  for (const choice of ['labels', 'both', 'icons']) {
    await page.evaluate(
      `document.querySelector('#corner [data-buttons-choice="${choice}"]').click()`,
    )
    for (const b of await page.locator('.rail button').all()) {
      await expect(b.locator('.ic')).toBeVisible()
      expect((await b.locator('.w').first().boundingBox())!.width).toBeLessThanOrEqual(1)
      await expect(b).toHaveAttribute('title', /\w/)
    }
  }
  await page.context().close()
})

test('a rail stands clear of a banner over the reading', async () => {
  for (const style of STYLES) {
    const page = await open(style, { nav: 'rail', right: 'rail' })
    await page.evaluate(
      `(() => { const b = document.querySelector('#sb-banner'); b.textContent = 'A banner '.repeat(60); b.hidden = false })()`,
    )
    const [left, right, from, to] = await page.evaluate<number[]>(`(() => {
      const r = (s) => document.querySelector(s).getBoundingClientRect()
      return [r('[data-rail="nav"]').right, r('[data-rail="right"]').left, r('#sb-banner').left, r('#sb-banner').right]
    })()`)
    expect(from).toBeGreaterThanOrEqual(left!)
    expect(to).toBeLessThanOrEqual(right!)
    await page.context().close()
  }
})

test('a picked mode holds on the page when the browser stores nothing', async () => {
  const context = await browser.newContext({ viewport: { width: 1280, height: 844 } })
  const page = cspSafe(await context.newPage()) as Page
  await page.addInitScript(
    `Object.defineProperty(window, 'localStorage', { get() { throw new DOMException('no storage', 'SecurityError') } })`,
  )
  await page.goto(`http://127.0.0.1:${port}/d/${ID}`)
  await page.waitForFunction(
    `document.querySelector('#persist')?.textContent === 'saved to server'`,
  )
  await pick(page, 'right', 'rail')
  await expect(page.locator('[data-rail="right"]')).toBeVisible()
  await pick(page, 'right', 'hover')
  await expect(page.locator('[data-rail="right"]')).toBeHidden()
  await expect(page.locator(PANEL.right)).toBeHidden()
  await pick(page, 'nav', 'pinned')
  await expect(page.locator(PANEL.nav)).toBeVisible()
  await expect(page.locator('body')).toHaveClass(/nav-aside/)
  await context.close()
})

for (const style of STYLES)
  test(`${style}: Esc leaves a pinned conversation open, and closes one that lies over the reading`, async () => {
    for (const [width, mode, stays] of [
      [1400, 'pinned', true],
      [900, 'pinned', false],
      [1400, 'hover', false],
      [1400, 'rail', false],
      [390, 'pinned', false],
    ] as const) {
      const page = await open(style, { right: mode }, width)
      await setOpen(page, 'right', true)
      await page.keyboard.press('Escape')
      expect(await isOpen(page, 'right'), `${width} px, ${mode}`).toBe(stays)
      await page.context().close()
    }
  })

test('the reading moves over for a pinned conversation from 1000 px', async () => {
  for (const [width, moves] of [
    [999, false],
    [1000, true],
  ] as const) {
    const page = await open('islands', { right: 'pinned' }, width)
    await setOpen(page, 'right', true)
    expect(
      await page.evaluate(`document.body.classList.contains('right-aside')`),
      `${width} px`,
    ).toBe(moves)
    const box = (await page.locator(PANEL.right).boundingBox())!
    expect((await words(page))[1] <= box.x, `${width} px`).toBe(moves)
    await page.context().close()
  }
})

test('a phone keeps its sheets: no panel button and no rail, whatever is stored', async () => {
  const page = await open('islands', { nav: 'rail', right: 'hover' }, 390)
  await expect(page.locator('.rail:visible')).toHaveCount(0)
  for (const k of SIDES) {
    await page.locator(BUTTON[k]).click()
    await expect(page.locator(PANEL[k])).toBeVisible()
    await expect(page.locator(`${PANEL[k]} [data-panel-btn]`)).toBeHidden()
    await settled(page)
    expect((await page.locator(PANEL[k]).boundingBox())!.width).toBeGreaterThan(350)
    await page.locator(BUTTON[k]).click()
  }
  await page.context().close()
})
