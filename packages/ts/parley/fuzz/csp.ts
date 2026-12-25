/**
 * Browser injection probe: serves a document and an answers file whose every string carries an HTML
 * payload (`<img onerror=…>` behind a quote or tag break-out), opens the page in Chromium under
 * its CSP, and walks the surfaces that print answers file values: the comment threads, the question
 * pop-over and history, the finish sheet, and the `/f/` viewer for text, image and PDF files.
 *
 * Holds: no element the payload would create exists (`[data-pwn]`), the payload's handler never
 * ran (`window.__pwn`), and the CSP reported no violation. It also holds that the walk reached
 * the surfaces, so a page that failed to render is not read as a pass.
 *
 * Needs Playwright with Chromium (`npx playwright install chromium`). Without it the fuzzer
 * skips with a message, unless `CI` is set, where a missing browser fails. Each run is one walk
 * with one break-out shape; fast-check picks the shape from the seed.
 */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'

import * as fc from 'fast-check'

import { type Server, startServer } from '../src/commands/serve.ts'
import { pollEvaluate } from '../tests/csp-wait.ts'
import { pdf } from '../tests/fixtures.ts'
import { assertProperty, type Fuzzer, git, Problems } from './lib.ts'

// Loaded when the fuzzer runs, so a missing Chromium is reported as a skip, not a crash at import.
const PLAYWRIGHT = '@playwright/test'

const SENT = '2026-10-11T00:00:00.000Z'
const SHAPES = [
  (tag: string) =>
    `x"'><img data-pwn="${tag}" src=x onerror="window.__pwn='${tag}'"><b data-pwn="${tag}">`,
  (tag: string) => `</script><img data-pwn="${tag}" src=x onerror="window.__pwn='${tag}'">`,
  (tag: string) =>
    `\`\${window.__pwn='${tag}'}'+(window.__pwn='${tag}')+'"</textarea><b data-pwn="${tag}">`,
]

// A 1x1 png, so the viewer has something to open beside the pdf.
const PNG =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='

/** One walk of the page with one break-out shape. */
async function walk(browser: any, shape: (tag: string) => string): Promise<void> {
  let n = 0
  const P = (tag: string) => `x${++n}${shape(tag)}`
  const reply = (tag: string) => ({
    id: P(`${tag}-id`),
    from: 'agent',
    text: P(`${tag}-text`),
    at: P(`${tag}-at`),
    action: P(`${tag}-action`),
    by: { model: P(`${tag}-model`), harness: P(`${tag}-harness`) },
    revision: P(`${tag}-rev`),
  })
  const doc = {
    id: 'demo',
    title: P('title'),
    summary: P('summary'),
    created: '2026-10-11',
    revision: P('docrev'),
    storybookStart: P('sbstart'),
    blocks: [
      {
        type: 'prose',
        id: 'intro',
        text: 'Hello world, this is the intro. See [notes](/f/notes.ts) and [pic](/f/doc.png) and [pdf](/f/doc.pdf).',
      },
      {
        type: 'question',
        id: 'asks',
        questions: [
          {
            id: 'pick',
            kind: 'single',
            prompt: 'Pick',
            options: [
              { id: 'a', title: 'A' },
              { id: 'b', title: 'B' },
            ],
          },
          {
            id: 'multi',
            kind: 'multi',
            prompt: 'Many',
            options: [
              { id: 'a', title: 'A' },
              { id: 'b', title: 'B' },
            ],
          },
        ],
      },
    ],
  }
  const answers = {
    doc: 'demo',
    updated: SENT,
    verdict: 'approved',
    finished: P('finished'),
    summary: P('fsummary'),
    comments: [
      {
        id: P('c1id'),
        node: 'intro',
        text: P('c1text'),
        at: P('c1at'),
        by: P('c1by'),
        sent: SENT,
        selector: { type: 'TextQuoteSelector', exact: 'Hello' },
        replies: [
          reply('r1'),
          { id: P('r2id'), from: 'reviewer', text: P('r2text'), at: P('r2at') },
        ],
      },
      { id: P('c2id'), node: P('c2node'), text: P('c2text'), at: P('c2at'), sent: SENT },
      {
        id: P('c3id'),
        node: 'f:doc.png',
        text: P('c3text'),
        at: P('c3at'),
        sent: SENT,
        selector: { type: 'FragmentSelector', value: 'xywh=percent:1,1,30,30' + P('frag') },
      },
      {
        id: P('c4id'),
        node: 'f:doc.pdf',
        text: P('c4text'),
        at: P('c4at'),
        sent: SENT,
        selector: { type: 'FragmentSelector', value: 'page=1&xywh=percent:1,1,30,30' },
      },
      {
        id: P('c5id'),
        node: 'f:notes.ts',
        text: P('c5text'),
        at: P('c5at'),
        selector: { type: 'TextQuoteSelector', exact: 'export' },
      },
    ],
    choices: {
      pick: {
        selected: [P('sel')],
        ask: P('ask'),
        at: P('chat'),
        sent: SENT,
        replies: [reply('qr')],
        history: [
          {
            selected: [P('hsel')],
            ask: P('hask'),
            note: P('hnote'),
            at: P('hat'),
            revision: P('hrev'),
          },
        ],
      },
      multi: {
        selected: ['a'],
        note: P('note'),
        at: SENT,
        history: [{ selected: ['b'], at: SENT, revision: 2 }],
      },
      [P('qkey')]: { selected: [], ask: P('orphan'), at: SENT },
    },
  }

  const problems = new Problems()
  let base: string | undefined
  let server: Server | undefined
  try {
    base = mkdtempSync(join(tmpdir(), 'parley-fuzz-csp-'))
    const dir = join(base, 'docs')
    mkdirSync(dir)
    writeFileSync(join(dir, 'demo.json'), JSON.stringify(doc))
    writeFileSync(join(dir, 'demo.answers.json'), JSON.stringify(answers))
    writeFileSync(join(base, 'notes.ts'), 'export const a = 1\n')
    writeFileSync(join(base, 'doc.png'), Buffer.from(PNG, 'base64'))
    writeFileSync(join(base, 'doc.pdf'), pdf())
    git(base, 'init', '-q')
    git(base, 'add', '-A')
    server = startServer({ dir, port: 0, root: base })
    const port = await server.ready
    const page = await browser.newPage()
    await page.addInitScript(
      `window.__violations = []; document.addEventListener('securitypolicyviolation', (e) => window.__violations.push(e.violatedDirective + ' ' + e.blockedURI + ' ' + (e.sample || '')))`,
    )
    // `evaluate` runs through the debugger, which the page CSP does not block; `waitForFunction` would not.
    const ev = <T>(expr: string): Promise<T> => page.evaluate(expr)
    const wait = (expr: string, ms = 15000) =>
      pollEvaluate({ evaluate: (e: string) => page.evaluate(e) }, expr, ms, 50).then(
        () => true,
        () => false,
      )
    const reached = (label: string, ok: boolean) => {
      if (!ok) problems.add(`unreached ${label}`, `the walk did not reach ${label}`)
    }
    const inert = async (stage: string) => {
      const s = await ev<{ pwn: string[]; flag: string | undefined; v: string[] }>(
        `({ pwn: Array.from(document.querySelectorAll('[data-pwn]'), (e) => e.dataset.pwn), flag: window.__pwn, v: window.__violations })`,
      )
      if (s.pwn.length)
        problems.add(
          'element',
          `payload became an element (first seen at ${stage})\n[data-pwn] tags: ${s.pwn.slice(0, 6).join(', ')}`,
        )
      if (s.flag !== undefined)
        problems.add('ran', `payload script ran (first seen at ${stage})\nwindow.__pwn = ${s.flag}`)
      if (s.v.length)
        problems.add('csp', `CSP violation (first seen at ${stage})\n${s.v.slice(0, 4).join('\n')}`)
    }

    await page.goto(`http://127.0.0.1:${port}/d/demo`)
    reached('the comment threads', await wait(`document.querySelectorAll('li.thread').length > 0`))
    await sleep(1500)
    await inert('load')
    // Hover the quoted words, which opens the question pop-over's thread.
    const at = await ev<{ x: number; y: number } | null>(
      `(() => { const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT); let t; while ((t = w.nextNode())) { const i = t.data.indexOf('Hello'); if (i >= 0 && t.parentElement.closest('[data-node="intro"]')) { const rg = document.createRange(); rg.setStart(t, i); rg.setEnd(t, i + 5); const b = rg.getBoundingClientRect(); return { x: b.left + 5, y: b.top + b.height / 2 }; } } return null })()`,
    )
    reached('the quoted words', !!at)
    if (at) {
      await page.mouse.move(at.x - 30, at.y - 30)
      await sleep(200)
      for (let k = 0; k < 5; k++) {
        await page.mouse.move(at.x + k, at.y)
        await sleep(200)
      }
      await sleep(800)
    }
    await inert('hover')
    await ev(`document.querySelector('#change-verdict')?.click()`)
    await sleep(500)
    await ev(`document.querySelector('#finish')?.click()`)
    await sleep(500)
    reached(
      'the finish sheet',
      await ev<boolean>(
        `!!document.querySelector('#finish-sheet') && !document.querySelector('#finish-sheet').hidden`,
      ),
    )
    await inert('finish sheet')
    await page.keyboard.press('Escape')
    for (const f of ['notes.ts', 'doc.png', 'doc.pdf']) {
      await ev(
        `(() => { const a = document.createElement('a'); a.href = '/f/${f}'; document.body.append(a); a.click(); a.remove(); })()`,
      )
      reached(
        `the viewer for ${f}`,
        await wait(
          `document.querySelector('#viewer-doc') && !document.querySelector('#viewer').hidden`,
          8000,
        ),
      )
      await sleep(f === 'doc.pdf' ? 4000 : 1000)
      await inert(`viewer ${f}`)
      await page.keyboard.press('Escape')
      await sleep(300)
    }
  } finally {
    await server?.close()
    if (base) rmSync(base, { recursive: true, force: true })
  }
  problems.throwAny()
}

export const csp: Fuzzer = {
  name: 'csp',
  about: 'injected answers file and document values stay inert in Chromium under the page CSP',
  runs: 1,
  async run({ runs, seed }) {
    let browser: any
    try {
      const { chromium } = (await import(PLAYWRIGHT)) as { chromium: { launch(): Promise<any> } }
      browser = await chromium.launch()
    } catch (e) {
      const why = `Playwright with Chromium is not available (${String((e as Error)?.message ?? e).split('\n')[0]}); run \`npx playwright install chromium\``
      if (process.env.CI) throw new Error(why)
      return { skipped: why }
    }
    try {
      await assertProperty(
        fc.asyncProperty(fc.constantFrom(...SHAPES), (shape) => walk(browser, shape)),
        { runs, seed },
      )
    } finally {
      await browser.close()
    }
  },
}
