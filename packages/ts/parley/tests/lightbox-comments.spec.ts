/**
 * Comments on an expanded figure, in a real browser. The reader expands a diagram, picks a step in
 * the expanded view, and the comment panel opens beside it (on top of it on a narrow screen). They
 * can write and send a comment there, and closing the figure leaves the panel on the same thread
 * and puts focus back on the expand button. With PARLEY_SHOTS=<folder> it also writes screenshots;
 * PARLEY_SHOTS_TAG=before names the pre-fix shots. Runs under `@playwright/test`; a missing
 * Chromium fails the run.
 */
import { copyFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'

import { chromium, expect, test, type Browser, type Page } from '@playwright/test'

import { startServer, type Server } from '../src/commands/serve.ts'
import type { Answers } from '../src/lib/doc.ts'
import { cspSafe } from './csp-wait.ts'
import { showConversation } from './panes.ts'

const DOC = join(import.meta.dirname, '../examples/code/ship-order-flow.json')
const STEP = 'f-load'
const OTHER = 'f-guard'

test.describe('comments on an expanded figure', () => {
  let base: string
  let server: Server
  let port: number
  let browser: Browser

  test.beforeAll(async () => {
    browser = await chromium.launch()
    base = mkdtempSync(join(tmpdir(), 'parley-lb-comments-'))
    copyFileSync(DOC, join(base, 'ship-order-flow.json'))
    const px =
      'data:image/svg+xml,%3Csvg xmlns=%22http://www.w3.org/2000/svg%22 width=%22200%22 height=%22100%22%3E%3Crect width=%22200%22 height=%22100%22 fill=%22%23888%22/%3E%3C/svg%3E'
    writeFileSync(
      join(base, 'with-image.json'),
      JSON.stringify({
        id: 'with-image',
        title: 'Image',
        created: '2026-10-21',
        blocks: [{ type: 'figure', id: 'shot', src: px, alt: 'a grey box' }],
      }),
    )
    server = startServer({ dir: base, port: 0 })
    port = await server.ready
  })
  test.afterAll(async () => {
    test.setTimeout(60_000)
    await browser?.close()
    await server?.close()
    rmSync(base, { recursive: true, force: true })
  })

  const open = async (width: number, height = 900): Promise<Page> => {
    const page = cspSafe(await browser.newPage({ viewport: { width, height } }))
    await page.goto(`http://127.0.0.1:${port}/d/ship-order-flow`)
    await page.waitForFunction(`document.querySelector('.diagram-wrap .expand')`)
    await page.waitForFunction(
      `document.querySelector('#persist')?.textContent === 'saved to server'`,
    )
    return page
  }
  const expand = async (page: Page) => {
    await page.locator('.diagram-wrap').first().hover()
    await page.locator('.diagram-wrap .expand').first().click()
    await expect(page.locator('#lightbox')).toBeVisible()
  }
  const step = (page: Page, id: string) => page.locator(`#lightbox [data-select="${id}"]`)
  const answers = (): Answers => {
    try {
      return JSON.parse(readFileSync(join(base, 'ship-order-flow.answers.json'), 'utf8')) as Answers
    } catch {
      return { comments: [] } as unknown as Answers
    }
  }

  test('a step in the expanded view opens its comments beside the figure', async () => {
    const page = await open(1280)
    await showConversation(page, false)
    expect(await page.evaluate<boolean>(`document.body.classList.contains('right-open')`)).toBe(
      false,
    )
    await expand(page)
    await step(page, STEP).click()
    await expect(page.locator('body')).toHaveClass(/right-open/)
    const seen = await page.evaluate<{
      overlayRight: number
      paneLeft: number
      hit: boolean
      section: boolean
    }>(`(() => {
      const r = document.querySelector('#right').getBoundingClientRect()
      const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)
      return {
        overlayRight: document.querySelector('#lightbox').getBoundingClientRect().right,
        paneLeft: r.left,
        hit: !!hit && !!hit.closest('#right'),
        section: !!document.querySelector('#node-${STEP}')?.getBoundingClientRect().height,
      }
    })()`)
    expect(seen.hit).toBe(true)
    expect(seen.section).toBe(true)
    expect(Math.round(seen.overlayRight)).toBe(Math.round(seen.paneLeft))
    // The step's detail opens at the step, and the panel holds no copy of it.
    const detail = page.locator('#lightbox .node-pop')
    await expect(detail).toBeVisible()
    await expect(detail).toContainText('One primary-key read.')
    await expect(detail).toContainText('db.orders.get(orderId)')
    await expect(detail.locator('a', { hasText: 'mark-shipped.ts' })).toBeVisible()
    await expect(page.locator('#right')).not.toContainText('One primary-key read.')
    // Another step takes it over, and closing the figure moves it to that step in the reading.
    await page.keyboard.press('Escape')
    await expect(detail).toHaveCount(0)
    await step(page, 'f-notfound').click()
    await expect(detail).toHaveCount(1)
    await page.click('#lightbox > .x-btn')
    await expect(page.locator('#lightbox')).toBeHidden()
    await expect(page.locator('#left .node-pop')).toHaveCount(1)
    await expect(page.locator('#left svg [data-node="f-notfound"]')).toHaveAttribute(
      'aria-expanded',
      'true',
    )
    await page.close()
  })

  test('the reader writes and sends a comment from the expanded view; Escape leaves the panel on it', async () => {
    const page = await open(1280)
    await expand(page)
    await step(page, STEP).click()
    await page.locator(`#comment-here`).click()
    await page.locator(`#composer textarea`).fill('from the expanded view')
    await page.locator(`#composer button[value="send"]`).click()
    for (const end = Date.now() + 10_000; Date.now() < end; await sleep(100))
      if (answers().comments.some((c) => c.text === 'from the expanded view')) break
    const mine = answers().comments.find((c) => c.text === 'from the expanded view')
    expect(mine?.node).toBe(STEP)
    expect(mine?.sent).toBeDefined()
    // The first Escape closes the step's callout, the second the figure.
    await page.keyboard.press('Escape')
    await expect(page.locator('#lightbox')).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(page.locator('#lightbox')).toBeHidden()
    await expect(page.locator('body')).toHaveClass(/right-open/)
    expect(
      await page.evaluate<boolean>(
        `document.querySelector('#node-${STEP}').classList.contains('on')`,
      ),
    ).toBe(true)
    expect(
      await page.evaluate<boolean>(`document.activeElement.classList.contains('expand')`),
    ).toBe(true)
    await page.close()
  })

  test('the step in the expanded copy shows as selected, and the mark moves', async () => {
    const page = await open(1280)
    await expand(page)
    await step(page, STEP).click()
    const marked = () =>
      page.evaluate<string[]>(
        `[...document.querySelectorAll('#lightbox [data-select].on')].map((e) => e.dataset.select)`,
      )
    expect(await marked()).toEqual([STEP])
    // The callout lies over the steps under its own; closed, they are free to pick.
    await page.keyboard.press('Escape')
    await step(page, OTHER).click()
    expect(await marked()).toEqual([OTHER])
    // A copy opened while a step is selected shows that step, and only that one.
    await page.click('#lightbox > .x-btn')
    await expand(page)
    expect(await marked()).toEqual([OTHER])
    // The page never sees the copy's steps as nodes.
    expect(
      await page.evaluate<number>(`document.querySelectorAll('#lightbox [data-node]').length`),
    ).toBe(0)
    await page.close()
  })

  test('keyboard: Tab to a step, Enter goes into its callout and Escape comes back, Tab leaves for the panel, j k n p do nothing', async () => {
    const page = await open(1280)
    await expand(page)
    const focusStep = async (id: string) => {
      await step(page, id).focus()
      await page.keyboard.press('Enter')
    }
    await focusStep(STEP)
    await expect(page.locator('body')).toHaveClass(/right-open/)
    await expect(page.locator('#lightbox .node-pop')).toBeFocused()
    // The callout's own controls are in the figure's Tab order.
    await page.keyboard.press('Tab')
    await expect(page.locator('[data-pop-close]')).toBeFocused()
    await page.keyboard.press('Escape')
    await expect(step(page, STEP)).toBeFocused()
    const state = () =>
      page.evaluate<string>(
        `document.querySelector('#lightbox [data-select].on')?.dataset.select + '|' + document.activeElement.dataset.select`,
      )
    const before = await state()
    for (const k of ['j', 'k', 'n', 'p']) await page.keyboard.press(k)
    expect(await state()).toBe(before)
    // Tab from the last item goes to the item's line in the panel and its buttons; Shift+Tab comes back.
    const last = await page.evaluate<string>(
      `(() => { const s = [...document.querySelectorAll('#lightbox [data-select][tabindex]')]; return s[s.length - 1].dataset.select })()`,
    )
    await step(page, last).focus()
    await page.keyboard.press('Tab')
    await expect(page.locator('#here')).toBeFocused()
    await page.keyboard.press('Tab')
    await expect(page.locator('#show-here')).toBeFocused()
    await page.keyboard.press('Shift+Tab')
    await expect(page.locator('#here')).toBeFocused()
    await page.keyboard.press('Shift+Tab')
    await expect(step(page, last)).toBeFocused()
    // Another tab has no line for it: Tab still leaves the last item.
    await page.click('#tab-doc')
    await step(page, last).focus()
    await page.keyboard.press('Tab')
    await expect(step(page, last)).not.toBeFocused()
    await page.close()
  })

  test('the backdrop reaches the right edge, with the line on top of it', async () => {
    const page = await open(1280)
    await showConversation(page, false)
    await expand(page)
    const seen = await page.evaluate<{ right: number; onLine: boolean; close: boolean }>(`(() => {
      const l = document.querySelector('#line').getBoundingClientRect(), x = document.querySelector('#lightbox > .x-btn').getBoundingClientRect()
      const hit = document.elementFromPoint(l.left + l.width / 2, l.top + l.height / 2)
      return { right: document.querySelector('#lightbox').getBoundingClientRect().right, onLine: !!hit && !!hit.closest('#line'), close: x.right <= l.left }
    })()`)
    expect(seen.right).toBe(1280)
    expect(seen.onLine).toBe(true)
    // The close button and the figure keep clear of the line.
    expect(seen.close).toBe(true)
    await page.close()
  })

  test('narrow screen: the overlay takes the whole width, the line is hidden, a step opens its callout, and Comment opens the panel on top of it', async () => {
    const page = await open(700)
    await expand(page)
    expect(
      await page.evaluate<number>(
        `document.querySelector('#lightbox').getBoundingClientRect().right`,
      ),
    ).toBe(700)
    await expect(page.locator('#line')).toBeHidden()
    // The panel would cover the figure: the step's detail opens in its callout instead.
    await step(page, STEP).click()
    await expect(page.locator('#lightbox .node-pop')).toBeVisible()
    await expect(page.locator('body')).not.toHaveClass(/right-open/)
    await page.locator('#lightbox .node-pop [data-comment-on]').click()
    await expect(page.locator('body')).toHaveClass(/right-open/)
    const seen = await page.evaluate<{ right: number; hit: boolean }>(`(() => {
      const r = document.querySelector('#right').getBoundingClientRect()
      const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)
      return { right: document.querySelector('#lightbox').getBoundingClientRect().right, hit: !!hit && !!hit.closest('#right') }
    })()`)
    expect(seen.right).toBe(700)
    expect(seen.hit).toBe(true)
    // The close button sits above the panel, so the figure can still be closed by touch.
    expect(
      await page.evaluate<boolean>(
        `(() => { const r = document.querySelector('#lightbox > .x-btn').getBoundingClientRect(); return document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2) === document.querySelector('#lightbox > .x-btn') })()`,
      ),
    ).toBe(true)
    await page.close()
  })

  test('the figure ends at the conversation column when the screen holds it under its stored width', async () => {
    const page = cspSafe(await browser.newPage({ viewport: { width: 1200, height: 900 } }))
    await page.addInitScript(
      `localStorage.setItem('parley:style', 'bars'); localStorage.setItem('parley:pane:nav:w', '480'); localStorage.setItem('parley:pane:right:w', '760'); localStorage.setItem('parley:pane:right', '1')`,
    )
    await page.goto(`http://127.0.0.1:${port}/d/ship-order-flow`)
    await expect(page.locator('#persist')).toHaveText('saved to server')
    await expect(page.locator('#conv')).toBeVisible()
    await expand(page)
    const gap = () =>
      page.evaluate<number>(
        `Math.abs(document.querySelector('#conv').getBoundingClientRect().left - document.querySelector('#lightbox').getBoundingClientRect().right)`,
      )
    // They meet, and still do in the frame after the window changes.
    for (const width of [1200, 1500, 1120]) {
      await page.setViewportSize({ width, height: 900 })
      await expect.poll(gap, { message: `${width}` }).toBeLessThanOrEqual(1)
    }
    await page.close()
  })

  test('Escape with focus in the panel leaves the figure open; elsewhere it closes it', async () => {
    const page = await open(1280)
    await expand(page)
    await step(page, STEP).click()
    await page.locator(`#comment-here`).click()
    await page.locator(`#composer textarea`).fill('draft')
    await page.keyboard.press('Escape')
    await expect(page.locator('#lightbox')).toBeVisible()
    expect(await page.locator(`#composer textarea`).inputValue()).toBe('draft')
    await step(page, STEP).focus()
    await page.keyboard.press('Escape')
    await expect(page.locator('#lightbox .node-pop')).toHaveCount(0)
    await page.keyboard.press('Escape')
    await expect(page.locator('#lightbox')).toBeHidden()
    await page.close()
  })

  test('Escape with focus on a panel button leaves the figure, the selection and the marks alone', async () => {
    const page = await open(1280)
    await expand(page)
    await step(page, STEP).click()
    await page.locator('#comment-here').focus()
    await page.keyboard.press('Escape')
    await expect(page.locator('#lightbox')).toBeVisible()
    await expect(step(page, STEP)).toHaveClass(/\bon\b/)
    await expect(page.locator('body')).toHaveClass(/right-open/)
    await page.close()
  })

  test('the page behind the figure is inert: Tab stays in the figure and the panel, or leaves the page', async () => {
    const page = await open(1280)
    await expand(page)
    await step(page, STEP).click()
    const where = () =>
      page.evaluate<string>(
        `document.activeElement.closest('#lightbox') ? 'figure' : document.activeElement.closest('#conv') ? 'panel' : document.activeElement.tagName`,
      )
    for (let i = 0; i < 60; i++) {
      await page.keyboard.press('Tab')
      expect(['figure', 'panel', 'BODY']).toContain(await where())
    }
    for (let i = 0; i < 60; i++) {
      await page.keyboard.press('Shift+Tab')
      expect(['figure', 'panel', 'BODY']).toContain(await where())
    }
    // Tab and Shift+Tab walk the same stops, so as many of each come back to the step.
    await expect(step(page, STEP)).toBeFocused()
    await page.click('#lightbox > .x-btn')
    await expect(page.locator('#lightbox')).toBeHidden()
    expect(await page.evaluate<number>(`document.querySelectorAll('[inert]').length`)).toBe(0)
    await page.close()
  })

  test('an expanded image closes with Escape and focus returns to its expand button', async () => {
    const page = cspSafe(await browser.newPage({ viewport: { width: 1280, height: 900 } }))
    await page.goto(`http://127.0.0.1:${port}/d/with-image`)
    await page.waitForFunction(`document.querySelector('.fig .expand')`)
    await page.locator('.fig').first().hover()
    await page.locator('.fig .expand').first().click()
    await expect(page.locator('#lightbox')).toBeVisible()
    expect(await page.evaluate<boolean>(`document.body.classList.contains('lb-open')`)).toBe(true)
    await page.keyboard.press('Escape')
    await expect(page.locator('#lightbox')).toBeHidden()
    expect(
      await page.evaluate<boolean>(
        `document.activeElement.classList.contains('expand') && !!document.activeElement.closest('.fig')`,
      ),
    ).toBe(true)
    expect(await page.evaluate<boolean>(`document.body.classList.contains('lb-open')`)).toBe(false)
    await page.close()
  })

  test('the screenshots', async () => {
    const shots = process.env.PARLEY_SHOTS
    test.skip(!shots, 'PARLEY_SHOTS names the folder to write')
    const tag = process.env.PARLEY_SHOTS_TAG ?? 'after'
    for (const [name, width, height] of [
      ['wide', 1280, 800],
      ['narrow', 700, 800],
    ] as const) {
      const page = await open(width, height)
      await expand(page)
      for (const theme of ['light', 'dark']) {
        await page.evaluate(`document.querySelector('[data-theme-choice="${theme}"]')?.click()`)
        // Before the fix the copy has no clickable steps: click the drawn step and nothing happens.
        const target =
          tag === 'before' ? page.locator('#lightbox svg .band').nth(1) : step(page, STEP)
        await target.click({ force: true })
        await sleep(300)
        await page.screenshot({
          path: join(shots!, `lightbox-comments--${name}--${tag}--${theme}.png`),
        })
      }
      await page.close()
    }
  })
})
