/**
 * The Buttons setting: icons, words or both on every control. In each mode every control has an
 * icon, a word that names it and a title, and nothing is cut or covered, on a wide screen and a
 * phone, in both styles.
 */
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { type Browser, chromium, expect, type Page, test } from '@playwright/test'

import { startServer, type Server } from '../src/commands/serve.ts'
import { type Comment, emptyAnswers } from '../src/lib/doc.ts'
import { cspSafe } from './csp-wait.ts'
import { openThread, SETTLED, showTab } from './panes.ts'

const DOC = 'orders-design-review'
const AT = '2026-10-20T10:00:00.000Z'
const LATER = '2026-10-20T10:04:00.000Z'
const COMMENTS: Comment[] = [
  {
    id: 'c1',
    node: 'customers',
    text: 'Is this measured?',
    at: AT,
    sent: AT,
    replies: [{ id: 'r1', from: 'agent', text: 'On the replica.', at: LATER }],
  },
  { id: 'c2', node: 'orders', text: 'How long is the lock?', at: AT, sent: AT },
  { id: 'draft', node: 'op-type', text: 'A note', at: AT },
]
const MODES = ['icons', 'labels', 'both'] as const

let browser: Browser
let base: string
let server: Server
let port = 0
test.beforeAll(async () => {
  browser = await chromium.launch()
  base = mkdtempSync(join(tmpdir(), 'parley-buttons-'))
  mkdirSync(join(base, 'docs'))
  copyFileSync(
    join(import.meta.dirname, '..', 'examples', 'sql', `${DOC}.json`),
    join(base, 'docs', `${DOC}.json`),
  )
  writeFileSync(
    join(base, 'docs', `${DOC}.answers.json`),
    JSON.stringify({ ...emptyAnswers(DOC), settings: { intro: AT }, comments: COMMENTS }),
  )
  server = startServer({ dir: join(base, 'docs'), port: 0, root: base })
  port = await server.ready
})
test.afterAll(async () => {
  await server?.close()
  await browser?.close()
  rmSync(base, { recursive: true, force: true })
})
test.describe.configure({ timeout: 45_000 })

async function open(
  mode: string,
  { width = 1280, style = 'islands', text = 'normal' } = {},
): Promise<Page> {
  const context = await browser.newContext({ viewport: { width, height: 844 } })
  const page = cspSafe(await context.newPage()) as Page
  await page.addInitScript(
    `localStorage.setItem('parley:style', '${style}'); localStorage.setItem('parley:text', '${text}'); localStorage.getItem('parley:buttons') || localStorage.setItem('parley:buttons', '${mode}')`,
  )
  await page.goto(`http://127.0.0.1:${port}/d/${DOC}`)
  await page.waitForFunction(
    `document.querySelector('#persist').textContent === 'saved to server' && document.querySelector('.pin.t')`,
  )
  return page
}

/** Buttons the setting leaves alone: rows, filters, marks, pins, and the choices inside a setting. */
const NOT =
  '[role="radio"], .filter, .pin, .line-mark, .thread-open, #island-bar, #nav button, #left .badge, .legend-toggle'

/** What is wrong with the controls on screen: no icon, word or title, the wrong part shown, or cut or covered. */
const faults = (page: Page, mode: string) =>
  page.evaluate<string[]>(`(() => {
    const SURFACE = '.pane, .sheet, #island, #corner, .conv', out = [], shown = (e) => { if (!e) return false; const r = e.getBoundingClientRect(); return r.width > 1.5 && r.height > 1.5; };
    for (const b of document.querySelectorAll('button')) {
      if (b.matches('${NOT}') || !b.checkVisibility({ visibilityProperty: true, opacityProperty: true })) continue;
      const name = b.id || b.className + ' ' + b.textContent.trim().slice(0, 20), ic = b.querySelector('.ic'), w = [...b.querySelectorAll('.w')];
      if (!ic || !w.length || !w.some((x) => x.textContent.trim())) { out.push(name + ': no icon or no word'); continue; }
      if (!b.title) out.push(name + ': no title');
      if (shown(ic) !== ${mode !== 'labels'}) out.push(name + ': the icon');
      const always = !!b.closest('.say');
      if (w.some(shown) !== (always || ${mode !== 'icons'})) out.push(name + ': the word');
      const r = b.getBoundingClientRect();
      if (b.scrollWidth > b.clientWidth + 1) out.push(name + ': its words are cut');
      if (r.left < -0.5 || r.right > innerWidth + 0.5) out.push(name + ': off the screen');
      const surface = b.closest(SURFACE);
      for (const x of surface ? surface.querySelectorAll('button') : []) {
        // One in a list of its own may be scrolled out of sight behind this one.
        if (x === b || x.closest(SURFACE) !== surface || !x.checkVisibility({ visibilityProperty: true, opacityProperty: true })) continue;
        const o = x.getBoundingClientRect();
        if (Math.min(r.right, o.right) - Math.max(r.left, o.left) > 1 && Math.min(r.bottom, o.bottom) - Math.max(r.top, o.top) > 1) out.push(name + ': over ' + (x.id || x.className));
      }
      const y = r.top + r.height / 2, x = r.left + r.width / 2, at = document.elementFromPoint(x, y), pane = surface;
      if (pane && y > 0 && y < innerHeight && at && !b.contains(at) && pane.contains(at) && !at.contains(b)) out.push(name + ': covered by ' + (at.id || at.className));
    }
    return [...new Set(out)];
  })()`)

for (const mode of MODES)
  for (const [style, width, text] of [
    ['islands', 1280, 'normal'],
    ['bars', 1280, 'normal'],
    ['islands', 390, 'normal'],
    ['bars', 390, 'normal'],
    // Wider words, as another system's font has them too.
    ['islands', 390, 'large'],
    ['bars', 390, 'large'],
  ] as const)
    test(`every control has its icon and its word, and fits: ${mode}, ${style}, ${width}, ${text} text`, async () => {
      const page = await open(mode, { style, width, text })
      const ok = async (where: string) => {
        await page.waitForFunction(SETTLED)
        expect(await faults(page, mode), where).toEqual([])
      }
      if (!(await page.locator('#conv').isVisible())) await page.click('#talk')
      await showTab(page, 'threads')
      await ok('the list')
      await openThread(page, 'c1')
      await ok('an open thread')
      await openThread(page, 'draft')
      await ok('a draft')
      await page.keyboard.press('Escape')
      await page.evaluate(
        `document.querySelector('#left [data-node="op-type"]').click(); document.querySelector('#comment-here').click()`,
      )
      await expect(page.locator('#composer')).toBeVisible()
      await ok('a new thread')
      await page.keyboard.press('Escape')
      await showTab(page, 'questions')
      await ok('the questions')
      await showTab(page, 'doc')
      await ok('the chat')
      await page.click('#corner-btn')
      await ok('the corner')
      await page.keyboard.press('Escape')
      await page.click('#island-bar')
      await ok('the status')
      await page.click('#finish')
      await ok('the finish sheet')
      await page.context().close()
    })

test('icons: every button beside a send, a delete or the verdict keeps its word', async () => {
  const page = await open('icons')
  // By what each one does, not by its class: the class is what is tested.
  const worded = async (surface: string, buttons: string[]) => {
    await page.waitForFunction(SETTLED)
    const seen = await page.evaluate<string[]>(
      `[...document.querySelectorAll('${surface} button')].filter((b) => b.checkVisibility({ visibilityProperty: true })).map((b) => b.innerText.trim().replace(/\\s+/g, ' ') + ([...b.querySelectorAll('.w')].some((w) => w.getBoundingClientRect().width > 1.5) ? '' : ': no word'))`,
    )
    expect(seen, surface).toEqual(buttons)
  }
  await page.click('#island-bar')
  await worded('.island-acts', [
    '1 new reply',
    '1 not marked seen',
    'Send 1 draft',
    'Finish review',
  ])
  await page.click('#finish')
  await worded('#finish-sheet', ['Close', 'Cancel', 'Request changes', 'Approve'])
  await page.keyboard.press('Escape')
  if (!(await page.locator('#conv').isVisible())) await page.click('#talk')
  await openThread(page, 'c1')
  await worded('#right .thread-on .reply-form', ['Reply', 'Mark seen'])
  await worded('#right .thread-on .foot', ['Delete thread'])
  await openThread(page, 'draft')
  await worded('#right .thread-on .foot', ['Delete draft', 'Send to agent'])
  await page.keyboard.press('Escape')
  await page.evaluate(
    `document.querySelector('#left [data-node="op-type"]').click(); document.querySelector('#comment-here').click()`,
  )
  await worded('#composer .form-row', ['Cancel', 'Save draft', 'Send to agent'])
  await page.context().close()
})

test('it is kept in this browser, and the corner, Settings and the palette all set it', async () => {
  const page = await open('icons')
  const mode = () => page.evaluate<string>(`document.documentElement.dataset.buttons || 'icons'`)
  await page.click('#corner-btn')
  await page.click('#corner-more [data-buttons-choice="labels"]')
  expect(await mode()).toBe('labels')
  await page.reload()
  await page.waitForFunction(`document.querySelector('.pin.t')`)
  expect(await mode()).toBe('labels')
  await expect(page.locator('#buttons [data-buttons-choice="labels"]')).toHaveAttribute(
    'aria-checked',
    'true',
  )
  await page.keyboard.press('ControlOrMeta+k')
  await page.keyboard.type('Buttons: Both')
  await page.keyboard.press('Enter')
  expect(await mode()).toBe('both')
  await page.context().close()
})

test('with icons only, a count and a pressed state still show', async () => {
  const page = await open('icons')
  await page.click('#island-bar')
  await expect(page.locator('#send-all .ctl-n')).toBeVisible()
  await expect(page.locator('#send-all')).toHaveText('Send 1 draft')
  await page.keyboard.press('Escape')
  if (!(await page.locator('#conv').isVisible())) await page.click('#talk')
  await showTab(page, 'threads')
  await openThread(page, 'c1')
  const seen = page.locator('#right .thread-on .ack')
  const fill = () =>
    seen.evaluate((e) => e.ownerDocument.defaultView!.getComputedStyle(e).backgroundColor)
  const was = await fill()
  await seen.click()
  await expect(seen).toHaveAttribute('aria-pressed', 'true')
  await page.mouse.move(5, 5)
  expect(await fill()).not.toBe(was)
  await expect(seen).toHaveAccessibleName('Seen')
  await page.context().close()
})

test('touch: each fold-out has a close button in sight; with a mouse there is none', async () => {
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
  })
  const page = cspSafe(await context.newPage()) as Page
  await page.goto(`http://127.0.0.1:${port}/d/${DOC}`)
  await page.waitForFunction(`document.querySelector('.pin.t')`)
  for (const [button, sheet] of [
    ['#corner-btn', '#corner-more'],
    ['#island-bar', '#island-more'],
    ['#thumb', '#nav-pane'],
  ] as const) {
    await page.tap(button)
    await expect(page.locator(sheet)).toBeVisible()
    await page.tap(`${sheet} [data-fold-close]`)
    await expect(page.locator(sheet)).toBeHidden()
  }
  await context.close()
  const wide = await open('icons')
  await wide.click('#corner-btn')
  await expect(wide.locator('#corner-more [data-fold-close]')).toBeHidden()
  await wide.keyboard.press('Escape')
  await wide.click('#thumb')
  await expect(wide.locator('#nav-pane')).toBeVisible()
  await expect(wide.locator('#nav-pane [data-fold-close]')).toBeHidden()
  await wide.context().close()
})

test('a state has one shape: a ring while a question needs an answer, a clock while a thread waits', async () => {
  const page = await open('icons')
  const mark = (sel: string) =>
    page.evaluate<string>(
      `(() => { const s = getComputedStyle(document.querySelector('${sel} .state'), '::after'); return s.backgroundColor === 'rgba(0, 0, 0, 0)' ? 'ring' : 'dot' })()`,
    )
  expect(await mark('.question:not(.answered)')).toBe('ring')
  await page.evaluate(`document.querySelector('.question input[type="radio"]').click()`)
  await expect(page.locator('.question.answered')).toHaveCount(1)
  expect(await mark('.question.answered')).toBe('dot')
  await expect(page.locator('[data-comment="c2"] .pending-text use[href="#i-clock"]')).toHaveCount(
    1,
  )
  await expect(page.locator('[data-comment="draft"] .state use[href="#i-pencil"]')).toHaveCount(1)
  await page.context().close()
})
