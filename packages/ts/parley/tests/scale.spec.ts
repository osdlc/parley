/**
 * Text size and density in a real browser: each Settings choice changes the computed font size or
 * spacing, is kept across a reload, and works from the keyboard; normal and normal keep today's
 * values; print uses normal; the 400 px layout does not overflow at the largest settings. Runs
 * under `@playwright/test`; a missing Chromium fails the run.
 */
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { chromium, expect, test } from '@playwright/test'

import { startServer, type Server } from '../src/commands/serve.ts'
import { renderDoc } from '../src/lib/compose.ts'
import { cspSafe } from './csp-wait.ts'

interface Page {
  goto(url: string): Promise<unknown>
  reload(): Promise<unknown>
  setViewportSize(size: { width: number; height: number }): Promise<void>
  click(selector: string): Promise<void>
  focus(selector: string): Promise<void>
  keyboard: { press(key: string): Promise<void>; type(text: string): Promise<void> }
  addInitScript(script: string): Promise<void>
  emulateMedia(opts: { media: 'print' | 'screen' }): Promise<void>
  waitForFunction(fn: string, arg?: unknown, opts?: { timeout: number }): Promise<unknown>
  evaluate<T>(fn: string): Promise<T>
  close(): Promise<void>
}
interface Browser {
  newPage(): Promise<Page>
  close(): Promise<void>
}

let browser: Browser | undefined
let base: string
let server: Server
let port = 0
const WAIT = { timeout: 45_000 }
const READY = `document.querySelector('#persist').textContent !== '…'`
const DESIGN = 'orders-design-review'

test.beforeAll(async () => {
  browser = (await chromium.launch()) as unknown as Browser
  base = mkdtempSync(join(tmpdir(), 'parley-scale-'))
  const dir = join(base, 'docs')
  mkdirSync(dir)
  copyFileSync(
    join(import.meta.dirname, '..', 'examples', 'sql', `${DESIGN}.json`),
    join(dir, `${DESIGN}.json`),
  )
  server = startServer({ dir, port: 0, root: base })
  port = await server.ready
})
test.afterAll(async () => {
  test.setTimeout(60_000)
  await browser?.close()
  await server?.close()
  rmSync(base, { recursive: true, force: true })
})

const open = async (width = 1440): Promise<Page> => {
  const page = cspSafe(await browser!.newPage())
  await page.setViewportSize({ width, height: 900 })
  await page.goto(`http://127.0.0.1:${port}/d/${DESIGN}`)
  await page.waitForFunction(READY, undefined, WAIT)
  return page
}
/** A computed style of the first element matching `sel`, in px. */
const px = (page: Page, sel: string, prop: string) =>
  page.evaluate<number>(`parseFloat(getComputedStyle(document.querySelector('${sel}')).${prop})`)
const choose = async (page: Page, attr: string, value: string) => {
  await page.click('#settings-btn')
  await page.click(`[data-${attr}-choice="${value}"]`)
  await page.click('#settings-close')
}

test.describe('text size and density', () => {
  test('normal and normal keep the values the page always had', async () => {
    const page = await open()
    expect(await px(page, 'body', 'fontSize')).toBe(14)
    expect(await px(page, 'h1', 'fontSize')).toBe(14)
    expect(await px(page, '.doc-title', 'fontSize')).toBe(24)
    expect(await px(page, '.left', 'paddingTop')).toBe(24)
    expect(await px(page, '.left', 'paddingLeft')).toBe(32)
    expect(
      await page.evaluate<string>(`document.documentElement.outerHTML.slice(0, 40)`),
    ).not.toContain('data-text')
    await page.close()
  })

  for (const [size, body, title] of [
    ['small', 12.25, 21],
    ['large', 16.1, 27.6],
  ] as const) {
    test(`${size} text scales the font sizes and persists across a reload`, async () => {
      test.setTimeout(60_000)
      const page = await open()
      await choose(page, 'text', size)
      expect(await px(page, 'body', 'fontSize')).toBeCloseTo(body, 1)
      expect(await px(page, '.doc-title', 'fontSize')).toBeCloseTo(title, 1)
      // Spacing is the other setting's: it did not move.
      expect(await px(page, '.left', 'paddingTop')).toBe(24)
      await page.reload()
      await page.waitForFunction(READY, undefined, WAIT)
      expect(await px(page, 'body', 'fontSize')).toBeCloseTo(body, 1)
      await page.click('#settings-btn')
      expect(
        await page.evaluate<string>(
          `document.querySelector('[data-text-choice="${size}"]').getAttribute('aria-checked')`,
        ),
      ).toBe('true')
      await page.close()
    })
  }

  for (const [density, top, left] of [
    ['compact', 18, 24],
    ['cozy', 31.2, 41.6],
  ] as const) {
    test(`${density} density scales the spacing and persists across a reload`, async () => {
      test.setTimeout(60_000)
      const page = await open()
      await choose(page, 'density', density)
      expect(await px(page, '.left', 'paddingTop')).toBeCloseTo(top, 1)
      expect(await px(page, '.left', 'paddingLeft')).toBeCloseTo(left, 1)
      // Font sizes are the other setting's: they did not move.
      expect(await px(page, 'body', 'fontSize')).toBe(14)
      await page.reload()
      await page.waitForFunction(READY, undefined, WAIT)
      expect(await px(page, '.left', 'paddingTop')).toBeCloseTo(top, 1)
      await page.close()
    })
  }

  test('choosing normal again clears the setting', async () => {
    test.setTimeout(60_000)
    const page = await open()
    await choose(page, 'text', 'large')
    await choose(page, 'text', 'normal')
    await choose(page, 'density', 'cozy')
    await choose(page, 'density', 'normal')
    await page.reload()
    await page.waitForFunction(READY, undefined, WAIT)
    expect(await px(page, 'body', 'fontSize')).toBe(14)
    expect(await px(page, '.left', 'paddingTop')).toBe(24)
    await page.close()
  })

  test('the controls are labelled radio groups that the arrow keys move', async () => {
    test.setTimeout(60_000)
    const page = await open()
    await page.click('#settings-btn')
    expect(
      await page.evaluate<string[]>(
        `['#text-size', '#density'].map((s) => { const g = document.querySelector(s); return g.getAttribute('role') + ':' + document.getElementById(g.getAttribute('aria-labelledby')).textContent })`,
      ),
    ).toEqual(['radiogroup:Text size', 'radiogroup:Density'])
    // The checked button takes Tab; the others do not.
    expect(
      await page.evaluate<number[]>(
        `Array.from(document.querySelectorAll('#text-size button'), (b) => b.tabIndex)`,
      ),
    ).toEqual([-1, 0, -1])
    await page.focus('#text-size [data-text-choice="normal"]')
    await page.keyboard.press('ArrowRight')
    expect(await px(page, 'body', 'fontSize')).toBeCloseTo(16.1, 1)
    expect(await page.evaluate<string>(`document.activeElement.dataset.textChoice`)).toBe('large')
    await page.keyboard.press('Home')
    expect(await px(page, 'body', 'fontSize')).toBeCloseTo(12.25, 1)
    await page.focus('#density [data-density-choice="normal"]')
    await page.keyboard.press('ArrowRight')
    expect(await px(page, '.left', 'paddingTop')).toBeCloseTo(31.2, 1)
    await page.close()
  })

  test('the palette lists the choices and runs them', async () => {
    test.setTimeout(60_000)
    const page = await open()
    for (const [command, check] of [
      ['Text size: Large', `parseFloat(getComputedStyle(document.body).fontSize) > 16`],
      [
        'Density: Compact',
        `parseFloat(getComputedStyle(document.querySelector('.left')).paddingTop) < 20`,
      ],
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
      expect(await page.evaluate<boolean>(check)).toBe(true)
    }
    await page.close()
  })

  test('print uses normal text and normal density', async () => {
    test.setTimeout(60_000)
    const page = await open()
    await choose(page, 'text', 'large')
    await choose(page, 'density', 'cozy')
    await page.emulateMedia({ media: 'print' })
    expect(await px(page, 'body', 'fontSize')).toBe(14)
    expect(await px(page, '.doc-title', 'fontSize')).toBe(24)
    expect(await px(page, '.left', 'paddingTop')).toBe(0)
    await page.emulateMedia({ media: 'screen' })
    expect(await px(page, 'body', 'fontSize')).toBeCloseTo(16.1, 1)
    await page.close()
  })

  for (const text of ['small', 'normal', 'large']) {
    for (const density of ['compact', 'normal', 'cozy']) {
      test(`at 400 px every top-bar control is reachable with ${text} text and ${density} density`, async () => {
        test.setTimeout(60_000)
        // A static page has Export beside Finish review: the widest bar.
        const file = join(base, 'static.html')
        writeFileSync(
          file,
          renderDoc(JSON.parse(readFileSync(join(base, 'docs', `${DESIGN}.json`), 'utf8'))),
        )
        const page = cspSafe(await browser!.newPage())
        await page.addInitScript(
          `localStorage.setItem('parley:text', '${text}'); localStorage.setItem('parley:density', '${density}')`,
        )
        await page.setViewportSize({ width: 400, height: 900 })
        await page.goto(`file://${file}`)
        await page.waitForFunction(`document.querySelector('#settings-btn')`, undefined, WAIT)
        // Tab through the bar: each control, once focused, lies fully inside the screen.
        const seen = new Map<string, number[]>()
        for (let i = 0; i < 30; i++) {
          await page.keyboard.press('Tab')
          const at = await page.evaluate<{ id: string; r: number[] } | null>(
            `(() => { const e = document.activeElement; if (!e || !e.closest('.top')) return null; const b = e.getBoundingClientRect(); return { id: e.id || e.textContent.trim(), r: [b.left, b.right] } })()`,
          )
          if (at) seen.set(at.id, at.r)
          else if (seen.size) break
        }
        expect([...seen.keys()]).toEqual(expect.arrayContaining(['export', 'finish']))
        for (const [id, [left, right]] of seen) {
          expect(left, id).toBeGreaterThanOrEqual(0)
          expect(right, id).toBeLessThanOrEqual(400)
        }
        await page.close()
      })
    }
  }
})
