/**
 * The callout: selecting a part of a drawing opens its detail under that part, in the reading and
 * in the expanded figure. Covers where it sits, what Esc, Enter and Tab do, the index under the
 * drawing, Show in page, printing, a rewrite of the document, a phone, and a page with no script.
 */
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { type Browser, chromium, expect, type Page, test } from '@playwright/test'

import { startServer, type Server } from '../src/commands/serve.ts'
import { type Comment, emptyAnswers } from '../src/lib/doc.ts'
import { cspSafe } from './csp-wait.ts'

const AT = '2026-10-20T10:00:00.000Z'
const PX =
  'data:image/svg+xml,%3Csvg xmlns=%22http://www.w3.org/2000/svg%22 width=%22600%22 height=%22300%22%3E%3Crect width=%22600%22 height=%22300%22 fill=%22%23888%22/%3E%3C/svg%3E'
const steps = (n: number) =>
  Array.from({ length: n }, (_, i) => ({
    id: `s${i}`,
    title: `Step ${i}`,
    lane: 'ops',
    summary: `What step ${i} does.`,
    detail: `The full story of step ${i}.`,
    ...(i + 1 < n ? { next: [{ to: `s${i + 1}` }] } : {}),
  }))
const doc = (id: string, n = 7) => ({
  id,
  title: 'A flow',
  blocks: [
    { id: 'intro', type: 'prose', title: 'Why', text: 'The order of the steps matters.' },
    {
      id: 'steps',
      type: 'workflow',
      title: 'Steps',
      lanes: [{ id: 'ops', title: 'Ops', detail: 'The people on call.' }],
      steps: steps(n),
    },
    {
      id: 'shot',
      type: 'figure',
      src: PX,
      alt: 'a grey box',
      regions: [
        {
          id: 'top',
          title: 'Top bar',
          detail: 'Holds the search box.',
          box: { x: 0.1, y: 0.1, w: 0.3, h: 0.2 },
        },
      ],
    },
  ],
  questions: [
    {
      id: 'q',
      prompt: 'Is step 3 right?',
      about: 's3',
      kind: 'single',
      options: [
        { id: 'yes', title: 'Yes' },
        { id: 'no', title: 'No' },
      ],
    },
  ],
})
const COMMENTS: Comment[] = [{ id: 'c5', node: 's5', text: 'About step five', at: AT, sent: AT }]

let browser: Browser
let base: string
let server: Server
let port = 0
test.beforeAll(async () => {
  browser = await chromium.launch()
  base = mkdtempSync(join(tmpdir(), 'parley-callout-'))
  for (const id of ['flow', 'edited']) {
    writeFileSync(join(base, `${id}.json`), JSON.stringify(doc(id)))
    writeFileSync(
      join(base, `${id}.answers.json`),
      JSON.stringify({ ...emptyAnswers(id), settings: { intro: AT }, comments: COMMENTS }),
    )
  }
  server = startServer({ dir: base, port: 0 })
  port = await server.ready
})
test.afterAll(async () => {
  await browser?.close()
  await server?.close()
  rmSync(base, { recursive: true, force: true })
})
test.describe.configure({ timeout: 45_000 })

async function open(width = 1280, id = 'flow'): Promise<Page> {
  const page = cspSafe(await browser.newPage({ viewport: { width, height: 844 } })) as Page
  await page.goto(`http://127.0.0.1:${port}/d/${id}`)
  await page.waitForFunction(
    `document.querySelector('#persist')?.textContent === 'saved to server'`,
  )
  return page
}
const pop = (page: Page) => page.locator('.node-pop')
const node = (page: Page, id: string) => page.locator(`#left svg [data-node="${id}"]`)
/** The gap from the part's bottom edge to the callout, the callout's box, and the part's middle. */
const place = (page: Page, sel: string) =>
  page.evaluate<{ gap: number; left: number; right: number; width: number; mid: number }>(`(() => {
    const a = document.querySelector(${JSON.stringify(sel)}).getBoundingClientRect()
    const p = document.querySelector('.node-pop').getBoundingClientRect()
    return { gap: p.top - a.bottom, left: p.left, right: p.right, width: p.width, mid: (a.left + a.right) / 2 }
  })()`)
const NODE = (id: string) => `#left svg [data-node="${id}"]`

test('a step opens its detail under it, once on the page, and says so', async () => {
  const page = await open()
  await expect(node(page, 's2')).toHaveAttribute('aria-expanded', 'false')
  await node(page, 's2').click()
  const box = page.getByRole('region', { name: '3. Step 2' })
  await expect(box).toBeVisible()
  await expect(box).toContainText('The full story of step 2.')
  await expect(page.getByText('The full story of step 2.')).toHaveCount(1)
  await expect(node(page, 's2')).toHaveAttribute('aria-expanded', 'true')
  await expect(node(page, 's2')).toHaveAttribute('aria-controls', 'node-pop')
  const at = await place(page, NODE('s2'))
  expect(at.gap).toBeGreaterThan(5)
  expect(at.gap).toBeLessThan(15)
  expect(at.left).toBeLessThan(at.mid)
  expect(at.right).toBeGreaterThan(at.mid)
  // A mouse press leaves the focus where it was.
  expect(await page.evaluate(`!!document.activeElement.closest('.node-pop')`)).toBe(false)
  await box.locator('[data-pop-close]').click()
  await expect(pop(page)).toHaveCount(0)
  await expect(node(page, 's2')).toHaveAttribute('aria-expanded', 'false')
  expect(await page.locator('#more-s2 .more-body').textContent()).toContain(
    'The full story of step 2.',
  )
  await page.close()
})

test('Enter goes into the callout, and Esc closes it, returns the focus and keeps the selection', async () => {
  const page = await open()
  await node(page, 's1').focus()
  await page.keyboard.press('Enter')
  await expect(pop(page)).toBeFocused()
  await page.keyboard.press('Tab')
  expect(await page.evaluate(`!!document.activeElement.closest('.node-pop')`)).toBe(true)
  await page.keyboard.press('Escape')
  await expect(pop(page)).toHaveCount(0)
  await expect(node(page, 's1')).toBeFocused()
  await expect(node(page, 's1')).toHaveClass(/\bon\b/)
  await page.keyboard.press('Escape')
  await expect(node(page, 's1')).not.toHaveClass(/\bon\b/)
  await page.close()
})

test('a link in the callout moves it to the next step, and the focus stays in it', async () => {
  const page = await open()
  await node(page, 's1').focus()
  await page.keyboard.press('Enter')
  await pop(page).locator('[data-select="s2"]').first().focus()
  await page.keyboard.press('Enter')
  await expect(pop(page)).toContainText('The full story of step 2.')
  await expect(pop(page)).toHaveCount(1)
  await expect(pop(page)).toBeFocused()
  expect(await page.locator('#more-s1 .more-body').count()).toBe(1)
  await page.close()
})

test('the index under the drawing opens the callout at the step, not the fold', async () => {
  const page = await open()
  await page.locator('#more-s4 > summary').click()
  await expect(pop(page)).toContainText('The full story of step 4.')
  await expect(page.locator('#more-s4')).not.toHaveAttribute('open', '')
  await expect(node(page, 's4')).toBeInViewport()
  await expect(pop(page)).toBeInViewport()
  await page.close()
})

test('Show in page for a thread and a question on a step opens the callout there', async () => {
  const page = await open()
  for (const [kind, id, step] of [
    ['t', 'c5', 's5'],
    ['q', 'q', 's3'],
  ] as const) {
    await page.evaluate(`(() => {
      const b = document.createElement('button'); b.dataset.show = '${kind}:${id}'
      document.querySelector('#right').append(b); b.click(); b.remove()
    })()`)
    await expect(pop(page)).toContainText(`The full story of step ${step.slice(1)}.`)
    await expect(node(page, step)).toBeInViewport()
  }
  await page.close()
})

test('a figure region opens a callout with its own detail', async () => {
  const page = await open()
  const region = page.locator('#left .rg').first()
  await region.click()
  await expect(pop(page)).toContainText('Holds the search box.')
  const at = await place(page, '#left .rg')
  expect(at.gap).toBeGreaterThan(5)
  expect(at.gap).toBeLessThan(15)
  await page.keyboard.press('Escape')
  await expect(pop(page)).toHaveCount(0)
  await expect(page.locator('#left .rg-table')).toContainText('Holds the search box.')
  await page.close()
})

test('it follows its step when the window changes size, and fills the width on a phone', async () => {
  const page = await open()
  await node(page, 's2').click()
  await page.setViewportSize({ width: 390, height: 844 })
  await expect
    .poll(async () => {
      const at = await place(page, NODE('s2'))
      return at.gap > 5 && at.gap < 15 && at.left >= 0 && at.right <= 390 && at.width > 280
    })
    .toBe(true)
  await page.close()
})

test('printing puts every detail back in its fold, and the callout returns after', async () => {
  const page = await open()
  await node(page, 's2').click()
  await page.evaluate(`window.dispatchEvent(new Event('beforeprint'))`)
  await expect(pop(page)).toHaveCount(0)
  expect(
    await page.evaluate(
      `[...document.querySelectorAll('#left .mores > .more')].every((d) => d.open && d.querySelector('.more-body'))`,
    ),
  ).toBe(true)
  await page.evaluate(`window.dispatchEvent(new Event('afterprint'))`)
  await expect(pop(page)).toContainText('The full story of step 2.')
  await expect(page.locator('#left .mores > .more[open]')).toHaveCount(0)
  await page.close()
})

test('a rewrite keeps the callout of a step that stays, and closes that of one it removes', async () => {
  const page = await open(1280, 'edited')
  await node(page, 's5').click()
  await expect(pop(page)).toContainText('The full story of step 5.')
  writeFileSync(join(base, 'edited.json'), JSON.stringify(doc('edited', 6)))
  await expect(node(page, 's6')).toHaveCount(0)
  await expect(pop(page)).toHaveCount(1)
  await expect(pop(page)).toContainText('The full story of step 5.')
  writeFileSync(join(base, 'edited.json'), JSON.stringify(doc('edited', 4)))
  await expect(node(page, 's5')).toHaveCount(0)
  await expect(pop(page)).toHaveCount(0)
  await page.close()
})

test('in the expanded figure the callout opens there, follows the zoom, and Esc closes it first', async () => {
  const page = await open()
  await page.click('.diagram-wrap .expand')
  const step = page.locator('#lightbox [data-select="s2"]')
  await step.click()
  const box = page.locator('#lightbox .node-pop')
  await expect(box).toContainText('The full story of step 2.')
  const before = await box.boundingBox()
  await page.locator('#lightbox .lb-bar button').nth(1).click()
  await expect
    .poll(async () => {
      const now = await box.boundingBox()
      return !!now && !!before && (now.x !== before.x || now.y !== before.y)
    })
    .toBe(true)
  await page.keyboard.press('Escape')
  await expect(box).toHaveCount(0)
  await expect(page.locator('#lightbox')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.locator('#lightbox')).toBeHidden()
  await page.close()
})

test('with no script the details stay in folds that open', async () => {
  const context = await browser.newContext({ javaScriptEnabled: false })
  const page = await context.newPage()
  await page.goto(`http://127.0.0.1:${port}/d/flow`)
  await page.locator('#more-s2 > summary').click()
  await expect(page.locator('#more-s2 .more-body')).toBeVisible()
  await expect(page.locator('#left .at-node')).toHaveCount(0)
  await context.close()
})
