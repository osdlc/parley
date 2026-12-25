/**
 * First-visit orientation, the header and question progress, in a real browser: the first-visit
 * line shows until dismissed, the header names no block types, question progress shows in one
 * place, a wide screen opens the diff example's findings, and at 400 px the header is under 160 px
 * with no control over another. Runs under `@playwright/test`; a missing Chromium fails the run.
 */
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { chromium, expect, test } from '@playwright/test'

import { startServer, type Server } from '../src/commands/serve.ts'
import type { ParleyDoc } from '../src/lib/compose.ts'
import { renderDoc } from '../src/lib/compose.ts'
import { emptyAnswers } from '../src/lib/doc.ts'
import { cspSafe } from './csp-wait.ts'

interface Page {
  goto(url: string): Promise<unknown>
  reload(): Promise<unknown>
  setViewportSize(size: { width: number; height: number }): Promise<void>
  click(selector: string): Promise<void>
  keyboard: { press(key: string): Promise<void> }
  mouse: { click(x: number, y: number): Promise<void> }
  fill(selector: string, value: string): Promise<void>
  focus(selector: string): Promise<void>
  waitForFunction(fn: string, arg?: unknown, opts?: { timeout: number }): Promise<unknown>
  evaluate<T>(fn: string): Promise<T>
  on(event: 'pageerror', fn: (e: Error) => void): void
  close(): Promise<void>
}
interface Browser {
  newPage(): Promise<Page>
  close(): Promise<void>
}

let browser: Browser | undefined
test.beforeAll(async () => {
  browser = (await chromium.launch()) as unknown as Browser
})

const EXAMPLES = join(import.meta.dirname, '..', 'examples')
const DESIGN = 'orders-design-review'
const readExample = (path: string) =>
  JSON.parse(readFileSync(join(EXAMPLES, path), 'utf8')) as ParleyDoc
const WAIT = { timeout: 45_000 }
const READY = `document.querySelector('#persist').textContent !== '…'`
/** Whether `sel` matches an element that takes up space on screen. */
const shown = (sel: string) =>
  `(() => { const e = document.querySelector(${JSON.stringify(sel)}); return !!e && e.getClientRects().length > 0; })()`

test.describe('the header names no block types', () => {
  test('the line over the title has the revision and no block type', () => {
    const doc = { ...readExample(`sql/${DESIGN}.json`), revision: 2 }
    const header = renderDoc(doc).match(/<header class="doc-head">[\s\S]*?<\/header>/)![0]
    for (const type of new Set(doc.blocks.map((b) => b.type))) expect(header).not.toContain(type)
    expect(header).not.toContain('Parley ·')
    expect(header).toContain('Revision 2')
  })

  test('the update time shows, and a rewrite that changes only it keeps the version', () => {
    const doc = readExample(`sql/${DESIGN}.json`)
    const version = (html: string) => /"version":"([0-9a-f]+)"/.exec(html)![1]
    const a = renderDoc(doc, [], { updated: new Date(Date.UTC(2026, 9, 18, 9, 5)) })
    const b = renderDoc(doc, [], { updated: new Date(Date.UTC(2026, 9, 18, 11, 40)) })
    // The separator before the hour comes from the runtime's ICU data: "at" under bun, "," under node.
    expect(a).toMatch(
      /Updated <time datetime="2026-10-18T09:05:00\.000Z" data-local-time>18 Oct(?: at|,) 09:05 UTC<\/time>/,
    )
    expect(a).not.toBe(b)
    expect(version(a)).toBe(version(b))
  })
})

test.describe('first-visit orientation, header and progress', () => {
  let base: string
  let dir: string
  let server: Server
  let port = 0

  test.beforeAll(async () => {
    base = mkdtempSync(join(tmpdir(), 'parley-orientation-'))
    dir = join(base, 'docs')
    mkdirSync(dir)
    copyFileSync(join(EXAMPLES, 'code', 'review-diff.json'), join(dir, 'review-diff.json'))
    copyFileSync(join(EXAMPLES, 'sql', `${DESIGN}.json`), join(dir, `${DESIGN}.json`))
    writeFileSync(
      join(dir, `${DESIGN}.answers.json`),
      JSON.stringify({
        ...emptyAnswers(DESIGN),
        choices: { 'q-enum-vs-table': { selected: ['table'], at: '2026-10-16T00:00:00.000Z' } },
      }),
    )
    server = startServer({ dir, port: 0, root: base })
    port = await server.ready
  })
  test.afterAll(async () => {
    await server?.close()
    rmSync(base, { recursive: true, force: true })
  })

  /** A new page is a new browser context: nothing is stored, so it is a first visit. */
  const open = async (id: string, width: number) => {
    const page = cspSafe(await browser!.newPage())
    const errors: string[] = []
    page.on('pageerror', (e) => errors.push(e.message))
    await page.setViewportSize({ width, height: 800 })
    await page.goto(`http://127.0.0.1:${port}/d/${id}`)
    await page.waitForFunction(READY, undefined, WAIT)
    return { page, errors }
  }

  test('AC-1: a first visit shows the line; once dismissed, a reload does not', async () => {
    test.setTimeout(60_000)
    const { page, errors } = await open(DESIGN, 1440)
    expect(await page.evaluate<boolean>(shown('#intro'))).toBe(true)
    expect(await page.evaluate<string>(`document.querySelector('#intro').textContent`)).toContain(
      'Answer the 5 questions, then press Finish review.',
    )
    await page.click('#intro-close')
    expect(await page.evaluate<boolean>(shown('#intro'))).toBe(false)
    await page.reload()
    await page.waitForFunction(READY, undefined, WAIT)
    expect(await page.evaluate<boolean>(shown('#intro'))).toBe(false)
    expect(errors).toEqual([])
    await page.close()
  })

  test('AC-3: question progress shows in one place, answered segments ticked', async () => {
    test.setTimeout(60_000)
    const { page, errors } = await open(DESIGN, 1440)
    await page.waitForFunction(
      `document.querySelector('#qbar-tally').textContent === '1 of 5 answered'`,
      undefined,
      WAIT,
    )
    const text = await page.evaluate<string>(`document.body.innerText`)
    expect(text.match(/\banswered\b/g)?.length).toBe(1)
    expect(text).not.toMatch(/\b\d+ \/ \d+\b/)
    expect(
      await page.evaluate<string>(
        `getComputedStyle(document.querySelector('.qseg.answered .qseg-t')).textDecorationLine`,
      ),
    ).toBe('none')
    expect(
      await page.evaluate<string>(
        `getComputedStyle(document.querySelector('.qseg.answered .qseg-n'), '::before').content`,
      ),
    ).toContain('✓')
    // The Questions tab's count says what its number counts.
    expect(await page.evaluate<string>(`document.querySelector('#n-questions').textContent`)).toBe(
      '4 open',
    )
    expect(errors).toEqual([])
    await page.close()
  })

  test('AC-4: on a 1440 px screen the diff example opens with its findings in view', async () => {
    test.setTimeout(60_000)
    const { page, errors } = await open('review-diff', 1440)
    expect(await page.evaluate<boolean>(`document.body.classList.contains('right-open')`)).toBe(
      true,
    )
    // The first finding's badge is in the reading column; a click puts the finding at the head of
    // the Threads tab.
    const badge = await page.evaluate<{ top: number; bottom: number }>(
      `(() => { const r = document.querySelector('#left .badge[data-select]').getBoundingClientRect(); return { top: r.top, bottom: r.bottom }; })()`,
    )
    expect(badge.top).toBeLessThan(800)
    expect(badge.bottom).toBeGreaterThan(0)
    await page.evaluate(`document.querySelector('#left .badge[data-select]').click()`)
    const finding = await page.evaluate<{ top: number; bottom: number; left: number }>(
      `(() => { const r = document.querySelector('#right .node.on').getBoundingClientRect(); return { top: r.top, bottom: r.bottom, left: r.left }; })()`,
    )
    expect(finding.top).toBeLessThan(800)
    expect(finding.bottom).toBeGreaterThan(0)
    expect(finding.left).toBeLessThan(1440)
    expect(
      await page.evaluate<string>(`getComputedStyle(document.querySelector('#right')).visibility`),
    ).toBe('visible')
    // A narrow screen leaves the reading column alone.
    const narrow = await open('review-diff', 1000)
    expect(
      await narrow.page.evaluate<boolean>(`document.body.classList.contains('right-open')`),
    ).toBe(false)
    expect([...errors, ...narrow.errors]).toEqual([])
    await narrow.page.close()
    await page.close()
  })

  /** Pairs of visible controls in `scope` whose boxes overlap, by a short name for each. */
  const overlaps = (page: Page, scope: string, controls: string) =>
    page.evaluate<string[]>(`(() => {
      const els = [...document.querySelectorAll(${JSON.stringify(scope)})].flatMap((s) => [...s.querySelectorAll(${JSON.stringify(controls)})])
        .filter((e) => e.getClientRects().length && !e.closest('[hidden], .menu'));
      const name = (e) => e.id || e.className || e.tagName;
      const out = [];
      for (let i = 0; i < els.length; i++) for (let j = i + 1; j < els.length; j++) {
        if (els[i].contains(els[j]) || els[j].contains(els[i])) continue;
        const a = els[i].getBoundingClientRect(), b = els[j].getBoundingClientRect();
        if (a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1) out.push(name(els[i]) + ' / ' + name(els[j]));
      }
      return out;
    })()`)

  test('AC-5: at 400 and 360 px the header is under 160 px with a full status row and no control overlaps another', async () => {
    test.setTimeout(120_000)
    for (const width of [400, 360]) {
      for (const id of [DESIGN, 'review-diff']) {
        const { page, errors } = await open(id, width)
        // Force the whole status row: threads waiting, the listener, the save pill, Send all, and
        // the new-replies count.
        await page.evaluate(`(() => {
          const p = document.querySelector('#review-progress'); p.textContent = '12 waiting for a reply'; p.dataset.short = '12 waiting'; p.hidden = false;
          const l = document.querySelector('#listener'); l.textContent = 'No agent listening'; l.dataset.short = 'Not listening'; l.hidden = false;
          const s = document.querySelector('#send-all'); s.textContent = 'Send 12 to agent'; s.dataset.short = 'Send 12'; s.hidden = false;
          const n = document.querySelector('#unread'); n.textContent = '12 new replies'; n.dataset.short = '12 new'; n.hidden = false;
        })()`)
        const h = await page.evaluate<number>(`document.querySelector('.top').offsetHeight`)
        expect(h).toBeLessThan(160)
        const controls =
          'button, select, a, .pill, .listener, .progress, .qbar-tally, h1, #intro-text'
        expect(await overlaps(page, '.top, .status', controls)).toEqual([])
        // Every status item is on the one row: they all span one line's height together.
        expect(
          await page.evaluate<number>(
            `(() => { const r = [...document.querySelectorAll('.status > *')].filter((e) => e.getClientRects().length).map((e) => e.getBoundingClientRect()); return Math.max(...r.map((x) => x.bottom)) - Math.min(...r.map((x) => x.top)); })()`,
          ),
        ).toBeLessThan(34)
        expect(errors).toEqual([])
        await page.close()
      }
    }
  })

  test('AC-5: at 400 px Settings opens inside the screen and the selected item clears the tab bar', async () => {
    test.setTimeout(90_000)
    for (const id of [DESIGN, 'review-diff']) {
      const { page, errors } = await open(id, 400)
      await page.click('#settings-btn')
      const box = await page.evaluate<{ left: number; right: number }>(
        `(() => { const r = document.querySelector('#settings .sheet-body').getBoundingClientRect(); return { left: r.left, right: r.right }; })()`,
      )
      expect(box.left).toBeGreaterThanOrEqual(0)
      expect(box.right).toBeLessThanOrEqual(400)
      await page.click('#settings-close')
      // Select an item: the Threads tab opens with its section first, below the tab bar.
      await page.evaluate(`document.querySelector('#left [data-select]').click()`)
      await page.waitForFunction(`document.body.classList.contains('right-open')`)
      expect(
        await overlaps(page, '#conv', '[role="tab"], .node.on .node-title, #comment-here'),
      ).toEqual([])
      expect(errors).toEqual([])
      await page.close()
    }
  })

  test('Settings: Esc closes it and returns focus, a click outside closes it, Tab stays inside', async () => {
    test.setTimeout(60_000)
    const { page, errors } = await open(DESIGN, 1440)
    const isOpen = () => page.evaluate<boolean>(`!document.querySelector('#settings').hidden`)
    const focused = () => page.evaluate<string>(`document.activeElement.id`)
    const inside = () =>
      page.evaluate<boolean>(`document.querySelector('#settings').contains(document.activeElement)`)
    await page.click('#settings-btn')
    expect(await isOpen()).toBe(true)
    await page.keyboard.press('Escape')
    expect(await isOpen()).toBe(false)
    expect(await focused()).toBe('settings-btn')
    // A click on the backdrop closes it.
    await page.click('#settings-btn')
    await page.mouse.click(5, 5)
    expect(await isOpen()).toBe(false)
    // Tab past the last control wraps to the first; Shift+Tab from the first goes to the last.
    await page.click('#settings-btn')
    await page.focus('#settings-close')
    await page.keyboard.press('Tab')
    expect(await inside()).toBe(true)
    await page.keyboard.press('Shift+Tab')
    expect(await focused()).toBe('settings-close')
    await page.close()
    expect(errors).toEqual([])
  })

  test('Settings: Esc in the checkout folder field closes that form, not Settings', async () => {
    test.setTimeout(60_000)
    const { page, errors } = await open('review-diff', 1440)
    // The diff example names a repository, so the folder form exists.
    expect(await page.evaluate<boolean>(`!!document.querySelector('#root-form')`)).toBe(true)
    await page.click('#settings-btn')
    await page.evaluate(
      `(() => { const f = document.querySelector('#root-form'); f.hidden = false; document.querySelector('#root-input').focus(); })()`,
    )
    await page.keyboard.press('Escape')
    expect(await page.evaluate<boolean>(`!document.querySelector('#settings').hidden`)).toBe(true)
    expect(await page.evaluate<boolean>(`document.querySelector('#root-form').hidden`)).toBe(true)
    expect(errors).toEqual([])
    await page.close()
  })

  test('a static page keeps Export in the bar, and its intro ends with Finish review and Export', async () => {
    test.setTimeout(60_000)
    const page = await browser!.newPage()
    const dir2 = mkdtempSync(join(tmpdir(), 'parley-static-'))
    try {
      writeFileSync(join(dir2, 'p.html'), renderDoc(readExample(`sql/${DESIGN}.json`)))
      await page.setViewportSize({ width: 1440, height: 800 })
      await page.goto(`file://${join(dir2, 'p.html')}`)
      await page.waitForFunction(READY, undefined, WAIT)
      expect(
        await page.evaluate<boolean>(
          `document.querySelector('#export').closest('#settings') === null`,
        ),
      ).toBe(true)
      expect(await page.evaluate<boolean>(shown('#export'))).toBe(true)
      expect(
        await page.evaluate<string>(`document.querySelector('#intro-text').textContent`),
      ).toContain('then press Finish review, then Export your answers.')
    } finally {
      await page.close()
      rmSync(dir2, { recursive: true, force: true })
    }
  })

  test('at 400 and 360 px a broken answers file keeps the save pill on one line, its reason in full in the title and name', async () => {
    test.setTimeout(60_000)
    const id = 'orders-broken'
    writeFileSync(
      join(dir, `${id}.json`),
      JSON.stringify({ ...readExample(`sql/${DESIGN}.json`), id }),
    )
    writeFileSync(join(dir, `${id}.answers.json`), '{ "doc": ')
    for (const width of [400, 360]) {
      const { page, errors } = await open(id, width)
      await page.waitForFunction(
        `document.querySelector('#persist').classList.contains('broken')`,
        undefined,
        WAIT,
      )
      await page.evaluate(`(() => {
        const p = document.querySelector('#review-progress'); p.textContent = '12 waiting for a reply'; p.dataset.short = '12 waiting'; p.hidden = false;
        const l = document.querySelector('#listener'); l.textContent = 'No agent listening'; l.dataset.short = 'Not listening'; l.hidden = false;
        const n = document.querySelector('#unread'); n.textContent = '12 new replies'; n.dataset.short = '12 new'; n.hidden = false;
      })()`)
      const pill = await page.evaluate<{
        h: number
        right: number
        text: string
        title: string
        cut: boolean
      }>(
        `(() => { const p = document.querySelector('#persist'); return { h: p.offsetHeight, right: p.getBoundingClientRect().right, text: p.textContent, title: p.title, cut: p.scrollWidth > p.clientWidth }; })()`,
      )
      expect(pill.h).toBeLessThan(26)
      // Cut short inside the screen, not past its edge.
      expect(pill.right).toBeLessThanOrEqual(width)
      expect(pill.cut).toBe(true)
      expect(pill.text).toContain('is broken: it is not JSON. Fix it and the page saves again.')
      expect(pill.title).toContain(pill.text)
      expect(
        await page.evaluate<number>(`document.querySelector('.top').offsetHeight`),
      ).toBeLessThan(160)
      expect(errors).toEqual([])
      await page.close()
    }
  })

  test('the save pill: saved in this browser differs from saved to server by shape, not only colour', async () => {
    test.setTimeout(60_000)
    const { page, errors } = await open(DESIGN, 400)
    const mark = () =>
      page.evaluate<string>(
        `(() => { const s = getComputedStyle(document.querySelector('#persist'), '::before'); return s.borderRadius; })()`,
      )
    const server = await mark()
    await page.evaluate(`document.querySelector('#persist').classList.add('local')`)
    expect(await mark()).not.toBe(server)
    expect(errors).toEqual([])
    await page.close()
  })

  test('a short label shows where the browser lacks the alt-text form of content', () => {
    const css = renderDoc(readExample(`sql/${DESIGN}.json`))
    expect(css).toContain('content:attr(data-short);content:attr(data-short) / ""')
  })

  test('a rewrite swapped in place shows the new update time in the reader time zone', async () => {
    test.setTimeout(60_000)
    const id = 'orders-times'
    const doc = { ...readExample(`sql/${DESIGN}.json`), id }
    writeFileSync(join(dir, `${id}.json`), JSON.stringify(doc))
    const { page, errors } = await open(id, 1440)
    await page.evaluate(`window.marker = 'kept'`)
    writeFileSync(join(dir, `${id}.json`), JSON.stringify({ ...doc, title: 'Rewritten title' }))
    await page.waitForFunction(
      `document.querySelector('h1').textContent === 'Rewritten title'`,
      undefined,
      WAIT,
    )
    const out = await page.evaluate<{ text: string; marker: string }>(
      `({ text: document.querySelector('time[data-local-time]').textContent, marker: window.marker })`,
    )
    // Swapped, not reloaded, and the time is the reader's, not the server's "18 Oct at 09:05 UTC".
    expect(out.marker).toBe('kept')
    expect(out.text).toMatch(/\d\d:\d\d [A-Z+\-0-9]+/)
    expect(out.text).not.toContain(' at ')
    expect(errors).toEqual([])
    await page.close()
  })

  test('the update time shows in the reader time zone', async () => {
    test.setTimeout(60_000)
    const { page, errors } = await open(DESIGN, 1440)
    const out = await page.evaluate<{ text: string; iso: string | null }>(
      `(() => { const t = document.querySelector('time[data-local-time]'); return t ? { text: t.textContent, iso: t.getAttribute('datetime') } : { text: '', iso: null }; })()`,
    )
    expect(out.iso).toMatch(/^\d{4}-\d\d-\d\dT/)
    expect(out.text).toMatch(/\d\d:\d\d [A-Z+\-0-9]+/)
    expect(out.text).not.toContain(' at ')
    expect(errors).toEqual([])
    await page.close()
  })
})
