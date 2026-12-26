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
import { pressIn, SETTLED, showStatus, showTools } from './panes.ts'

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
  await pressIn(page, '#settings-btn')
  await page.click(`#settings [data-${attr}-choice="${value}"]`)
  await page.click('#settings-close')
}

test.describe('text size and density', () => {
  test('normal and normal keep the values the page always had', async () => {
    const page = await open()
    expect(await px(page, 'body', 'fontSize')).toBe(14)
    expect(await px(page, 'h1', 'fontSize')).toBe(14)
    expect(await px(page, '.doc-title', 'fontSize')).toBe(24)
    expect(await px(page, '.doc-head', 'marginBottom')).toBe(24)
    expect(await px(page, '.left', 'paddingLeft')).toBe(56)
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
      expect(await px(page, '.doc-head', 'marginBottom')).toBe(24)
      await page.reload()
      await page.waitForFunction(READY, undefined, WAIT)
      expect(await px(page, 'body', 'fontSize')).toBeCloseTo(body, 1)
      await pressIn(page, '#settings-btn')
      expect(
        await page.evaluate<string>(
          `document.querySelector('#text-size [data-text-choice="${size}"]').getAttribute('aria-checked')`,
        ),
      ).toBe('true')
      await page.close()
    })
  }

  for (const [density, top, left] of [
    ['compact', 18, 42],
    ['cozy', 31.2, 72.8],
  ] as const) {
    test(`${density} density scales the spacing and persists across a reload`, async () => {
      test.setTimeout(60_000)
      const page = await open()
      await choose(page, 'density', density)
      expect(await px(page, '.doc-head', 'marginBottom')).toBeCloseTo(top, 1)
      expect(await px(page, '.left', 'paddingLeft')).toBeCloseTo(left, 1)
      // Font sizes are the other setting's: they did not move.
      expect(await px(page, 'body', 'fontSize')).toBe(14)
      await page.reload()
      await page.waitForFunction(READY, undefined, WAIT)
      expect(await px(page, '.doc-head', 'marginBottom')).toBeCloseTo(top, 1)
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
    expect(await px(page, '.doc-head', 'marginBottom')).toBe(24)
    await page.close()
  })

  test('the controls are labelled radio groups that the arrow keys move', async () => {
    test.setTimeout(60_000)
    const page = await open()
    await pressIn(page, '#settings-btn')
    expect(
      await page.evaluate<string[]>(
        `['#text-size', '#density'].map((s) => { const g = document.querySelector(s); return g.getAttribute('role') + ':' + g.getAttribute('aria-label') + ':' + g.previousElementSibling.textContent })`,
      ),
    ).toEqual(['radiogroup:Text size:Text size', 'radiogroup:Density:Density'])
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
    expect(await px(page, '.doc-head', 'marginBottom')).toBeCloseTo(31.2, 1)
    await page.close()
  })

  test('the palette lists the choices and runs them', async () => {
    test.setTimeout(60_000)
    const page = await open()
    for (const [command, check] of [
      ['Text size: Large', `parseFloat(getComputedStyle(document.body).fontSize) > 16`],
      [
        'Density: Compact',
        `parseFloat(getComputedStyle(document.querySelector('.doc-head')).marginBottom) < 20`,
      ],
    ] as const) {
      await page.focus('#thumb')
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
      test(`at 400 px every control of the chrome is inside the screen with ${text} text and ${density} density`, async () => {
        test.setTimeout(60_000)
        // A static page has Export beside Finish review: the fullest status island.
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
        /** The controls in `scope` that show, each with its left and right edge, once nothing slides. */
        const boxes = async (scope: string) => {
          await page.waitForFunction(SETTLED)
          return page.evaluate<[string, number, number][]>(
            `[...document.querySelectorAll('${scope}')].flatMap((s) => [s, ...s.querySelectorAll('button, a')]).filter((e) => e.matches('button, a') && e.getClientRects().length).map((e) => { const b = e.getBoundingClientRect(); return [e.id || e.textContent.trim(), b.left, b.right] })`,
          )
        }
        const inside = (seen: [string, number, number][]) => {
          for (const [id, left, right] of seen) {
            expect(left, id).toBeGreaterThanOrEqual(0)
            expect(right, id).toBeLessThanOrEqual(400)
          }
        }
        // Closed: the thumb, the island's bar and its mark, and the corner's buttons, none over another.
        const bar = await boxes('#thumb, #island, #corner')
        expect(bar.map(([id]) => id)).toEqual([
          'thumb',
          'island-bar',
          'health',
          'talk',
          'corner-btn',
        ])
        inside(bar)
        for (let i = 1; i < bar.length; i++)
          expect(bar[i]![1], bar[i]![0]).toBeGreaterThanOrEqual(bar[i - 1]![2])
        // Each fold-out open: everything it holds, with the words on where they are widest.
        if (text === 'large')
          await page.evaluate(`document.documentElement.dataset.buttons = 'both'`)
        await showStatus(page)
        const island = await boxes('#island')
        expect(island.map(([id]) => id)).toEqual(expect.arrayContaining(['export', 'finish']))
        inside(island)
        await showTools(page)
        const corner = await boxes('#corner')
        expect(corner.map(([id]) => id)).toEqual(
          expect.arrayContaining(['palette-btn', 'settings-btn', 'Bars', 'Dark', 'Large', 'Cozy']),
        )
        inside(corner)
        await showTools(page, false)
        // The same from the keyboard: Enter opens each fold-out, Tab reaches what it holds, and
        // every control is inside the screen as it takes the focus.
        const seen = new Map<string, [string, number, number]>()
        await page.evaluate(
          `document.activeElement.blur(); document.querySelector('#thumb').focus()`,
        )
        for (let i = 0; i < 40; i++) {
          await page.waitForFunction(SETTLED)
          const at = await page.evaluate<[string, number, number] | null>(
            `(() => { const e = document.activeElement; if (!e.closest('.bar')) return null; const b = e.getBoundingClientRect(); return [e.id || e.textContent.trim(), b.left, b.right] })()`,
          )
          if (!at) break
          seen.set(at[0], at)
          if (at[0] === 'island-bar' || at[0] === 'corner-btn') await page.keyboard.press('Enter')
          await page.keyboard.press('Tab')
        }
        inside([...seen.values()])
        expect([...seen.keys()]).toEqual(
          expect.arrayContaining(
            'thumb island-bar export finish talk corner-btn palette-btn settings-btn'.split(' '),
          ),
        )
        await page.close()
      })
    }
  }
})
