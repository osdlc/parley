/**
 * Accessibility in a real browser: axe-core finds no serious or critical issue on any example or
 * the index, light and dark; every numbered item is reachable by Tab and opens with Enter; `j` and
 * `k` move focus; `c` opens the comment form for the selected words. Runs under `@playwright/test`;
 * a missing Chromium fails the run. `PARLEY_AXE_REPORT=1` prints the issue counts by impact for
 * each page.
 */
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'

import { chromium, expect, test } from '@playwright/test'

import { startServer, type Server } from '../src/commands/serve.ts'
import { cspSafe } from './csp-wait.ts'
import { pressIn } from './panes.ts'

interface Page {
  goto(url: string): Promise<unknown>
  setViewportSize(size: { width: number; height: number }): Promise<void>
  emulateMedia(opts: { colorScheme: 'light' | 'dark' }): Promise<void>
  click(selector: string): Promise<void>
  keyboard: { press(key: string): Promise<void> }
  waitForFunction(fn: string, arg?: unknown, opts?: { timeout: number }): Promise<unknown>
  evaluate<T>(fn: string): Promise<T>
  locator(selector: string): { ariaSnapshot(): Promise<string> }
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

const AXE = readFileSync(createRequire(import.meta.url).resolve('axe-core/axe.min.js'), 'utf8')
const EXAMPLES = join(import.meta.dirname, '..', 'examples')
const IDS = readdirSync(EXAMPLES, { recursive: true, encoding: 'utf8' })
  .filter((f) => f.endsWith('.json'))
  .map((f) => ({
    path: f,
    id: (JSON.parse(readFileSync(join(EXAMPLES, f), 'utf8')) as { id: string }).id,
  }))
const WAIT = { timeout: 45_000 }
const READY = `document.querySelector('#persist').textContent !== '…'`

interface Issue {
  id: string
  impact: string
  count: number
  nodes: string[]
}

test.describe('accessibility', () => {
  let base: string
  let dir: string
  let server: Server
  let port = 0

  test.beforeAll(async () => {
    base = mkdtempSync(join(tmpdir(), 'parley-a11y-'))
    dir = join(base, 'docs')
    mkdirSync(dir)
    for (const e of IDS) copyFileSync(join(EXAMPLES, e.path), join(dir, `${e.id}.json`))
    server = startServer({ dir, port: 0, root: base })
    port = await server.ready
  })
  test.afterAll(async () => {
    await server?.close()
    rmSync(base, { recursive: true, force: true })
  })

  const open = async (path: string, scheme: 'light' | 'dark' = 'light', width = 1440) => {
    const page = cspSafe(await browser!.newPage())
    const errors: string[] = []
    page.on('pageerror', (e) => errors.push(e.message))
    await page.emulateMedia({ colorScheme: scheme })
    await page.setViewportSize({ width, height: 900 })
    await page.goto(`http://127.0.0.1:${port}${path}`)
    if (path !== '/') await page.waitForFunction(READY, undefined, WAIT)
    return { page, errors }
  }

  /** axe-core's WCAG A and AA issues on the page, every impact. */
  const audit = async (page: Page, load = true): Promise<Issue[]> => {
    if (load) await page.evaluate(AXE)
    return page.evaluate<
      Issue[]
    >(`axe.run(document, { runOnly: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'best-practice'], resultTypes: ['violations'] })
      .then((r) => r.violations.map((v) => ({ id: v.id, impact: v.impact, count: v.nodes.length, nodes: v.nodes.map((n) => n.target.join(' ')) })))`)
  }

  const pages = [{ id: 'index', path: '/' }, ...IDS.map((e) => ({ id: e.id, path: `/d/${e.id}` }))]
  /**
   * Ways to show what axe skips while hidden: the Questions tab with Settings open, then an item
   * selected with j and the comment box opened on it with c, then the Agent chat tab, then
   * every item's details opened in the reading, then the status island, the corner island's
   * fold-out and the floating contents, then the menu of where they sit, then the Bars style with
   * the contents beside the reading, then their rail with a callout open on a drawing's part, then
   * the same in Islands.
   */
  const key = (k: string) =>
    `document.body.dispatchEvent(new KeyboardEvent('keydown', { key: '${k}', bubbles: true }))`
  const STATES = [
    `(() => { document.body.classList.contains('right-open') || document.querySelector('#talk').click(); document.querySelector('#tab-questions').click(); document.querySelector('#settings-btn').click(); })()`,
    `(() => { document.querySelector('#settings-close').click(); ${key('j')}; ${key('c')}; })()`,
    `document.querySelector('#tab-doc').click()`,
    `document.querySelectorAll('#left .more').forEach((d) => { d.open = true })`,
    `document.querySelector('#island-bar').click()`,
    `document.querySelector('#corner-btn').click()`,
    `document.querySelector('#thumb').click()`,
    `document.querySelector('#nav-pane [data-panel-btn]').click()`,
    `document.querySelector('#style [data-style-choice="bars"]').click()`,
    `document.querySelector('#nav-pane [data-panel-mode="rail"]').click(); document.querySelector('.at-node > summary, .rg')?.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }))`,
    `document.querySelector('#style [data-style-choice="islands"]').click()`,
  ]
  // Each theme's pages in four parts, which run side by side: one run of them all takes minutes.
  const PARTS = 4
  test.describe('every page', () => {
    test.describe.configure({ mode: 'parallel' })
    for (const scheme of ['light', 'dark'] as const)
      for (let part = 0; part < PARTS; part++) {
        test(`AC-1: no serious or critical axe issue on any page, ${scheme}, part ${part + 1} of ${PARTS}`, async () => {
          test.setTimeout(420_000)
          const bad: string[] = []
          const counts: Record<string, Record<string, number>> = {}
          for (const p of pages.filter((_, i) => i % PARTS === part)) {
            const { page, errors } = await open(p.path, scheme)
            const issues = await audit(page)
            const seen = new Set(issues.flatMap((i) => i.nodes.map((n) => i.id + n)))
            for (const state of p.path === '/' ? [] : STATES) {
              await page.evaluate(state)
              // Let the pane and dialog transitions end, so axe reads their final colours.
              await sleep(400)
              for (const i of await audit(page, false)) {
                const fresh = i.nodes.filter((n) => !seen.has(i.id + n))
                fresh.forEach((n) => seen.add(i.id + n))
                if (fresh.length) issues.push({ ...i, count: fresh.length, nodes: fresh })
              }
            }
            counts[p.id] = {}
            for (const i of issues)
              counts[p.id]![i.impact] = (counts[p.id]![i.impact] ?? 0) + i.count
            for (const i of issues)
              if (
                i.impact === 'serious' ||
                i.impact === 'critical' ||
                process.env.PARLEY_AXE_REPORT
              )
                bad.push(`${p.id} ${i.impact} ${i.id}: ${i.nodes.slice(0, 4).join(', ')}`)
            expect(errors).toEqual([])
            await page.close()
          }
          if (process.env.PARLEY_AXE_REPORT)
            process.stdout.write(`${scheme} ${JSON.stringify(counts)}\n${bad.join('\n')}\n`)
          expect(bad.filter((b) => / (serious|critical) /.test(b))).toEqual([])
        })
      }
  })

  /** The item a focused element stands for: its own, the one its button selects, or its Threads section's. */
  const FOCUSED_ITEM = `(() => { const a = document.activeElement; const n = a.closest('[data-node]'); return a.dataset.select || (n && n.dataset.node) || ''; })()`
  const numbered = (page: Page) =>
    page.evaluate<string[]>(
      `JSON.parse(document.getElementById('parley-data').textContent).nav.filter((e) => e.n != null).map((e) => e.id)`,
    )

  test('AC-2: every numbered item is reachable by Tab and opens with Enter', async () => {
    test.setTimeout(240_000)
    for (const e of IDS) {
      const { page, errors } = await open(`/d/${e.id}`)
      const want = new Set(await numbered(page))
      if (!want.size) {
        await page.close()
        continue
      }
      const firstId = [...want][0]!
      await page.evaluate(
        `document.querySelector('#intro-close')?.click(); document.activeElement.blur()`,
      )
      const reached = new Set<string>()
      let first = -1
      for (let i = 0; i < 900 && reached.size < want.size; i++) {
        await page.keyboard.press('Tab')
        const id = await page.evaluate<string>(FOCUSED_ITEM)
        if (want.has(id)) reached.add(id)
        if (id === firstId && first < 0) {
          first = i
          await page.evaluate(`window.firstItem = document.activeElement`)
        }
      }
      expect({ id: e.id, missing: [...want].filter((x) => !reached.has(x)) }).toEqual({
        id: e.id,
        missing: [],
      })
      // Back to the first one, then Enter opens it.
      await page.evaluate(`window.firstItem.focus()`)
      expect(await page.evaluate<string>(FOCUSED_ITEM)).toBe(firstId)
      await page.evaluate(`document.body.classList.remove('right-open')`)
      await page.keyboard.press('Enter')
      await page.waitForFunction(
        `document.body.classList.contains('right-open') && location.hash === ${JSON.stringify(`#${firstId}`)}`,
        undefined,
        WAIT,
      )
      expect(errors).toEqual([])
      await page.close()
    }
  })

  test('AC-3: j and k move the focus to the item, which has a name to read out', async () => {
    test.setTimeout(120_000)
    for (const id of ['orders-design-review', 'ship-order-flow', 'review-diff', 'model-routing']) {
      const { page, errors } = await open(`/d/${id}`)
      const order = await page.evaluate<string[]>(
        `JSON.parse(document.getElementById('parley-data').textContent).nav.map((e) => e.id)`,
      )
      for (const [key, at] of [
        ['j', 0],
        ['j', 1],
        ['j', 2],
        ['k', 1],
      ] as const) {
        await page.keyboard.press(key)
        const f = await page.evaluate<{
          item: string
          body: boolean
          hint: string
          step: boolean
          plain: boolean
        }>(
          `(() => { const a = document.activeElement; a.setAttribute('data-probe', ''); const d = a.getAttribute('aria-describedby'); return { item: ${FOCUSED_ITEM}, body: a === document.body, step: a.getAttribute('role') === 'button', plain: !a.matches('button, a[href]'), hint: d ? document.getElementById(d).textContent : '' }; })()`,
        )
        expect(f.body).toBe(false)
        expect(f.item).toBe(order[at]!)
        // The name the browser computes, not the markup: a step is a button named with its number;
        // any other item reads its content and carries the shared hint that Enter opens it.
        const snap = await page.locator('[data-probe]').ariaSnapshot()
        await page.evaluate(`document.querySelector('[data-probe]').removeAttribute('data-probe')`)
        if (f.step) expect(snap).toMatch(/^- button "\d+\. \S/)
        else if (f.plain) {
          expect(snap.replace(/[^A-Za-z0-9]/g, '').length).toBeGreaterThan(0)
          expect(f.hint).toBe('Press Enter for details and comments')
        }
      }
      expect(errors).toEqual([])
      await page.close()
    }
  })

  test('a rewrite of the document keeps the focused item focused and every item reachable by Tab', async () => {
    test.setTimeout(120_000)
    const id = 'orders-design-review'
    const { page, errors } = await open(`/d/${id}`)
    const tabbable = `document.querySelectorAll('#left [data-node][tabindex="0"]').length`
    await page.keyboard.press('j')
    const before = await page.evaluate<{ item: string; n: number }>(
      `(() => { window.__old = document.activeElement; return { item: ${FOCUSED_ITEM}, n: ${tabbable} }; })()`,
    )
    expect(before.item).not.toBe('')
    expect(before.n).toBeGreaterThan(5)
    // The agent rewrites the document on disk; the page updates in place.
    const file = join(dir, `${id}.json`)
    const doc = JSON.parse(readFileSync(file, 'utf8')) as {
      blocks: { id: string; text?: string }[]
    }
    const prose = doc.blocks.find((b) => b.id === before.item) ?? doc.blocks.find((b) => b.text)!
    prose.text += ' Rewritten by the agent.'
    writeFileSync(file, JSON.stringify(doc))
    await page.waitForFunction(
      `document.querySelector('#left').textContent.includes('Rewritten by the agent.')`,
      undefined,
      WAIT,
    )
    const after = await page.evaluate<{ item: string; n: number; fresh: boolean }>(
      `({ item: ${FOCUSED_ITEM}, n: ${tabbable}, fresh: document.activeElement !== window.__old && document.activeElement.isConnected })`,
    )
    expect(after.item).toBe(before.item)
    expect(after.n).toBe(before.n)
    expect(after.fresh).toBe(true)
    expect(errors).toEqual([])
    await page.close()
  })

  test('a diagram step is named with its visible number', async () => {
    test.setTimeout(60_000)
    const { page, errors } = await open('/d/ship-order-flow')
    const names = await page.evaluate<{ name: string; visible: string }[]>(
      `[...document.querySelectorAll('#left svg [role=button][data-node]')].map((s) => ({ name: s.getAttribute('aria-label'), visible: s.textContent }))`,
    )
    expect(names.length).toBeGreaterThan(0)
    for (const { name, visible } of names) {
      expect(name).toMatch(/^\d+\. /)
      // The step shows its number, and the name starts with it, so "click 2" works.
      expect(visible).toContain(name.match(/^\d+\. /)![0])
    }
    expect(errors).toEqual([])
    await page.close()
  })

  test('a hit row keeps its line numbers at 4.5:1 over the hit tint, in both themes', async () => {
    test.setTimeout(60_000)
    for (const scheme of ['light', 'dark'] as const) {
      const { page, errors } = await open('/d/review-diff', scheme)
      // axe cannot compute a background-image, so work it out: pane + accent tint, then the .dn colour.
      const ratio = await page.evaluate<number>(`(() => {
        const row = document.querySelector('.dtable tr.ctx'); row.classList.add('hit');
        const rgba = (c) => { const m = c.match(/[\\d.]+/g).map(Number); return { r: m[0], g: m[1], b: m[2], a: m[3] ?? 1 }; };
        const over = (f, b) => ({ r: f.r * f.a + b.r * (1 - f.a), g: f.g * f.a + b.g * (1 - f.a), b: f.b * f.a + b.b * (1 - f.a), a: 1 });
        const lum = (c) => { const l = [c.r, c.g, c.b].map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * l[0] + 0.7152 * l[1] + 0.0722 * l[2]; };
        const probe = document.createElement('i'); document.body.append(probe);
        const css = (v) => { probe.style.backgroundColor = 'var(' + v + ')'; return getComputedStyle(probe).backgroundColor; };
        const pane = rgba(css('--pane')), tint = rgba(css('--accent-soft'));
        probe.remove();
        const bg = over(tint, pane), fg = rgba(getComputedStyle(row.querySelector('.dn')).color);
        const [hi, lo] = [lum(fg), lum(bg)].sort((a, b) => b - a);
        return (hi + 0.05) / (lo + 0.05);
      })()`)
      expect(ratio).toBeGreaterThanOrEqual(4.5)
      expect(errors).toEqual([])
      await page.close()
    }
  })

  test('AC-4: with words selected, c opens the comment form for them', async () => {
    test.setTimeout(60_000)
    const { page, errors } = await open('/d/orders-design-review')
    await page.evaluate(`(() => {
      const w = document.createTreeWalker(document.querySelector('#left .prose-block'), NodeFilter.SHOW_TEXT);
      let t = w.nextNode(); while (t && t.data.trim().length < 20) t = w.nextNode();
      const r = document.createRange(); r.setStart(t, 0); r.setEnd(t, 12);
      const s = getSelection(); s.removeAllRanges(); s.addRange(r);
    })()`)
    await page.waitForFunction(`!document.querySelector('#anno').hidden`, undefined, WAIT)
    const words = await page.evaluate<string>(`getSelection().toString().trim()`)
    await page.keyboard.press('c')
    expect(await page.evaluate<boolean>(`!document.querySelector('#composer').hidden`)).toBe(true)
    expect(
      await page.evaluate<boolean>(`document.activeElement.matches('#composer textarea')`),
    ).toBe(true)
    expect(
      await page.evaluate<string>(`document.querySelector('#composer-quote').textContent`),
    ).toBe(`“${words}”`)
    // In the form, c is a letter.
    await page.keyboard.press('c')
    expect(await page.evaluate<string>(`document.querySelector('#composer textarea').value`)).toBe(
      'c',
    )
    // With nothing selected, c does nothing.
    await page.keyboard.press('Escape')
    await page.evaluate(`getSelection().removeAllRanges(); document.activeElement.blur()`)
    await page.keyboard.press('c')
    expect(await page.evaluate<boolean>(`document.querySelector('#anno').hidden`)).toBe(true)
    expect(errors).toEqual([])
    await page.close()
  })

  test('the appearance choice is a radio group: Tab reaches the checked one, arrows move it', async () => {
    test.setTimeout(60_000)
    const { page, errors } = await open('/d/orders-design-review')
    await pressIn(page, '#settings-btn')
    const radios = () =>
      page.evaluate<string[]>(
        `[...document.querySelectorAll('#theme [role=radio]')].map((b) => b.dataset.themeChoice + ':' + b.getAttribute('aria-checked') + ':' + b.tabIndex)`,
      )
    expect(await radios()).toEqual(['system:true:0', 'light:false:-1', 'dark:false:-1'])
    await page.evaluate(`document.querySelector('#theme [data-theme-choice="system"]').focus()`)
    await page.keyboard.press('ArrowRight')
    expect(await radios()).toEqual(['system:false:-1', 'light:true:0', 'dark:false:-1'])
    expect(await page.evaluate<string>(`document.documentElement.dataset.theme`)).toBe('light')
    expect(await page.evaluate<string>(`document.activeElement.dataset.themeChoice`)).toBe('light')
    await page.keyboard.press('ArrowLeft')
    await page.keyboard.press('ArrowLeft')
    expect(await page.evaluate<string>(`document.documentElement.dataset.theme`)).toBe('dark')
    await page.keyboard.press('End')
    expect(await page.evaluate<string>(`document.activeElement.dataset.themeChoice`)).toBe('dark')
    await page.keyboard.press('Home')
    expect(await page.evaluate<string>(`document.activeElement.dataset.themeChoice`)).toBe('system')
    expect(await page.evaluate<string>(`document.documentElement.dataset.theme || 'system'`)).toBe(
      'system',
    )
    expect(errors).toEqual([])
    await page.close()
  })

  test('a question link names its state', async () => {
    test.setTimeout(60_000)
    const { page, errors } = await open('/d/orders-design-review')
    for (const sel of ['.qseg', '.q-link'])
      expect(
        await page.evaluate<string>(
          `document.querySelector('${sel}[data-nav-question="q-enum-vs-table"]').getAttribute('aria-label')`,
        ),
      ).toMatch(/^Question 1: needs your answer\. Enum type or lookup table/)
    expect(errors).toEqual([])
    await page.close()
  })
})
