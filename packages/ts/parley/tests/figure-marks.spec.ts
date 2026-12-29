/**
 * The line and the pins beside an expanded diagram: the line's marks still name themselves and
 * open, a mark on a step of the open diagram pans to that step, any other closes the diagram and
 * goes to its place, and the steps carry their pins. Then the tip of a cut label.
 */
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { type Browser, chromium, expect, type Page, test } from '@playwright/test'

import { startServer, type Server } from '../src/commands/serve.ts'
import { type Comment, emptyAnswers } from '../src/lib/doc.ts'
import { cspSafe } from './csp-wait.ts'

const ID = 'flow'
const AT = '2026-10-20T10:00:00.000Z'
const LONG =
  'Write the new status for every order in the batch, then tell the report job to start again'
const DOC = {
  id: ID,
  title: 'A flow',
  blocks: [
    { id: 'intro', type: 'prose', title: 'Why', text: 'The order of the steps matters.' },
    {
      id: 'steps',
      type: 'workflow',
      title: 'Steps',
      lanes: [{ id: 'ops', title: 'Ops' }],
      steps: Array.from({ length: 9 }, (_, i) => ({
        id: `s${i}`,
        title: i === 1 ? LONG : `Step ${i}`,
        lane: 'ops',
        summary: `What step ${i} does.`,
      })),
    },
  ],
  questions: [
    {
      id: 'q',
      prompt: 'Which day?',
      kind: 'single',
      options: [
        { id: 'mon', title: 'Monday' },
        { id: 'tue', title: 'Tuesday' },
      ],
    },
  ],
}
const on = (id: string, node: string): Comment => ({
  id,
  node,
  text: `About ${node}`,
  at: AT,
  sent: AT,
})
const COMMENTS = [on('far', 'intro'), on('c7', 's7')]

let browser: Browser
let base: string
let server: Server
let port = 0
test.beforeAll(async () => {
  browser = await chromium.launch()
  base = mkdtempSync(join(tmpdir(), 'parley-figure-marks-'))
  writeFileSync(join(base, `${ID}.json`), JSON.stringify(DOC))
  writeFileSync(
    join(base, `${ID}.answers.json`),
    JSON.stringify({ ...emptyAnswers(ID), settings: { intro: AT }, comments: COMMENTS }),
  )
  server = startServer({ dir: base, port: 0 })
  port = await server.ready
})
test.afterAll(async () => {
  await server?.close()
  await browser?.close()
  rmSync(base, { recursive: true, force: true })
})
test.describe.configure({ timeout: 45_000 })

async function open(width = 1280): Promise<Page> {
  const page = cspSafe(await browser.newPage({ viewport: { width, height: 844 } })) as Page
  await page.goto(`http://127.0.0.1:${port}/d/${ID}`)
  await page.waitForFunction(
    `document.querySelector('#persist').textContent === 'saved to server' && document.querySelectorAll('.line-mark').length === 3`,
  )
  return page
}
async function expanded(width?: number): Promise<Page> {
  const page = await open(width)
  await page.click('.diagram-wrap .expand')
  await expect(page.locator('#lightbox')).toBeVisible()
  return page
}
const lineMark = async (page: Page, i: number): Promise<[number, number]> => {
  // Read in one step: a redraw of the line replaces its marks.
  await expect(page.locator('.line-mark').nth(i)).toBeVisible()
  return page.evaluate<[number, number]>(
    `(() => { const b = document.querySelectorAll('.line-mark')[${i}].getBoundingClientRect(); return [b.x + b.width / 2, b.y + b.height / 2] })()`,
  )
}
const step = (page: Page, id: string) => page.locator(`#lightbox [data-select="${id}"]`)

test('hover on the line names a mark over the open figure, and the figure keeps clear of the line on top of the backdrop', async () => {
  const page = await expanded()
  const [x, y] = await lineMark(page, 1)
  await page.mouse.move(x, y)
  const tip = page.locator('#line-tip')
  await expect(tip).toHaveText('Thread, 1 message: About s7')
  // The tip is on top, not behind the figure.
  expect(
    await tip.evaluate((t) => {
      const r = t.getBoundingClientRect()
      const style = t as unknown as { style: { pointerEvents: string } }
      style.style.pointerEvents = 'auto'
      const at = t.ownerDocument.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)
      style.style.pointerEvents = ''
      return at === t
    }),
  ).toBe(true)
  const line = (await page.locator('#line').boundingBox())!
  const box = (await page.locator('#lightbox .lb-body').boundingBox())!
  expect(box.x + box.width).toBeLessThanOrEqual(line.x)
  // The backdrop reaches the edge, under the line.
  const backdrop = (await page.locator('#lightbox').boundingBox())!
  expect(backdrop.x + backdrop.width).toBe(1280)
  await page.close()
})

for (const width of [1280, 390])
  test(`a mark on a step of the open diagram pans to it and rings it: ${width}`, async () => {
    const page = await expanded(width)
    // A phone hides the line while a figure is open: the step's pin in the figure opens the mark.
    if (width < 761) {
      await expect(page.locator('#line')).toBeHidden()
      await page.locator('#lightbox .pin').click()
    } else {
      const [x, y] = await lineMark(page, 1)
      await page.mouse.click(x, y)
    }
    await expect(page.locator('#lightbox')).toBeVisible()
    await expect(step(page, 's7')).toHaveClass(/\bon\b/)
    await expect(page.locator('#right .thread-on')).toHaveAttribute('data-comment', 'c7')
    await expect(page.locator('.lb-zoom')).toHaveText(/%$/)
    // In sight: inside the stage, and above a conversation that takes the lower half.
    await expect
      .poll(async () => {
        const at = (await step(page, 's7').boundingBox())!
        const stage = (await page.locator('.lb-stage').boundingBox())!
        const conv = (await page.locator('#conv').boundingBox())!
        const foot = conv.x < 100 ? conv.y : stage.y + stage.height
        return at.y > stage.y && at.y + at.height < foot
      })
      .toBe(true)
    await page.close()
  })

test('on a phone the line hides while a figure is open, and comes back with its marks along it', async () => {
  const page = await expanded(390)
  await expect(page.locator('#line')).toBeHidden()
  const places = () =>
    page.evaluate<number>(
      `new Set([...document.querySelectorAll('.line-mark')].map((m) => m.style.top)).size`,
    )
  // The figure's stage redraws the marks, and a hidden line has no height: they pile at its top.
  await expect.poll(places).toBe(1)
  await page.click('#lightbox > .x-btn')
  await expect(page.locator('#line')).toBeVisible()
  await expect.poll(places).toBe(3)
  await page.close()
})

/** The contrast ratio of two `rgb(…)` colours. */
const contrast = (a: string, b: string) => {
  const lum = (c: string) => {
    const [r, g, b_] = c
      .match(/[\d.]+/g)!
      .slice(0, 3)
      .map((v) => {
        const x = Number(v) / 255
        return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4
      })
    return 0.2126 * r! + 0.7152 * g! + 0.0722 * b_!
  }
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x)
  return (hi! + 0.05) / (lo! + 0.05)
}
/** The colour under the line: the backdrop over the page where the backdrop reaches it, else the page. */
const LINE_COLOURS = `(() => {
  const l = document.querySelector('#line').getBoundingClientRect(), b = document.querySelector('#lightbox').getBoundingClientRect()
  const page = getComputedStyle(document.body).backgroundColor, [r, g, bl] = page.match(/[\\d.]+/g).map(Number)
  const under = b.right > l.left ? 'rgb(' + [r, g, bl].map((v) => v * 0.28).join(', ') + ')' : page
  return { under, view: getComputedStyle(document.querySelector('.line-view')).backgroundColor, mark: getComputedStyle(document.querySelector('.line-mark.t i')).backgroundColor }
})()`

test('in the light theme the line keeps its contrast, on the backdrop and beside a conversation', async () => {
  const page = await open()
  await page.emulateMedia({ colorScheme: 'light' })
  await page.click('.diagram-wrap .expand')
  await expect(page.locator('#lightbox')).toBeVisible()
  for (const beside of [false, true]) {
    if (beside) {
      await step(page, 's7').click()
      await expect(page.locator('body')).toHaveClass(/right-open/)
      // The backdrop now stops at the conversation, and the line is on the page.
      await expect
        .poll(() =>
          page.evaluate<number>(
            `document.querySelector('#lightbox').getBoundingClientRect().right`,
          ),
        )
        .toBeLessThan(1000)
    }
    const c = await page.evaluate<{ under: string; view: string; mark: string }>(LINE_COLOURS)
    expect(contrast(c.view, c.under), `view ${JSON.stringify(c)}`).toBeGreaterThanOrEqual(3)
    expect(contrast(c.mark, c.under), `mark ${JSON.stringify(c)}`).toBeGreaterThanOrEqual(3)
  }
  await page.close()
})

test('a mark on another part of the page closes the figure and goes there', async () => {
  const page = await expanded()
  const [x, y] = await lineMark(page, 0)
  await page.mouse.click(x, y)
  await expect(page.locator('#lightbox')).toBeHidden()
  await expect(page.locator('#right .thread-on')).toHaveAttribute('data-comment', 'far')
  await expect(page.locator('#left [data-node="intro"]')).toHaveClass(/goto-flash/)
  await page.close()
})

test('a step has its pin in the open figure; it follows the zoom and opens the thread', async () => {
  const page = await expanded()
  const pin = page.locator('#lightbox .pin')
  await expect(pin).toHaveCount(1)
  const off = async () => {
    const p = await pin.boundingBox()
    const s = await step(page, 's7').boundingBox()
    // A redraw replaces the pin, so for a moment there is none; the poll then asks again.
    if (!p || !s) return Infinity
    return Math.round(Math.hypot(p.x + 9 - (s.x + s.width), p.y + 9 - s.y))
  }
  await expect.poll(off).toBeLessThan(6)
  await page.click('[data-zoom="+"]')
  // Pins are redrawn in the frame after the zoom.
  await expect.poll(off).toBeLessThan(6)
  await page.click('[data-zoom="0"]')
  await expect.poll(off).toBeLessThan(6)
  await pin.click()
  await expect(page.locator('#lightbox')).toBeVisible()
  await expect(page.locator('#right .thread-on')).toHaveAttribute('data-comment', 'c7')
  await page.close()
})

test('the new-thread form shows its step in the open figure, and the figure stays open', async () => {
  const page = await expanded()
  await step(page, 's7').click()
  await page.click('#comment-here')
  await page.keyboard.type('Why here?')
  await page.click('#composer-show')
  await expect(step(page, 's7')).toHaveClass(/goto-flash/)
  await expect(page.locator('#lightbox')).toBeVisible()
  await expect(page.locator('#composer textarea')).toHaveValue('Why here?')
  await page.close()
})

test('with the focus on a choice, + and - still zoom and the arrow keys still change the choice', async () => {
  const page = await expanded()
  await page.evaluate(
    `document.querySelector('.question input[type="radio"]').closest('#conv') && document.querySelector('#tab-questions').click()`,
  )
  await page.evaluate(
    `document.body.classList.contains('right-open') || document.querySelector('#talk').click()`,
  )
  const radio = page.locator('.question input[value="mon"]')
  await radio.focus()
  await page.keyboard.press('+')
  await expect(page.locator('.lb-zoom')).toHaveText('125%')
  const view = () => page.locator('.lb-stage svg').getAttribute('viewBox')
  const was = await view()
  await page.keyboard.press('ArrowDown')
  await expect(page.locator('.question input[value="tue"]')).toBeFocused()
  expect(await view()).toBe(was)
  await page.keyboard.press('-')
  await expect(page.locator('.lb-zoom')).toHaveText('Fitted')
  await page.close()
})

test('a cut label has the page’s own tip, which goes with the pointer and with a scroll', async () => {
  const page = await open()
  const tip = page.locator('#line-tip')
  await page.locator('#left [data-node="s1"]').hover()
  await expect(tip).toHaveText(new RegExp(`^2\\. ${LONG}`))
  await page.locator('#left [data-node="s2"]').hover()
  await expect(tip).toBeHidden()
  await page.locator('#left [data-node="s1"]').hover()
  await expect(tip).toBeVisible()
  await page.mouse.wheel(0, 300)
  await expect(tip).toBeHidden()
  // Its name is whole whether or not its words are cut.
  await expect(page.locator('#left [data-node="s1"]')).toHaveAttribute('aria-label', `2. ${LONG}`)
  await page.close()
})
