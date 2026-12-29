/**
 * Diagram room and zoom, in a real browser. Inline, a wide diagram uses the reading pane's width,
 * not just the reading column's, and its expand button is always visible above the drawing.
 * Expanded, the diagram fills the overlay at the size that fits it, and zooms and pans by its SVG
 * viewBox: buttons, keys, Ctrl+wheel, plain wheel, drag and pinch. With PARLEY_SHOTS=<folder> it
 * also writes screenshots and logs the measured widths and scales (PARLEY_SHOTS_TAG=before names
 * the pre-change shots; that run skips the zoom shots). Runs under `@playwright/test`; a missing
 * Chromium fails the run.
 */
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'

import { chromium, expect, test, type Browser, type Page } from '@playwright/test'

import { startServer, type Server } from '../src/commands/serve.ts'
import { emptyAnswers } from '../src/lib/doc.ts'
import { cspSafe } from './csp-wait.ts'
import { SETTLED, showConversation } from './panes.ts'

let browser: Browser

const AXE = readFileSync(createRequire(import.meta.url).resolve('axe-core/axe.min.js'), 'utf8')
const EXAMPLES = join(import.meta.dirname, '../examples')
const SEQ = 'ship-order-flow'
const FLOW = 'pr-review'
const STEP = 'f-load'
const ROUTE = 'f-route'
/** A figure and a story frame, for the views that must not change. */
const MEDIA_DOC = {
  id: 'media',
  title: 'Media',
  storybook: 'http://127.0.0.1:9',
  blocks: [
    { type: 'figure', id: 'shot', src: 'shot.png', alt: 'A screenshot', caption: 'A caption' },
    { type: 'story', id: 'st', stories: ['a-b--c'] },
  ],
}
// A 1x1 PNG.
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=',
  'base64',
)

interface Drawn {
  l: number
  t: number
  r: number
  b: number
  s: number
  sl: number
  st: number
  sr: number
  sb: number
  vb: string
}
/** The drawn viewBox rectangle on screen, from getScreenCTM, and the stage's box. */
const DRAWN = `(() => {
  const svg = document.querySelector('#lightbox svg.diagram'); const m = svg.getScreenCTM(); const vb = svg.viewBox.baseVal;
  const st = (document.querySelector('#lightbox .lb-stage') || document.querySelector('#lightbox .lb-body')).getBoundingClientRect();
  return { l: m.e + m.a * vb.x, t: m.f + m.d * vb.y, r: m.e + m.a * (vb.x + vb.width), b: m.f + m.d * (vb.y + vb.height), s: m.a,
    sl: st.left, st: st.top, sr: st.right, sb: st.bottom, vb: svg.getAttribute('viewBox') };
})()`
/** Where the diagram point (x, y) is on screen now. */
const toScreen = (x: number, y: number) =>
  `(() => { const svg = document.querySelector('#lightbox svg.diagram'); const p = new DOMPoint(${x}, ${y}).matrixTransform(svg.getScreenCTM()); return [p.x, p.y]; })()`
/** The diagram point under the screen point (x, y). */
const toDiagram = (x: number, y: number) =>
  `(() => { const svg = document.querySelector('#lightbox svg.diagram'); const p = new DOMPoint(${x}, ${y}).matrixTransform(svg.getScreenCTM().inverse()); return [p.x, p.y]; })()`
const touches = (d: Drawn) =>
  (Math.abs(d.l - d.sl) <= 2 && Math.abs(d.r - d.sr) <= 2) ||
  (Math.abs(d.t - d.st) <= 2 && Math.abs(d.b - d.sb) <= 2)

test.describe('diagram room and zoom', () => {
  let base: string
  let server: Server
  let port: number

  test.beforeAll(async () => {
    browser = await chromium.launch()
    base = mkdtempSync(join(tmpdir(), 'parley-diagram-zoom-'))
    const dir = join(base, 'docs')
    mkdirSync(dir)
    copyFileSync(join(EXAMPLES, 'code', `${SEQ}.json`), join(dir, `${SEQ}.json`))
    copyFileSync(join(EXAMPLES, 'process', `${FLOW}.json`), join(dir, `${FLOW}.json`))
    writeFileSync(join(dir, 'media.json'), JSON.stringify(MEDIA_DOC))
    writeFileSync(join(dir, 'shot.png'), PNG)
    server = startServer({ dir, port: 0, root: base })
    port = await server.ready
  })
  test.afterAll(async () => {
    test.setTimeout(60_000)
    await browser.close()
    await server?.close()
    rmSync(base, { recursive: true, force: true })
  })

  const open = async (
    id: string,
    width: number,
    height: number,
    theme: 'light' | 'dark' = 'light',
    touch = false,
  ): Promise<Page> => {
    // A touch context matches (hover: none), as a phone does.
    const page = cspSafe(
      await (touch ? await browser.newContext({ hasTouch: true }) : browser).newPage(),
    )
    await page.emulateMedia({ colorScheme: theme })
    await page.setViewportSize({ width, height })
    await page.goto(`http://127.0.0.1:${port}/d/${id}`)
    await page.waitForFunction(`document.querySelector('#persist')?.textContent !== '…'`)
    await page.waitForFunction(`document.querySelector('.expand')`)
    return page
  }
  const expand = async (page: Page, sel = '.diagram-wrap .expand') => {
    await page.click(sel)
    await page.waitForFunction(`!document.querySelector('#lightbox').hidden`)
  }
  const drawn = (page: Page) => page.evaluate<Drawn>(DRAWN)
  const viewBox = (page: Page) =>
    page.evaluate<string>(`document.querySelector('#lightbox svg.diagram').getAttribute('viewBox')`)
  const vbNums = async (page: Page) => (await viewBox(page)).split(/[\s,]+/).map(Number)
  const readout = (page: Page) =>
    page.evaluate<string>(`document.querySelector('#lightbox .lb-zoom').textContent`)
  const noPageScroll = (page: Page) =>
    page.evaluate<boolean>(`document.documentElement.scrollWidth <= innerWidth`)
  const stageCentre = async (page: Page) => {
    const d = await drawn(page)
    return [(d.sl + d.sr) / 2, (d.st + d.sb) / 2] as const
  }

  test('inline, 1800 x 900: the sequence diagram is wider than the column, at scale 1, and the page does not scroll sideways', async () => {
    test.setTimeout(30_000)
    const page = await open(SEQ, 1800, 900)
    // The whole width is the reading's: an open conversation takes its share of the room.
    await showConversation(page, false)
    await page.waitForFunction(SETTLED)
    const m = await page.evaluate<{
      svg: number
      vb: number
      column: number
      pane: boolean
    }>(`(() => {
      const svg = document.querySelector('#left svg.diagram')
      return { svg: svg.getBoundingClientRect().width, vb: svg.viewBox.baseVal.width,
        column: document.querySelector('.left-inner').getBoundingClientRect().width,
        pane: document.querySelector('#left').scrollWidth <= document.querySelector('#left').clientWidth }
    })()`)
    expect(m.svg).toBeGreaterThan(m.column)
    expect(Math.abs(m.svg - m.vb)).toBeLessThan(1)
    expect(m.pane).toBe(true)
    expect(await noPageScroll(page)).toBe(true)
    await page.close()
  })

  test('inline: a wide diagram keeps its words readable and scrolls in its box; the page does not scroll sideways', async () => {
    test.setTimeout(60_000)
    const measure = (page: Page) =>
      page.evaluate<{
        text: number
        labels: number
        scrolls: boolean
        start: boolean
        button: boolean
        page: boolean
        pane: boolean
      }>(`(() => {
        const svg = document.querySelector('#left svg.diagram'); const s = svg.getScreenCTM().a
        const px = (q) => Math.min(...[...svg.querySelectorAll(q)].map((t) => parseFloat(getComputedStyle(t).fontSize) * s))
        const w = svg.closest('.diagram-scroll'), left = document.querySelector('#left')
        const start = svg.getBoundingClientRect().left >= w.getBoundingClientRect().left - 0.5
        // Scrolled to its end, the expand button is still in view at the box's right edge.
        w.scrollLeft = w.scrollWidth; const b = w.closest('.diagram-wrap').querySelector('.expand').getBoundingClientRect(), r = w.getBoundingClientRect()
        const button = b.left >= r.left && Math.abs(b.right - r.right) < 1; w.scrollLeft = 0
        return { text: px('text'), labels: px('.msg, .part-label, .node-label'), scrolls: w.scrollWidth > w.clientWidth, start, button,
          page: document.documentElement.scrollWidth <= innerWidth, pane: left.scrollWidth <= left.clientWidth }
      })()`)
    for (const [w, h] of [
      [390, 844],
      [1024, 768],
      [1280, 720],
      [1440, 900],
    ] as const) {
      const page = await open(SEQ, w, h)
      const m = await measure(page)
      // No word under 9 px, and the labels at 10 px or more.
      expect(m.text, `${w} px`).toBeGreaterThanOrEqual(9)
      expect(m.labels, `${w} px`).toBeGreaterThanOrEqual(10)
      // The drawing scrolls in its box from its first column; neither the page nor the pane scrolls.
      expect(m, `${w} px`).toMatchObject({
        scrolls: true,
        start: true,
        button: true,
        page: true,
        pane: true,
      })
      await page.close()
    }
    // A narrow drawing still fits its box, at its natural size.
    for (const [w, h] of [
      [1024, 768],
      [1440, 900],
    ] as const) {
      const page = await open(FLOW, w, h)
      const m = await measure(page)
      expect(m, `${w} px`).toMatchObject({ scrolls: false, page: true, pane: true })
      expect(m.text, `${w} px`).toBeGreaterThanOrEqual(10.5)
      await page.close()
    }
  })

  test('inline: a comment mark on a wide diagram stays in its box and follows a sideways scroll', async () => {
    test.setTimeout(60_000)
    const answers = join(base, 'docs', `${SEQ}.answers.json`)
    const at = '2026-10-20T10:00:00.000Z'
    writeFileSync(
      answers,
      JSON.stringify({
        ...emptyAnswers(SEQ),
        comments: [{ id: 'c1', node: ROUTE, text: 'Why here?', at, sent: at }],
      }),
    )
    try {
      const page = await open(SEQ, 1024, 768)
      const measure = () =>
        page.evaluate<{
          pin: [number, number]
          box: [number, number]
          part: [number, number]
        }>(`(() => {
          const r = (e) => { const b = e.getBoundingClientRect(); return [b.left, b.right] }
          const part = document.querySelector('#left [data-node="${ROUTE}"]')
          return { pin: r(document.querySelector('.pins .pin-box.t')), box: r(part.closest('.diagram-scroll')), part: r(part) }
        })()`)
      await page.waitForFunction(`document.querySelector('.pins .pin-box.t')`)
      for (const scroll of [0, 300]) {
        await page.evaluate(
          `document.querySelector('#left .diagram-scroll').scrollLeft = ${scroll}`,
        )
        await page.waitForTimeout(400)
        const m = await measure()
        // The mark ends at the box, and starts where the part does, or at the box's edge.
        expect(m.pin[0], `scrolled ${scroll}`).toBeGreaterThanOrEqual(m.box[0] - 1)
        expect(m.pin[1], `scrolled ${scroll}`).toBeLessThanOrEqual(m.box[1] + 1)
        expect(
          Math.abs(m.pin[0] - Math.max(m.part[0] - 8, m.box[0])),
          `scrolled ${scroll}`,
        ).toBeLessThan(2)
      }
      await page.close()
    } finally {
      rmSync(answers, { force: true })
    }
  })

  test('inline: the flowchart keeps its natural width, centred, with the expand button above the drawing', async () => {
    test.setTimeout(30_000)
    for (const id of [FLOW, SEQ]) {
      const page = await open(id, 1440, 900)
      const m = await page.evaluate<{
        w: number
        vb: number
        centre: number
        column: number
        btnBottom: number
        svgTop: number
      }>(`(() => {
        const svg = document.querySelector('#left svg.diagram'); const r = svg.getBoundingClientRect()
        const c = document.querySelector('.left-inner').getBoundingClientRect()
        const b = svg.closest('.diagram-wrap').querySelector('.expand').getBoundingClientRect()
        return { w: r.width, vb: svg.viewBox.baseVal.width, centre: r.left + r.width / 2, column: c.left + c.width / 2, btnBottom: b.bottom, svgTop: r.top }
      })()`)
      if (id === FLOW) {
        expect(Math.abs(m.w - m.vb)).toBeLessThan(1)
        expect(Math.abs(m.centre - m.column)).toBeLessThan(2)
      }
      // Outside the drawing, so it covers no participant header.
      expect(m.btnBottom).toBeLessThanOrEqual(m.svgTop)
      await page.close()
    }
  })

  test('the expand button is visible with no hover, labelled, and passes color-contrast; same under hover: none', async () => {
    test.setTimeout(30_000)
    for (const theme of ['light', 'dark'] as const) {
      const page = await open(FLOW, 1440, 900, theme)
      const look = () =>
        page.evaluate<{ opacity: string; label: string; color: string }>(`(() => {
          const b = document.querySelector('.diagram-wrap .expand'); const s = getComputedStyle(b)
          return { opacity: s.opacity, label: b.getAttribute('aria-label'), color: s.color }
        })()`)
      const before = await look()
      expect(before.opacity).toBe('1')
      expect(before.label).toBe('Expand diagram')
      await page.evaluate(AXE)
      const issues = await page.evaluate<string[]>(
        `axe.run('.diagram-wrap', { runOnly: ['color-contrast'] }).then((r) => r.violations.map((v) => v.id))`,
      )
      expect(issues).toEqual([])
      await page.close()
      const touch = await open(FLOW, 1440, 900, theme, true)
      expect(await touch.evaluate<boolean>(`matchMedia('(hover: none)').matches`)).toBe(true)
      expect(
        await touch.evaluate<{ opacity: string; label: string; color: string }>(`(() => {
          const b = document.querySelector('.diagram-wrap .expand'); const s = getComputedStyle(b)
          return { opacity: s.opacity, label: b.getAttribute('aria-label'), color: s.color }
        })()`),
      ).toEqual(before)
      await touch.close()
    }
  })

  test('a figure and a frame open as before, with no toolbar', async () => {
    test.setTimeout(30_000)
    const page = await open('media', 1440, 900)
    expect(
      await page.evaluate<string>(
        `document.querySelector('.fig .expand').getAttribute('aria-label')`,
      ),
    ).toBe('Expand figure')
    // The figure keeps its button over the image, at its corner.
    expect(
      await page.evaluate<boolean>(
        `document.querySelector('.fig').lastElementChild.classList.contains('expand')`,
      ),
    ).toBe(true)
    await expand(page, '.fig .expand')
    // The image sits in a stage, where a reviewer can draw a box on it.
    const fig = await page.evaluate<{ img: boolean; bar: boolean; diagram: boolean; cap: string }>(
      `({ img: !!document.querySelector('#lightbox .lb-body > .fig-stage > img'), bar: !!document.querySelector('#lightbox .lb-bar, #lightbox [role=toolbar]'), diagram: document.querySelector('#lightbox').classList.contains('lb-diagram'), cap: document.querySelector('#lightbox .lb-cap')?.textContent })`,
    )
    expect(fig).toEqual({ img: true, bar: false, diagram: false, cap: 'A caption' })
    await page.keyboard.press('Escape')
    await page.click('.frame-expand')
    await page.waitForFunction(`!document.querySelector('#lightbox').hidden`)
    expect(
      await page.evaluate<boolean>(
        `!!document.querySelector('#lightbox iframe.lb-frame') && !document.querySelector('#lightbox [role=toolbar]')`,
      ),
    ).toBe(true)
    await page.close()
  })

  test('expanded, the drawn diagram fits the stage on one axis, wide and narrow, with no 2.5x cap', async () => {
    test.setTimeout(60_000)
    for (const [id, w, h] of [
      [SEQ, 1440, 900],
      [SEQ, 390, 844],
      [FLOW, 1440, 900],
      [FLOW, 390, 844],
    ] as const) {
      const page = await open(id, w, h)
      await expand(page)
      const d = await drawn(page)
      expect(touches(d)).toBe(true)
      // Nothing is clipped: the drawn rectangle is inside the stage.
      expect(d.l).toBeGreaterThanOrEqual(d.sl - 1)
      expect(d.r).toBeLessThanOrEqual(d.sr + 1)
      await page.close()
    }
    const page = await open(FLOW, 2560, 1440)
    await expand(page)
    const d = await drawn(page)
    expect(touches(d)).toBe(true)
    expect(d.s).toBeGreaterThan(1.5)
    await page.close()
  })

  test('expanded at 1280 x 800 with the comment pane open, the whole sequence diagram shows', async () => {
    test.setTimeout(30_000)
    const page = await open(SEQ, 1280, 800)
    await expand(page)
    await page.click(`#lightbox [data-select="${STEP}"]`, { force: true })
    await page.waitForFunction(`document.body.classList.contains('right-open')`)
    await sleep(250)
    const d = await drawn(page)
    const paneLeft = await page.evaluate<number>(
      `document.querySelector('#right').getBoundingClientRect().left`,
    )
    expect(touches(d)).toBe(true)
    expect(d.r).toBeLessThanOrEqual(paneLeft)
    expect(await noPageScroll(page)).toBe(true)
    await page.close()
  })

  test('zoom by button and by key; fit restores the viewBox; zoom stops at fit and at 8x', async () => {
    test.setTimeout(30_000)
    const page = await open(SEQ, 1440, 900)
    await expand(page)
    const fit = await viewBox(page)
    expect(await readout(page)).toBe('Fitted')
    await page.click('#lightbox [data-zoom="+"]')
    expect(await viewBox(page)).not.toBe(fit)
    expect(await readout(page)).toBe('125%')
    await page.click('#lightbox [data-zoom="-"]')
    expect(await viewBox(page)).toBe(fit)
    await page.click('#lightbox [data-zoom="-"]')
    expect(await viewBox(page)).toBe(fit)
    for (const key of ['+', '=', 'NumpadAdd']) {
      await page.keyboard.press(key)
      expect(await viewBox(page)).not.toBe(fit)
      await page.keyboard.press('0')
      expect(await viewBox(page)).toBe(fit)
    }
    for (const key of ['-', 'NumpadSubtract']) {
      await page.keyboard.press('+')
      const zoomed = await viewBox(page)
      await page.keyboard.press(key)
      expect(await viewBox(page)).not.toBe(zoomed)
      expect(await viewBox(page)).toBe(fit)
    }
    for (let i = 0; i < 20; i++) await page.keyboard.press('+')
    expect(await readout(page)).toBe('800%')
    const [, , fw] = fit.split(' ').map(Number)
    expect((await vbNums(page))[2]).toBeCloseTo(fw! / 8, 3)
    await page.click('#lightbox [data-zoom="0"]')
    expect(await viewBox(page)).toBe(fit)
    await page.close()
  })

  test('Ctrl+wheel zooms around the pointer; a plain wheel pans once zoomed, and never scrolls the page', async () => {
    test.setTimeout(30_000)
    const page = await open(SEQ, 1440, 900)
    const scrollTop = await page.evaluate<number>(`document.querySelector('#left').scrollTop`)
    await expand(page)
    const d = await drawn(page)
    // The stage's aspect differs from the diagram's, so the drawing is letterboxed.
    expect(Math.abs((d.sr - d.sl) / (d.sb - d.st) - (d.r - d.l) / (d.b - d.t))).toBeGreaterThan(0.2)
    const fit = await viewBox(page)
    const px = d.l + (d.r - d.l) * 0.3
    const py = d.t + (d.b - d.t) * 0.6
    await page.mouse.move(px, py)
    await page.mouse.wheel(0, 120)
    expect(await viewBox(page)).toBe(fit)
    const [ux, uy] = await page.evaluate<number[]>(toDiagram(px, py))
    for (const mod of ['Control', 'Meta']) {
      await page.keyboard.down(mod)
      await page.mouse.wheel(0, -60)
      await page.keyboard.up(mod)
      const [sx, sy] = await page.evaluate<number[]>(toScreen(ux!, uy!))
      expect(Math.abs(sx! - px)).toBeLessThanOrEqual(2)
      expect(Math.abs(sy! - py)).toBeLessThanOrEqual(2)
    }
    expect(await viewBox(page)).not.toBe(fit)
    const zoomed = await viewBox(page)
    await page.mouse.wheel(0, 80)
    expect(await viewBox(page)).not.toBe(zoomed)
    expect(await page.evaluate<number>(`document.querySelector('#left').scrollTop`)).toBe(scrollTop)
    expect(await page.evaluate<number>(`scrollY`)).toBe(0)
    await page.close()
  })

  test('drag pans 1:1, is clamped, and does not select; a plain click still selects', async () => {
    test.setTimeout(30_000)
    const page = await open(SEQ, 1440, 900)
    // Closed, so a drag that selected an item would show: selecting opens the conversation.
    await showConversation(page, false)
    await expand(page)
    for (let i = 0; i < 4; i++) await page.keyboard.press('+')
    const [cx, cy] = await stageCentre(page)
    const [ux, uy] = await page.evaluate<number[]>(toDiagram(cx, cy))
    await page.mouse.move(cx, cy)
    await page.mouse.down()
    await page.mouse.move(cx + 50, cy, { steps: 5 })
    await page.mouse.up()
    const [sx, sy] = await page.evaluate<number[]>(toScreen(ux!, uy!))
    expect(Math.abs(sx! - (cx + 50))).toBeLessThanOrEqual(1)
    expect(Math.abs(sy! - cy)).toBeLessThanOrEqual(1)
    // Far in every direction: part of the diagram stays in view.
    for (const [dx, dy] of [
      [4000, 0],
      [-4000, 0],
      [0, 4000],
      [0, -4000],
    ]) {
      await page.mouse.move(cx, cy)
      await page.mouse.down()
      await page.mouse.move(cx + dx!, cy + dy!, { steps: 8 })
      await page.mouse.up()
      const d = await drawn(page)
      expect(Math.min(d.r, d.sr) - Math.max(d.l, d.sl)).toBeGreaterThan(0)
      expect(Math.min(d.b, d.sb) - Math.max(d.t, d.st)).toBeGreaterThan(0)
    }
    // A drag that starts on a step pans and does not select it.
    await page.keyboard.press('0')
    await page.keyboard.press('+')
    const step = await page.evaluate<number[]>(
      `(() => { const r = document.querySelector('#lightbox [data-select="${STEP}"]').getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2] })()`,
    )
    const before = await viewBox(page)
    await page.mouse.move(step[0]!, step[1]!)
    await page.mouse.down()
    await page.mouse.move(step[0]! - 30, step[1]! + 10, { steps: 4 })
    await page.mouse.up()
    expect(await viewBox(page)).not.toBe(before)
    expect(await page.evaluate<boolean>(`document.body.classList.contains('right-open')`)).toBe(
      false,
    )
    expect(
      await page.evaluate<number>(`document.querySelectorAll('#lightbox [data-select].on').length`),
    ).toBe(0)
    await page.click(`#lightbox [data-select="${STEP}"]`, { force: true })
    await page.waitForFunction(`document.body.classList.contains('right-open')`)
    expect(
      await page.evaluate<boolean>(
        `!!document.querySelector('#node-${STEP}')?.getBoundingClientRect().height`,
      ),
    ).toBe(true)
    await page.close()
  })

  test('a drag that ends on the backdrop does not close the lightbox; a click on the backdrop does', async () => {
    test.setTimeout(30_000)
    const page = await open(SEQ, 1440, 900)
    await expand(page)
    const [cx, cy] = await stageCentre(page)
    await page.mouse.move(cx, cy)
    await page.mouse.down()
    await page.mouse.move(4, cy, { steps: 6 })
    await page.mouse.up()
    expect(
      await page.evaluate<boolean>(
        `document.elementFromPoint(4, ${cy}) === document.querySelector('#lightbox')`,
      ),
    ).toBe(true)
    expect(await page.evaluate<boolean>(`document.querySelector('#lightbox').hidden`)).toBe(false)
    await page.mouse.click(4, cy)
    expect(await page.evaluate<boolean>(`document.querySelector('#lightbox').hidden`)).toBe(true)
    await page.close()
  })

  test('arrow keys pan; keys do nothing while typing or with a modifier; Enter and Space work the toolbar', async () => {
    test.setTimeout(30_000)
    const page = await open(SEQ, 1440, 900)
    await expand(page)
    await page.keyboard.press('+')
    for (const key of ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown']) {
      const before = await viewBox(page)
      await page.keyboard.press(key)
      expect(await viewBox(page)).not.toBe(before)
    }
    const zoomed = await viewBox(page)
    for (const key of ['Control+=', 'Meta+-', 'Alt+0', 'Alt+ArrowLeft']) {
      await page.keyboard.press(key)
      expect(await viewBox(page)).toBe(zoomed)
    }
    // Typing a comment in the panel beside the figure.
    await page.click(`#lightbox [data-select="${STEP}"]`, { force: true })
    await page.click('#comment-here')
    const ta = '#composer textarea'
    await page.focus(ta)
    await page.keyboard.type('a+b-c0')
    for (const key of ['ArrowLeft', 'ArrowLeft', 'ArrowUp', 'ArrowRight'])
      await page.keyboard.press(key)
    expect(await viewBox(page)).toBe(zoomed)
    expect(
      await page.evaluate<{ v: string; caret: number }>(
        `(() => { const t = document.querySelector('${ta}'); return { v: t.value, caret: t.selectionStart } })()`,
      ),
    ).toEqual({ v: 'a+b-c0', caret: 1 })
    await page.focus('#lightbox [data-zoom="+"]')
    await page.keyboard.press('Enter')
    expect(await viewBox(page)).not.toBe(zoomed)
    await page.focus('#lightbox [data-zoom="0"]')
    await page.keyboard.press(' ')
    expect(await readout(page)).toBe('Fitted')
    await page.close()
  })

  test('one Ctrl+wheel notch is about one 1.25x step; small pinch deltas stay small', async () => {
    test.setTimeout(30_000)
    const page = await open(SEQ, 1440, 900)
    await expand(page)
    const [cx, cy] = await stageCentre(page)
    await page.mouse.move(cx, cy)
    await page.keyboard.down('Control')
    await page.mouse.wheel(0, -100)
    const notch = Number.parseInt(await readout(page))
    expect(notch).toBeGreaterThanOrEqual(120)
    expect(notch).toBeLessThanOrEqual(130)
    await page.mouse.wheel(0, 100)
    expect(await readout(page)).toBe('Fitted')
    await page.mouse.wheel(0, -1000)
    expect(Number.parseInt(await readout(page))).toBeLessThanOrEqual(130)
    await page.mouse.wheel(0, 1000)
    await page.mouse.wheel(0, -4)
    const small = Number.parseInt(await readout(page))
    expect(small).toBeGreaterThan(100)
    expect(small).toBeLessThan(106)
    await page.keyboard.up('Control')
    await page.close()
  })

  test('the toolbar buttons have a gap; a drag at fit shows no grab cursor; a script click on the backdrop closes', async () => {
    test.setTimeout(30_000)
    const page = await open(SEQ, 1440, 900)
    await expand(page)
    const gaps = await page.evaluate<number[]>(
      `(() => { const b = [...document.querySelectorAll('#lightbox [role=toolbar] button')].map((x) => x.getBoundingClientRect()); return b.slice(1).map((r, i) => Math.round(r.left - b[i].right)) })()`,
    )
    expect(gaps.every((g) => g >= 3)).toBe(true)
    const [cx, cy] = await stageCentre(page)
    await page.mouse.move(cx, cy)
    await page.mouse.down()
    await page.mouse.move(cx + 40, cy + 10, { steps: 4 })
    const cursor = await page.evaluate<string>(
      `getComputedStyle(document.querySelector('#lightbox .lb-stage')).cursor`,
    )
    expect(cursor).not.toMatch(/grab/)
    await page.mouse.up()
    await page.evaluate(`document.querySelector('#lightbox').click()`)
    expect(await page.evaluate<boolean>(`document.querySelector('#lightbox').hidden`)).toBe(true)
    await page.close()
  })

  test('a two-pointer pinch zooms in', async () => {
    test.setTimeout(30_000)
    const page = await open(SEQ, 1440, 900)
    await expand(page)
    const fit = await viewBox(page)
    const [cx, cy] = await stageCentre(page)
    const cdp = await page.context().newCDPSession(page)
    const pts = (gap: number) => [
      { x: cx - gap, y: cy, id: 1 },
      { x: cx + gap, y: cy, id: 2 },
    ]
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: pts(40) })
    for (const gap of [60, 80, 100, 120])
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: pts(gap) })
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
    expect(await viewBox(page)).not.toBe(fit)
    expect(parseInt(await readout(page), 10)).toBeGreaterThan(200)
    expect(await page.evaluate<boolean>(`document.querySelector('#lightbox').hidden`)).toBe(false)
    await page.close()
  })

  test('toolbar labels, and no serious or critical axe issue in the expanded view, light and dark', async () => {
    test.setTimeout(60_000)
    for (const theme of ['light', 'dark'] as const) {
      const page = await open(SEQ, 1440, 900, theme)
      await expand(page)
      expect(
        await page.evaluate<string[]>(
          `[...document.querySelectorAll('#lightbox [role=toolbar] button')].map((b) => b.textContent + ' | ' + b.title)`,
        ),
      ).toEqual(['Zoom out | Zoom out (-)', 'Zoom in | Zoom in (+)', 'Fit | Fit to view (0)'])
      expect(
        await page.evaluate<string>(
          `document.querySelector('#lightbox [role=toolbar]').getAttribute('aria-label')`,
        ),
      ).toBe('Zoom')
      await page.keyboard.press('+')
      await page.evaluate(AXE)
      const issues = await page.evaluate<string[]>(
        `axe.run('#lightbox', { runOnly: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'best-practice'], resultTypes: ['violations'] })
          .then((r) => r.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical').map((v) => v.id + ' ' + v.nodes.map((n) => n.target.join(' ')).join(', ')))`,
      )
      expect(issues).toEqual([])
      await page.close()
    }
  })

  test('the button on selected words sits above them beside the diagram', async () => {
    test.setTimeout(30_000)
    const page = await open(SEQ, 1440, 900)
    // Select words in the entry line just above the diagram: the Comment button sits above them.
    const sel = await page.evaluate<{ l: number; t: number; w: number }>(`(() => {
      const el = document.querySelector('#left .trace-input'); const text = [...el.childNodes].find((n) => n.nodeType === 3 && n.textContent.trim())
      const r = document.createRange(); r.setStart(text, 1); r.setEnd(text, 20)
      getSelection().removeAllRanges(); getSelection().addRange(r)
      const b = r.getBoundingClientRect(); return { l: b.left, t: b.top, w: b.width }
    })()`)
    await page.waitForFunction(`!document.querySelector('#anno').hidden`)
    const anno = await page.evaluate<{ b: number; c: number }>(
      `(() => { const b = document.querySelector('#anno').getBoundingClientRect(); return { b: b.bottom, c: b.left + b.width / 2 } })()`,
    )
    expect(Math.abs(anno.b - (sel.t - 8))).toBeLessThanOrEqual(2)
    expect(Math.abs(anno.c - (sel.l + sel.w / 2))).toBeLessThanOrEqual(2)
    await page.close()
  })

  test('no sideways page scroll with the pane open at 1280 x 800, or at 390 x 844', async () => {
    test.setTimeout(30_000)
    const page = await open(SEQ, 1280, 800)
    await page.click(`#left [data-node="${STEP}"]`, { force: true })
    await page.waitForFunction(`document.body.classList.contains('right-open')`)
    expect(await noPageScroll(page)).toBe(true)
    await page.close()
    const phone = await open(SEQ, 390, 844)
    expect(await noPageScroll(phone)).toBe(true)
    await phone.close()
  })

  const shots = process.env.PARLEY_SHOTS
  const tag = process.env.PARLEY_SHOTS_TAG ?? 'after'
  test('screenshots', async () => {
    test.skip(!shots)
    test.setTimeout(120_000)
    mkdirSync(shots!, { recursive: true })
    const shoot = (page: Page, name: string, theme: string) =>
      page.screenshot({ path: join(shots!, `diagram-zoom--${name}--${tag}--${theme}.png`) })
    for (const theme of ['light', 'dark'] as const) {
      for (const [name, w, h, paneOpen] of [
        ['inline-1440', 1440, 900, false],
        ['inline-1280-pane', 1280, 800, true],
        ['inline-390', 390, 844, false],
      ] as const) {
        const page = await open(SEQ, w, h, theme)
        if (paneOpen) {
          await page.click(`#left [data-node="${STEP}"]`, { force: true })
          await page.waitForFunction(`document.body.classList.contains('right-open')`)
        }
        await page.evaluate(
          `document.querySelector('#left .diagram-wrap').scrollIntoView({ block: 'center' })`,
        )
        await sleep(300)
        await shoot(page, name, theme)
        await page.close()
      }
      const page = await open(SEQ, 1280, 800, theme)
      await page.click('.diagram-wrap .expand', { force: true })
      await page.waitForFunction(`!document.querySelector('#lightbox').hidden`)
      await page.click(`#lightbox [data-select="${STEP}"]`, { force: true })
      await page.waitForFunction(`document.body.classList.contains('right-open')`)
      await sleep(300)
      await shoot(page, 'expanded-1280-pane', theme)
      if (tag !== 'before') {
        // About 2x: three Ctrl+wheel notches at the stage's centre; then a drag.
        const [cx, cy] = await stageCentre(page)
        await page.mouse.move(cx, cy)
        await page.keyboard.down('Control')
        for (let i = 0; i < 3; i++) await page.mouse.wheel(0, -100)
        await page.keyboard.up('Control')
        await page.mouse.down()
        await page.mouse.move(cx - 160, cy + 60, { steps: 6 })
        await page.mouse.up()
        await sleep(200)
        await shoot(page, 'expanded-zoom-200', theme)
      }
      await page.close()
      const phone = await open(SEQ, 390, 844, theme)
      await phone.click('.diagram-wrap .expand', { force: true })
      await phone.waitForFunction(`!document.querySelector('#lightbox').hidden`)
      await sleep(300)
      await shoot(phone, 'expanded-390', theme)
      await phone.close()
    }
  })
})
