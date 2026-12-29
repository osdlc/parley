/**
 * The conversation panel and the room around it, on small, short and resized windows: j and k
 * never open the panel over the item they go to, a form with text in it stays open through a
 * resize, Send stays in view on a short window, the how-to card scrolls with what it is in and is
 * never under the panel, the conversation's tabs keep to one row and are wide enough to press, and
 * the top buttons fit side by side on the narrowest phones.
 */
import { copyFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { type Browser, chromium, expect, type Page, test } from '@playwright/test'

import { startServer, type Server } from '../src/commands/serve.ts'
import { emptyAnswers } from '../src/lib/doc.ts'
import { cspSafe } from './csp-wait.ts'
import { BARS, openThread, SETTLED } from './panes.ts'

/** The design review with its how-to card closed, the same with the card due, and a flow with a diagram. */
const ID = 'orders-design-review'
const DUE = 'orders-card-due'
const FLOW = 'ship-order-flow'
const STEP = 'f-load'
const EXAMPLES = join(import.meta.dirname, '..', 'examples')

let browser: Browser
let base: string
let server: Server
let port = 0
test.beforeAll(async () => {
  browser = await chromium.launch()
  base = mkdtempSync(join(tmpdir(), 'parley-panel-room-'))
  const doc = JSON.parse(readFileSync(join(EXAMPLES, 'sql', `${ID}.json`), 'utf8')) as object
  writeFileSync(join(base, `${ID}.json`), JSON.stringify(doc))
  writeFileSync(join(base, `${DUE}.json`), JSON.stringify({ ...doc, id: DUE }))
  copyFileSync(join(EXAMPLES, 'code', `${FLOW}.json`), join(base, `${FLOW}.json`))
  const closed = { intro: '2026-10-20T10:00:00.000Z' }
  for (const id of [ID, FLOW])
    writeFileSync(
      join(base, `${id}.answers.json`),
      JSON.stringify({ ...emptyAnswers(id), settings: closed }),
    )
  server = startServer({ dir: base, port: 0 })
  port = await server.ready
})
test.afterAll(async () => {
  await browser?.close()
  await server?.close()
  rmSync(base, { recursive: true, force: true })
})
test.describe.configure({ timeout: 60_000 })

/** A new context, so nothing is stored: `init` sets what the browser keeps before the page runs. */
async function open(id: string, width: number, height = 844, init = ''): Promise<Page> {
  const context = await browser.newContext({ viewport: { width, height } })
  const page = cspSafe(await context.newPage()) as Page
  if (init) await page.addInitScript(init)
  await page.goto(`http://127.0.0.1:${port}/d/${id}`)
  await page.waitForFunction(
    `document.querySelector('#persist')?.textContent === 'saved to server'`,
  )
  return page
}
const settled = (page: Page) => page.waitForFunction(SETTLED)
const rightOpen = (page: Page) =>
  page.evaluate<boolean>(`document.body.classList.contains('right-open')`)
const box = (page: Page, sel: string) =>
  page.evaluate<{ top: number; bottom: number; left: number; right: number; height: number }>(
    `(() => { const r = document.querySelector(${JSON.stringify(sel)}).getBoundingClientRect(); return { top: r.top, bottom: r.bottom, left: r.left, right: r.right, height: r.height } })()`,
  )
/** Whether a press on the middle of `sel` reaches it, not something over it. */
const reachable = (page: Page, sel: string) =>
  page.evaluate<boolean>(
    `(() => { const e = document.querySelector(${JSON.stringify(sel)}), r = e.getBoundingClientRect(); const at = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return r.width > 0 && r.bottom <= innerHeight && !!at && e.contains(at) })()`,
  )
const SELECTED = '#left [data-node].on'
/**
 * The page's words in Verdana, which is about as wide as the sans font a Linux machine has (DejaVu
 * Sans). Set on the root's own style, which the page's CSP allows, as the page's script does.
 */
async function wideFont(page: Page): Promise<void> {
  await page.evaluate(
    `document.documentElement.style.setProperty('--sans', 'Verdana, sans-serif'); document.body.getBoundingClientRect()`,
  )
}

test.describe('j and k', () => {
  for (const [style, width] of [
    ['islands', 960],
    ['islands', 720],
    ['bars', 960],
    ['islands', 390],
  ] as const)
    test(`${style} at ${width} px: j and k move the selection and open no panel over it`, async () => {
      const page = await open(ID, width, 844, style === 'bars' ? BARS : '')
      for (const key of ['j', 'j', 'j', 'k']) await page.keyboard.press(key)
      await settled(page)
      expect(await rightOpen(page)).toBe(false)
      // The item is on the screen: its top shows.
      const at = await box(page, SELECTED)
      expect(at.top).toBeGreaterThanOrEqual(0)
      expect(at.top).toBeLessThan(844)
      await page.context().close()
    })

  for (const mode of ['rail', 'hover'])
    test(`${mode} at 1400 px: j opens no panel over the reading`, async () => {
      const page = await open(
        ID,
        1400,
        844,
        `localStorage.setItem('parley:pane:right:mode', '${mode}')`,
      )
      for (const key of ['j', 'j']) await page.keyboard.press(key)
      await settled(page)
      expect(await rightOpen(page)).toBe(false)
      expect((await box(page, SELECTED)).top).toBeGreaterThanOrEqual(0)
      await page.context().close()
    })

  test('a pinned conversation with room beside the reading still opens for j, and covers nothing', async () => {
    const page = await open(ID, 1400)
    await page.keyboard.press('j')
    await settled(page)
    expect(await rightOpen(page)).toBe(true)
    expect((await box(page, SELECTED)).right).toBeLessThanOrEqual((await box(page, '#conv')).left)
    await page.context().close()
  })

  test('at 720 px a conversation open over the reading drops to the lower half, and the item j goes to shows above it', async () => {
    const page = await open(ID, 720)
    await page.click('#talk')
    await settled(page)
    for (const key of ['j', 'j']) await page.keyboard.press(key)
    await settled(page)
    expect(await rightOpen(page)).toBe(true)
    expect(await page.evaluate<boolean>(`document.body.classList.contains('peek')`)).toBe(true)
    const at = await box(page, SELECTED)
    expect(at.top).toBeGreaterThanOrEqual(0)
    expect(at.top).toBeLessThan((await box(page, '#conv')).top)
    await page.context().close()
  })

  test('on a phone a step pressed in the expanded figure opens its callout, not the panel over it', async () => {
    const page = await open(FLOW, 390)
    await page.locator('.diagram-wrap .expand').first().click()
    await expect(page.locator('#lightbox')).toBeVisible()
    await page.locator(`#lightbox [data-select="${STEP}"]`).click()
    await expect(page.locator('#lightbox .node-pop')).toBeVisible()
    expect(await rightOpen(page)).toBe(false)
    await page.context().close()
  })

  for (const key of ['Enter', 'Space'])
    test(`on a phone ${key} on a step in the expanded figure goes into its callout, with no panel over it`, async () => {
      const page = await open(FLOW, 390)
      await page.locator('.diagram-wrap .expand').first().click()
      await expect(page.locator('#lightbox')).toBeVisible()
      await page.locator(`#lightbox [data-select="${STEP}"]`).focus()
      await page.keyboard.press(key)
      await expect(page.locator('#lightbox .node-pop')).toBeFocused()
      expect(await rightOpen(page)).toBe(false)
      await page.context().close()
    })
})

test.describe('a link to an item', () => {
  /** Whether anything flashed since the page loaded. */
  const FLASHES = `new MutationObserver((ms) => { if (ms.some((m) => m.target.classList && m.target.classList.contains('goto-flash'))) window.flashed = true }).observe(document, { attributes: true, attributeFilter: ['class'], subtree: true })`
  test('a page opened at an item flashes it; a reload of the same address brings it back with no flash', async () => {
    const context = await browser.newContext({ viewport: { width: 1280, height: 844 } })
    const page = cspSafe(await context.newPage()) as Page
    await page.addInitScript(FLASHES)
    const ready = `document.querySelector('#persist')?.textContent === 'saved to server'`
    await page.goto(`http://127.0.0.1:${port}/d/${ID}#orders`)
    await page.waitForFunction(ready)
    await page.waitForFunction(`window.flashed === true`)
    await page.reload()
    await page.waitForFunction(ready)
    await expect(page.locator(SELECTED)).toHaveAttribute('data-node', 'orders')
    const at = await box(page, SELECTED)
    expect(at.top).toBeGreaterThanOrEqual(0)
    expect(at.top).toBeLessThan(844)
    // Longer than the flash takes to start.
    await page.waitForTimeout(400)
    expect(await page.evaluate<boolean>(`window.flashed === true`)).toBe(false)
    await context.close()
  })

  test('at 390 px a page opened at an item shows it, with no panel over it', async () => {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 } })
    const page = cspSafe(await context.newPage()) as Page
    await page.goto(`http://127.0.0.1:${port}/d/${ID}#customers`)
    await page.waitForFunction(
      `document.querySelector('#persist')?.textContent === 'saved to server'`,
    )
    await expect(page.locator(SELECTED)).toHaveAttribute('data-node', 'customers')
    await settled(page)
    expect(await rightOpen(page)).toBe(false)
    const at = await box(page, SELECTED)
    expect(at.top).toBeGreaterThanOrEqual(0)
    expect(at.top).toBeLessThan(844)
    await context.close()
  })

  test('at 390 px a change of the address to an item shows it, with no panel over it', async () => {
    const page = await open(ID, 390)
    await page.evaluate(`location.hash = 'orders'`)
    await expect(page.locator(SELECTED)).toHaveAttribute('data-node', 'orders')
    await settled(page)
    expect(await rightOpen(page)).toBe(false)
    const at = await box(page, SELECTED)
    expect(at.top).toBeGreaterThanOrEqual(0)
    expect(at.top).toBeLessThan(844)
    await page.context().close()
  })
})

test('Bars: narrowing the window below 1101 px while typing a comment keeps the panel open and the focus in the box', async () => {
  const page = await open(ID, 1280, 844, BARS)
  await page.evaluate(`document.querySelector('#left [data-node="customers"]').click()`)
  await page.click('#comment-here')
  await page.keyboard.type('half the screen')
  // A window snapped to half a wide screen.
  await page.setViewportSize({ width: 960, height: 844 })
  await settled(page)
  expect(await rightOpen(page)).toBe(true)
  await expect(page.locator('#composer textarea')).toBeFocused()
  // The next keys go on into the box, not to the page's shortcuts.
  await page.keyboard.type(' jk')
  await expect(page.locator('#composer textarea')).toHaveValue('half the screen jk')
  await page.context().close()
})

test('Bars: a comment with words in it keeps the panel open through a resize, with the focus elsewhere', async () => {
  const page = await open(ID, 1280, 844, BARS)
  await page.evaluate(`document.querySelector('#left [data-node="customers"]').click()`)
  await page.click('#comment-here')
  await page.keyboard.type('half the screen')
  await page.evaluate(`document.activeElement.blur()`)
  await page.setViewportSize({ width: 960, height: 844 })
  await settled(page)
  expect(await rightOpen(page)).toBe(true)
  await expect(page.locator('#composer textarea')).toHaveValue('half the screen')
  await page.context().close()
})

test.describe('Send on a short window', () => {
  for (const [style, height] of [
    ['bars', 480],
    ['islands', 480],
    ['islands', 540],
  ] as const)
    test(`${style}, 1280 x ${height}: with the how-to card due, Send can be pressed and the card scrolls with the tab`, async () => {
      const page = await open(DUE, 1280, height, style === 'bars' ? BARS : '')
      await expect(page.locator('#intro')).toBeVisible()
      await page.evaluate(`document.querySelector('#left [data-node="customers"]').click()`)
      await page.evaluate(`document.querySelector('#tab-threads').click()`)
      await page.click('#comment-here')
      await settled(page)
      expect(await page.evaluate<boolean>(`!!document.querySelector('#conv .pane > #intro')`)).toBe(
        true,
      )
      expect(await reachable(page, '#composer [value="send"]')).toBe(true)
      await page.context().close()
    })

  test('390 x 400: the comment form keeps its buttons inside the panel', async () => {
    const page = await open(ID, 390, 400)
    await page.evaluate(`document.querySelector('#left [data-node="customers"]').click()`)
    await page.click('#talk')
    await page.click('#tab-threads')
    await page.click('#comment-here')
    await settled(page)
    const send = await box(page, '#composer [value="send"]')
    expect(send.bottom).toBeLessThanOrEqual((await box(page, '#conv')).bottom)
    expect(await reachable(page, '#composer [value="send"]')).toBe(true)
    await page.context().close()
  })
})

test.describe('the how-to card and the panel', () => {
  for (const [name, width, init] of [
    ['Islands at 900 px', 900, ''],
    ['Bars at 900 px', 900, BARS],
    ['Rail at 1400 px', 1400, `localStorage.setItem('parley:pane:right:mode', 'rail')`],
    ['Hover at 1400 px', 1400, `localStorage.setItem('parley:pane:right:mode', 'hover')`],
  ] as const)
    test(`${name}: opening the conversation does not cover the card or Got it`, async () => {
      const page = await open(DUE, width, 844, init)
      await expect(page.locator('#intro')).toBeVisible()
      await page.click('#talk')
      await settled(page)
      expect(await rightOpen(page)).toBe(true)
      await expect(page.locator('#intro')).toBeVisible()
      expect(await reachable(page, '#intro-close')).toBe(true)
      // Closed again, the card goes back over the reading.
      await page.keyboard.press(']')
      await settled(page)
      expect(await reachable(page, '#intro-close')).toBe(true)
      await page.context().close()
    })

  /** The top of an item in the middle of the reading, which the reader is looking at. A scroll keeps it to the nearest pixel. */
  const eye = async (page: Page) =>
    Math.round((await box(page, '#left [data-node="customers"]')).top)
  const scrolled = async (page: Page) => {
    await page.evaluate(`document.querySelector('#left').scrollTop = 400`)
    await settled(page)
    return eye(page)
  }
  for (const [name, width, init] of [
    ['Islands at 900 px', 900, ''],
    ['Rail at 1400 px', 1400, `localStorage.setItem('parley:pane:right:mode', 'rail')`],
  ] as const)
    test(`${name}: the reading does not move as the panel opens and closes with the card due`, async () => {
      const page = await open(DUE, width, 844, init)
      await expect(page.locator('#intro')).toBeVisible()
      const before = await scrolled(page)
      await page.click('#talk')
      await settled(page)
      expect(await rightOpen(page)).toBe(true)
      expect(Math.abs((await eye(page)) - before)).toBeLessThanOrEqual(1)
      await page.keyboard.press(']')
      await settled(page)
      expect(await rightOpen(page)).toBe(false)
      expect(Math.abs((await eye(page)) - before)).toBeLessThanOrEqual(1)
      await page.context().close()
    })

  test('Islands at 1280 px, pinned beside the reading: the reading does not move as the panel closes and opens with the card due', async () => {
    const page = await open(DUE, 1280)
    await expect(page.locator('#conv #intro')).toBeVisible()
    const before = await scrolled(page)
    for (const want of [false, true]) {
      await page.keyboard.press(']')
      await settled(page)
      expect(await rightOpen(page)).toBe(want)
      expect(Math.abs((await eye(page)) - before)).toBeLessThanOrEqual(1)
    }
    await page.context().close()
  })

  // Near the top the reading cannot scroll up as far as the card was high, so the words move up
  // as the panel opens; closing it puts them back where they were before it opened.
  test('Islands at 900 px, scrolled less than the card is high: opening and closing the panel leaves the words where they were', async () => {
    const page = await open(DUE, 900)
    await expect(page.locator('#intro')).toBeVisible()
    await page.evaluate(`document.querySelector('#left').scrollTop = 40`)
    await settled(page)
    const before = await eye(page)
    await page.click('#talk')
    await settled(page)
    await page.keyboard.press(']')
    await settled(page)
    expect(Math.abs((await eye(page)) - before)).toBeLessThanOrEqual(1)
    await page.context().close()
  })

  /** The top of the document's title. */
  const title = async (page: Page) => (await box(page, '#left .doc-title')).top
  test('Islands at 900 px, at the top of the reading: opening and closing the panel leaves the title where it was', async () => {
    const page = await open(DUE, 900)
    await expect(page.locator('#intro')).toBeVisible()
    const before = await title(page)
    await page.click('#talk')
    await settled(page)
    await page.keyboard.press(']')
    await settled(page)
    expect(Math.abs((await title(page)) - before)).toBeLessThanOrEqual(1)
    expect(await page.evaluate<number>(`document.querySelector('#left').scrollTop`)).toBe(0)
    await page.context().close()
  })

  test('Hover at 1400 px, at the top of the reading: a pointer pass over the conversation button leaves the title where it was', async () => {
    const page = await open(
      DUE,
      1400,
      844,
      `localStorage.setItem('parley:pane:right:mode', 'hover')`,
    )
    await expect(page.locator('#intro')).toBeVisible()
    await page.mouse.move(700, 600)
    await settled(page)
    const before = await title(page)
    await page.hover('#talk')
    await expect.poll(() => rightOpen(page)).toBe(true)
    await settled(page)
    await page.mouse.move(700, 600)
    await expect.poll(() => rightOpen(page)).toBe(false)
    await settled(page)
    expect(Math.abs((await title(page)) - before)).toBeLessThanOrEqual(1)
    expect(await page.evaluate<number>(`document.querySelector('#left').scrollTop`)).toBe(0)
    await page.context().close()
  })

  test('Hover at 1400 px: the reading does not move as the pointer passes over the conversation button', async () => {
    const page = await open(
      DUE,
      1400,
      844,
      `localStorage.setItem('parley:pane:right:mode', 'hover')`,
    )
    await expect(page.locator('#intro')).toBeVisible()
    await page.mouse.move(700, 600)
    const before = await scrolled(page)
    await page.hover('#talk')
    await expect.poll(() => rightOpen(page)).toBe(true)
    await settled(page)
    expect(Math.abs((await eye(page)) - before)).toBeLessThanOrEqual(1)
    await page.mouse.move(700, 600)
    await expect.poll(() => rightOpen(page)).toBe(false)
    await settled(page)
    expect(Math.abs((await eye(page)) - before)).toBeLessThanOrEqual(1)
    await page.context().close()
  })

  test('an open thread hides the card, and the list shows it again', async () => {
    const id = 'orders-card-thread'
    const doc = JSON.parse(readFileSync(join(base, `${DUE}.json`), 'utf8')) as object
    writeFileSync(join(base, `${id}.json`), JSON.stringify({ ...doc, id }))
    const at = '2026-10-20T10:00:00.000Z'
    const comment = { id: 'c1', node: 'customers', text: 'Why a table?', at, sent: at }
    writeFileSync(
      join(base, `${id}.answers.json`),
      JSON.stringify({ ...emptyAnswers(id), comments: [comment] }),
    )
    const page = await open(id, 1280)
    await openThread(page, 'c1')
    await expect(page.locator('.thread-on')).toBeVisible()
    await expect(page.locator('#intro')).toBeHidden()
    await page.click('#tab-threads')
    await expect(page.locator('#right > #intro')).toBeVisible()
    await page.context().close()
  })

  test('the card follows the tab the conversation shows', async () => {
    const page = await open(DUE, 1280)
    await expect(page.locator('#qpane > #intro')).toBeVisible()
    await page.click('#tab-threads')
    await expect(page.locator('#right > #intro')).toBeVisible()
    await page.click('#tab-doc')
    await expect(page.locator('#docpane > #intro')).toBeVisible()
    await page.context().close()
  })

  for (const [width, height] of [
    [390, 844],
    [320, 568],
  ] as const)
    test(`${width} x ${height}: the card scrolls away with the reading`, async () => {
      const page = await open(DUE, width, height)
      await expect(page.locator('#intro')).toBeVisible()
      await page.evaluate(`document.querySelector('#left').scrollBy(0, 600)`)
      expect((await box(page, '#intro')).bottom).toBeLessThanOrEqual(0)
      await page.context().close()
    })
})

test("a rewrite swapped in place keeps the card where it was, in the tab and at the head of a phone's reading", async () => {
  const doc = JSON.parse(readFileSync(join(base, `${DUE}.json`), 'utf8')) as object
  for (const [width, where] of [
    [1280, '#conv .pane > #intro'],
    [390, '#left > #intro'],
  ] as const) {
    const id = `orders-card-swap-${width}`
    writeFileSync(join(base, `${id}.json`), JSON.stringify({ ...doc, id }))
    const page = await open(id, width)
    await expect(page.locator(where)).toBeVisible()
    await page.evaluate(`window.kept = true`)
    writeFileSync(join(base, `${id}.json`), JSON.stringify({ ...doc, id, title: 'Rewritten' }))
    await expect(page.locator('h1')).toHaveText('Rewritten')
    expect(await page.evaluate<boolean>(`window.kept === true`)).toBe(true)
    await expect(page.locator(where)).toBeVisible()
    await page.context().close()
  }
})

test.describe('the conversation tabs', () => {
  test('Buttons set to Both: the three tabs keep to one row', async () => {
    const page = await open(ID, 1400, 844, `localStorage.setItem('parley:buttons', 'both')`)
    await page.click('#talk')
    await settled(page)
    const tops = await page.evaluate<number[]>(
      `[...document.querySelectorAll('.tabs [role="tab"]')].map((t) => Math.round(t.getBoundingClientRect().top))`,
    )
    expect(new Set(tops).size).toBe(1)
    expect((await box(page, '.conv-head')).height).toBeLessThan(64)
    await page.context().close()
  })

  /** The tabs' tops: one value when they keep to one row. */
  const tabRows = (page: Page) =>
    page.evaluate<number[]>(
      `[...new Set([...document.querySelectorAll('.tabs [role="tab"]')].map((t) => Math.round(t.getBoundingClientRect().top)))]`,
    )
  /** A copy of the design review with `n` threads on an item and `n` messages in the agent chat, so every tab has a count. */
  const withCounts = (n: number) => {
    const id = `orders-counts-${n}`
    const doc = JSON.parse(readFileSync(join(base, `${ID}.json`), 'utf8')) as object
    writeFileSync(join(base, `${id}.json`), JSON.stringify({ ...doc, id }))
    const at = '2026-10-20T10:00:00.000Z'
    const comments = Array.from({ length: n }, (_, i) => [
      { id: `t${i}`, node: 'customers', text: 'Why a table?', at, sent: at },
      { id: `m${i}`, node: id, text: 'One more thing.', at, sent: at },
    ]).flat()
    writeFileSync(
      join(base, `${id}.answers.json`),
      JSON.stringify({ ...emptyAnswers(id), comments, settings: { intro: at } }),
    )
    return id
  }
  for (const buttons of ['both', 'labels'])
    for (const n of [0, 1, 12])
      for (const wide of [false, true])
        test(`Buttons set to ${buttons}, ${n} threads, in Bars with the column at its narrowest${wide ? ', in a wide font' : ''}: the three tabs keep to one row`, async () => {
          const page = await open(
            n ? withCounts(n) : ID,
            1400,
            844,
            `${BARS}; localStorage.setItem('parley:buttons', '${buttons}'); localStorage.setItem('parley:pane:right:w', '300'); localStorage.setItem('parley:pane:right', '1')`,
          )
          if (wide) await wideFont(page)
          await expect(page.locator('#conv')).toBeVisible()
          expect(
            Math.round((await box(page, '#conv')).right - (await box(page, '#conv')).left),
          ).toBe(300)
          if (n) await expect(page.locator('#n-threads')).toHaveText(String(n))
          expect(await tabRows(page)).toHaveLength(1)
          expect((await box(page, '.conv-head')).height).toBeLessThan(64)
          // The count keeps its number in sight and its word for a screen reader.
          await expect(page.locator('#n-questions')).toHaveText('5 open')
          await page.context().close()
        })

  for (const buttons of ['both', 'labels'])
    for (const [width, n] of [
      [320, 0],
      [330, 0],
      [320, 1],
      [320, 12],
    ] as const)
      for (const wide of [false, true])
        test(`Buttons set to ${buttons}, ${n} threads, a ${width} px phone${wide ? ', in a wide font' : ''}: the three tabs keep to one row`, async () => {
          const page = await open(
            n ? withCounts(n) : ID,
            width,
            568,
            `localStorage.setItem('parley:buttons', '${buttons}')`,
          )
          if (wide) await wideFont(page)
          await page.click('#talk')
          await settled(page)
          if (n) await expect(page.locator('#n-threads')).toHaveText(String(n))
          expect(await tabRows(page)).toHaveLength(1)
          await page.context().close()
        })

  test('default icon buttons: every tab is at least 30 px wide', async () => {
    const page = await open(ID, 1400)
    await page.click('#talk')
    await settled(page)
    const widths = await page.evaluate<number[]>(
      `[...document.querySelectorAll('.tabs [role="tab"]')].map((t) => t.getBoundingClientRect().width)`,
    )
    expect(widths).toHaveLength(3)
    for (const w of widths) expect(w).toBeGreaterThanOrEqual(30)
    await page.context().close()
  })

  for (const width of [320, 330, 360, 370, 380, 400])
    test(`Buttons set to Both at ${width} px: the top buttons do not touch and stay on the screen, with 0, 12 and 123 threads, in a wide font too`, async () => {
      for (const n of [0, 12, 123])
        for (const style of ['', BARS])
          for (const wide of [false, true]) {
            const page = await open(
              n ? withCounts(n) : ID,
              width,
              568,
              `${style}; localStorage.setItem('parley:buttons', 'both')`,
            )
            if (wide) await wideFont(page)
            const out = await page.evaluate<{ clash: string[]; off: string[] }>(`(() => {
            const els = [...document.querySelectorAll('#thumb, #island-bar, #talk, #corner-btn')];
            const clash = [], off = [];
            for (const e of els) { const r = e.getBoundingClientRect(); if (r.top < 0 || r.left < 0 || r.right > innerWidth) off.push(e.id); }
            for (let i = 0; i < els.length; i++) for (let j = i + 1; j < els.length; j++) {
              const a = els[i].getBoundingClientRect(), b = els[j].getBoundingClientRect();
              if (a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom) clash.push(els[i].id + ' / ' + els[j].id);
            }
            return { clash, off };
          })()`)
            expect(
              out,
              `${width} ${style ? 'bars' : 'islands'} ${n} threads${wide ? ' wide' : ''}`,
            ).toEqual({ clash: [], off: [] })
            await page.context().close()
          }
    })
})
