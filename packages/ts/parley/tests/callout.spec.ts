/**
 * The callout: selecting a part of a drawing opens its detail under that part, in the reading and
 * in the expanded figure. Covers where it sits, what Esc, Enter and Tab do, the index under the
 * drawing, Show in page, printing, a rewrite of the document, a phone, and a page with no script.
 */
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { type Browser, chromium, expect, type Page, test } from '@playwright/test'

import { startServer, type Server } from '../src/commands/serve.ts'
import { type Comment, emptyAnswers } from '../src/lib/doc.ts'
import { cspSafe } from './csp-wait.ts'
import { dragOver, SETTLED } from './panes.ts'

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
  for (const id of ['flow', 'edited', 'quoted', 'older']) {
    writeFileSync(join(base, `${id}.json`), JSON.stringify(doc(id)))
    writeFileSync(
      join(base, `${id}.answers.json`),
      JSON.stringify({ ...emptyAnswers(id), settings: { intro: AT }, comments: COMMENTS }),
    )
  }
  // As saved before a detail's words were its item's: on the block, told apart by the words around them.
  const selector = {
    type: 'TextQuoteSelector' as const,
    exact: 'story',
    prefix: 'The full ',
    suffix: ' of step 3.',
  }
  writeFileSync(
    join(base, 'older.answers.json'),
    JSON.stringify({
      ...emptyAnswers('older'),
      settings: { intro: AT },
      comments: [{ id: 'b1', node: 'steps', selector, text: 'On the story', at: AT, sent: AT }],
    }),
  )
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
  await expect(node(page, 's2')).toHaveAttribute('aria-controls', 'callout')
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

for (const width of [390, 1280])
  test(`it follows its step when the drawing scrolls sideways, ${width} px`, async () => {
    const page = await open(width)
    // No drawing here is wide enough to scroll by itself.
    await page.evaluate(
      `document.querySelector('#left svg.diagram').style.cssText = 'min-width: 2400px; max-width: none'`,
    )
    await node(page, 's2').click()
    await page.waitForFunction(SETTLED)
    const at = () =>
      page.evaluate<{ mid: number; tip: number }>(`(() => {
        const a = document.querySelector(${JSON.stringify(NODE('s2'))}).getBoundingClientRect()
        const p = document.querySelector('.node-pop'), b = p.getBoundingClientRect()
        return { mid: (a.left + a.right) / 2, tip: b.left + parseFloat(p.style.getPropertyValue('--tip')) }
      })()`)
    const before = await at()
    expect(Math.abs(before.tip - before.mid)).toBeLessThan(3)
    // Measured two frames after the scroll: the callout moves with the step, not on a later redraw.
    await page.evaluate(`(async () => {
      document.querySelector('#left .diagram-scroll').scrollLeft += 60
      for (let i = 0; i < 2; i++) await new Promise((r) => requestAnimationFrame(r))
      const a = document.querySelector(${JSON.stringify(NODE('s2'))}).getBoundingClientRect()
      const p = document.querySelector('.node-pop')
      window.after = { mid: (a.left + a.right) / 2, tip: p.getBoundingClientRect().left + parseFloat(p.style.getPropertyValue('--tip')) }
    })()`)
    const after = await page.evaluate<{ mid: number; tip: number }>('window.after')
    expect(Math.round(before.mid - after.mid)).toBe(60)
    expect(Math.abs(after.tip - after.mid)).toBeLessThan(3)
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

/** Select the first words of the open callout's detail, comment on them, and give back the saved comment. */
async function quote(page: Page, id: string, text: string): Promise<Comment> {
  // The page may still be moving the reading to the callout: the drag needs it to stay where it is.
  await page.waitForFunction(SETTLED)
  await page.evaluate(`new Promise((done) => {
    let last = '', same = 0
    const look = () => {
      const b = document.querySelector('.node-pop .more-body').getBoundingClientRect(), now = [b.left, b.top] + ''
      same = now === last ? same + 1 : 0; last = now
      if (same > 9) done(); else requestAnimationFrame(look)
    }
    look()
  })`)
  await dragOver(page, '.node-pop .more-body')
  await page.locator('#anno-start').click()
  await page.locator('#composer textarea').fill(text)
  await page.locator('#composer button[value="send"]').click()
  const read = () =>
    (
      JSON.parse(readFileSync(join(base, `${id}.answers.json`), 'utf8')) as { comments: Comment[] }
    ).comments.find((c) => c.text === text)
  await expect.poll(() => !!read()).toBe(true)
  return read()!
}
const paintedInPop = (page: Page) =>
  page.evaluate<boolean>(
    `[...CSS.highlights.get('parley-anno'), ...CSS.highlights.get('parley-anno-hot')].some((r) => !!r.startContainer.parentElement.closest('.node-pop'))`,
  )

test('words quoted in a callout are the step’s, and Show in page opens it on them again', async () => {
  const page = await open(1280, 'quoted')
  await node(page, 's2').click()
  const c = await quote(page, 'quoted', 'About these words')
  expect(c.node).toBe('s2')
  expect(c.selector).toMatchObject({ type: 'TextQuoteSelector' })
  expect(await paintedInPop(page)).toBe(true)
  await page.locator('[data-pop-close]').click()
  await expect(pop(page)).toHaveCount(0)
  await page.evaluate(`(() => {
    const b = document.createElement('button'); b.dataset.show = 't:${c.id}'
    document.querySelector('#right').append(b); b.click(); b.remove()
  })()`)
  await expect(pop(page)).toContainText('The full story of step 2.')
  expect(await paintedInPop(page)).toBe(true)
  await page.close()
})

test('words quoted in the expanded figure are the step’s too', async () => {
  const page = await open(1280, 'quoted')
  await page.click('.diagram-wrap .expand')
  await page.locator('#lightbox [data-select="s4"]').click()
  expect((await quote(page, 'quoted', 'From the figure')).node).toBe('s4')
  await page.close()
})

test('a quote saved on the whole block still finds its words in a detail, with the callout open or closed', async () => {
  const page = await open(1280, 'older')
  const found = () =>
    page.evaluate<string[]>(
      `[...CSS.highlights.get('parley-anno')].map((r) => r.toString() + '|' + (r.startContainer.parentElement.closest('.node-pop') ? 'callout' : r.startContainer.parentElement.closest('.more')?.dataset.more))`,
    )
  expect(await found()).toEqual(['story|s3'])
  await node(page, 's3').click()
  await expect(pop(page)).toHaveCount(1)
  expect(await found()).toEqual(['story|callout'])
  await page.locator('[data-pop-close]').click()
  expect(await found()).toEqual(['story|s3'])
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
