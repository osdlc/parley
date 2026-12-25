/**
 * The served pages under their own CSP, in a real browser. Every example page loads and saves with
 * no policy violation, and so does its file viewer on a text file and on a PDF; an inline handler
 * added to the page is blocked. A LAN link clicked on another site gets through the token check.
 * The other browser tests also run under the CSP, through `cspSafe`. Runs under `@playwright/test`;
 * a missing Chromium fails the run. The pdf.js test also needs the CDN (cdnjs); it is skipped when
 * that is unreachable, but not in CI.
 */
import { copyFileSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { createServer, type Server as HttpServer } from 'node:http'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'

import { chromium, expect, test } from '@playwright/test'
import { spawnRunner } from '@osdlc/command-seam'

import { startServer, type Server } from '../src/commands/serve.ts'
import { PDFJS_LIB, PDFJS_WORKER } from '../src/lib/page/viewer.ts'
import { cspSafe } from './csp-wait.ts'
import { pdf, stream } from './fixtures.ts'

interface Page {
  goto(url: string): Promise<unknown>
  addInitScript(script: string): Promise<void>
  evaluate<T>(fn: string): Promise<T>
  click(selector: string): Promise<void>
  url(): string
  waitForFunction(expr: string, arg?: unknown, opts?: { timeout: number }): Promise<unknown>
  on(
    event: 'response',
    fn: (r: { status(): number; request(): { resourceType(): string } }) => void,
  ): void
  keyboard: { press(key: string): Promise<void> }
  route(
    url: string,
    handler: (route: {
      fulfill(r: { status: number; headers: Record<string, string>; body: string }): Promise<void>
    }) => unknown,
  ): Promise<void>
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

const DOC = {
  id: 'demo',
  title: 'Demo',
  created: '2026-10-11',
  blocks: [{ type: 'prose', id: 'p1', text: 'Hello.' }],
  questions: [
    {
      id: 'q1',
      kind: 'single',
      prompt: 'Pick',
      options: [
        { id: 'a', title: 'A' },
        { id: 'b', title: 'B' },
      ],
    },
  ],
}
test.afterAll(() => {
  test.setTimeout(60_000)
  return browser?.close()
})

const EXAMPLES = join(import.meta.dirname, '../examples')

/** An 8x8 red JPEG 2000 image over the whole page; pdf.js decodes it with WebAssembly. */
const RED_J2K =
  '/0//UQAvAAAAAAAIAAAACAAAAAAAAAAAAAAACAAAAAgAAAAAAAAAAAADBwEBBwEBBwEB/1IADAAAAAEBAAQEAAH/XAAEQED/ZAAlAAFDcmVhdGVkIGJ5IE9wZW5KUEVHIHZlcnNpb24gMi41LjT/kAAKAAAAAABAAAH/k8fUGBFQVK+CPUgAAYSEv8HyCxQAXKJ9tpAAAwkI34CQFABcr/yQiAAAABhIRZhAwkJf/9k='
const JPX = [
  '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 200] /Contents 4 0 R /Resources << /XObject << /Im1 5 0 R >> >> >>',
  stream('', 'q 200 0 0 200 0 0 cm /Im1 Do Q'),
  stream(
    '/Type /XObject /Subtype /Image /Width 8 /Height 8 /Filter /JPXDecode',
    Buffer.from(RED_J2K, 'base64').toString('latin1'),
  ),
]

/** Whether the pdf.js CDN answers; the pdf.js tests need it. */
const ONLINE = await fetch(PDFJS_LIB, { method: 'HEAD', signal: AbortSignal.timeout(5000) }).then(
  (r) => r.ok,
  () => false,
)
/** Records what the page passes to pdf.js's getDocument, through a proxy on the library global. */
const RECORD_GET_DOCUMENT = `(() => { let lib; Object.defineProperty(globalThis, 'pdfjsLib', { configurable: true, get: () => lib, set: (v) => { lib = new Proxy(v, { get: (t, k) => k === 'getDocument' ? (p) => { window.__getDocument = JSON.parse(JSON.stringify(p)); return t.getDocument(p); } : Reflect.get(t, k) }); } }); })()`
const open = (path: string) =>
  `(() => { const a = document.createElement('a'); a.href = '/f/${path}'; a.textContent = 'f'; document.body.append(a); a.click(); })()`
const OPEN_PDF = open('doc.pdf')

const VIOLATIONS = `window.__violations = []; document.addEventListener('securitypolicyviolation', (e) => window.__violations.push(e.violatedDirective + ' ' + e.blockedURI))`
const SAVED = `document.querySelector('#persist')?.textContent === 'saved to server'`

test.describe('pages under their CSP', () => {
  let base: string
  let dir: string
  let server: Server | undefined
  let storybook: HttpServer | undefined
  let port = 0
  test.beforeAll(async () => {
    base = mkdtempSync(join(tmpdir(), 'parley-csp-'))
    dir = join(base, 'docs/parley')
    mkdirSync(dir, { recursive: true })
    writeFileSync(join(dir, 'demo.json'), JSON.stringify(DOC))
    const examples = readdirSync(EXAMPLES, { recursive: true, encoding: 'utf8' })
    for (const f of examples.filter((e) => e.endsWith('.json')))
      copyFileSync(join(EXAMPLES, f), join(dir, basename(f)))
    writeFileSync(join(base, 'notes.ts'), 'export const a = 1\n')
    writeFileSync(join(base, 'doc.pdf'), pdf())
    writeFileSync(join(base, 'jpx.pdf'), pdf(JPX))
    const git = spawnRunner('git')
    git.run(['init', '-q'], { cwd: base })
    git.run(['add', '-A'], { cwd: base, env: { GIT_CONFIG_GLOBAL: '/dev/null' } })
    // A stand-in Storybook whose story runs an inline script of its own.
    storybook = createServer((req, res) => {
      if (req.url?.startsWith('/index.json')) return res.end('{"entries":{}}')
      res.writeHead(200, { 'content-type': 'text/html' })
      res.end('<p>story</p><script>document.title = "ran"</script>')
    })
    await new Promise<void>((ok) => storybook!.listen(0, '127.0.0.1', ok))
    const sb = storybook.address() as { port: number }
    server = startServer({ dir, port: 0, root: base, storybook: `http://localhost:${sb.port}` })
    port = await server.ready
  })
  test.afterAll(async () => {
    test.setTimeout(60_000)
    await server?.close()
    storybook?.close()
    rmSync(base, { recursive: true, force: true })
  })

  test("the shell's scripts run with no violation; an injected handler does not", async () => {
    const page = cspSafe(await browser!.newPage())
    await page.addInitScript(VIOLATIONS)
    await page.goto(`http://127.0.0.1:${port}/d/demo`)
    await page.waitForFunction(SAVED)
    expect(await page.evaluate<string[]>('window.__violations')).toEqual([])

    await page.evaluate(
      `document.body.insertAdjacentHTML('beforeend', '<img src="/nope.png" onerror="window.pwned = 1">')`,
    )
    await page.waitForFunction('window.__violations.length > 0')
    expect(await page.evaluate<unknown>('window.pwned')).toBeUndefined()
    expect((await page.evaluate<string[]>('window.__violations'))[0]).toMatch(/^script-src/)
    await page.close()
  })

  test('every example, and the file viewer on a text file and a PDF, run with no violation', async () => {
    test.setTimeout(180_000)
    const ids = readdirSync(dir)
      .filter((f) => f.endsWith('.json') && f !== 'demo.json')
      .map((f) => f.slice(0, -5))
    expect(ids.length).toBeGreaterThan(5)
    for (const id of ids) {
      const page = cspSafe(await browser!.newPage())
      await page.addInitScript(VIOLATIONS)
      await page.goto(`http://127.0.0.1:${port}/d/${id}`)
      await page.waitForFunction(SAVED)
      // The viewer opens on a click on any /f/ link; one is added for each file.
      for (const [path, shown] of [
        ['notes.ts', `document.querySelector('#viewer-doc .fileview')`],
        // pdf.js comes from its CDN; offline the page falls back to the browser's own viewer.
        ['doc.pdf', `document.querySelector('#viewer-doc canvas, #viewer-doc .pdf-frame')`],
      ] as const) {
        await page.evaluate(
          `(() => { const a = document.createElement('a'); a.href = '/f/${path}'; a.textContent = 'f'; document.body.append(a); a.click(); })()`,
        )
        await page.waitForFunction(shown, undefined, { timeout: 15000 })
        await page.keyboard.press('Escape')
        await page.waitForFunction(`document.querySelector('#viewer').hidden`)
      }
      expect({ id, violations: await page.evaluate<string[]>('window.__violations') }).toEqual({
        id,
        violations: [],
      })
      await page.close()
    }
  })
  test('pdf.js 4.x renders a PDF with eval off, and both of its files must match their hash', async () => {
    test.skip(!ONLINE && !process.env.CI)
    test.setTimeout(60_000)
    const page = cspSafe(await browser!.newPage())
    await page.addInitScript(VIOLATIONS)
    await page.addInitScript(RECORD_GET_DOCUMENT)
    await page.goto(`http://127.0.0.1:${port}/d/demo`)
    await page.waitForFunction(SAVED)
    await page.evaluate(OPEN_PDF)
    await page.waitForFunction(`document.querySelector('#viewer-doc canvas')`, undefined, {
      timeout: 15000,
    })
    const [major, minor] = (await page.evaluate<string>('window.pdfjsLib.version'))
      .split('.')
      .map(Number)
    expect(major! > 4 || (major === 4 && minor! >= 2)).toBe(true)
    expect(await page.evaluate<unknown>('window.__getDocument')).toMatchObject({
      url: '/f/doc.pdf',
      isEvalSupported: false,
    })
    // A JPEG 2000 image decodes: pdf.js compiles its decoder from WebAssembly, which the CSP allows.
    await page.keyboard.press('Escape')
    await page.evaluate(open('jpx.pdf'))
    await page.waitForFunction(
      `(() => { const c = document.querySelector('#viewer-doc canvas'); if (!c) return false; const [r, g] = c.getContext('2d').getImageData(c.width / 2, c.height / 2, 1, 1).data; return r > 150 && g < 80; })()`,
      undefined,
      { timeout: 15000 },
    )
    expect(await page.evaluate<string[]>('window.__violations')).toEqual([])
    await page.close()

    // A library or a worker that does not match its hash does not run; the browser's viewer shows the PDF.
    for (const url of [PDFJS_LIB, PDFJS_WORKER]) {
      const tampered = cspSafe(await browser!.newPage())
      await tampered.route(url, (route) =>
        route.fulfill({
          status: 200,
          headers: { 'access-control-allow-origin': '*', 'content-type': 'text/javascript' },
          body: 'globalThis.tampered = 1',
        }),
      )
      await tampered.goto(`http://127.0.0.1:${port}/d/demo`)
      await tampered.waitForFunction(SAVED)
      await tampered.evaluate(OPEN_PDF)
      // The fallback frame is the check. It shows within the loader's 8 s timeout, or at once on a hash mismatch.
      await tampered.waitForFunction(
        `document.querySelector('#viewer-doc .pdf-frame') || document.querySelector('#viewer-doc canvas')`,
        undefined,
        { timeout: 12000 },
      )
      expect(await tampered.evaluate<boolean>(`!!document.querySelector('.pdf-frame')`)).toBe(true)
      // A tampered library runs on the page; a tampered worker runs in its own scope, never on the page.
      if (url === PDFJS_LIB) {
        expect(await tampered.evaluate<unknown>('globalThis.tampered')).toBeUndefined()
      }
      await tampered.close()
    }
  })
})

test.describe('the LAN link and the file page', () => {
  let base: string
  let server: Server | undefined
  let other: HttpServer | undefined
  let port = 0
  let otherPort = 0
  test.beforeAll(async () => {
    base = mkdtempSync(join(tmpdir(), 'parley-lan-'))
    mkdirSync(join(base, 'docs'))
    writeFileSync(join(base, 'docs/demo.json'), JSON.stringify(DOC))
    writeFileSync(join(base, 'notes.ts'), 'export const a = 1\n')
    const git = spawnRunner('git')
    git.run(['init', '-q'], { cwd: base })
    git.run(['add', '-A'], { cwd: base, env: { GIT_CONFIG_GLOBAL: '/dev/null' } })
    server = startServer({ dir: join(base, 'docs'), port: 0, root: base, token: 'tok-123' })
    port = await server.ready
    // Another site (localhost is a different site from 127.0.0.1) with the link on it, as a chat would show it.
    other = createServer((_req, res) => {
      res.writeHead(200, { 'content-type': 'text/html' })
      res.end(`<a id="go" href="http://127.0.0.1:${port}/d/demo?t=tok-123">review</a>`)
    })
    await new Promise<void>((ok) => other!.listen(0, '127.0.0.1', ok))
    otherPort = (other.address() as { port: number }).port
  })
  test.afterAll(async () => {
    test.setTimeout(60_000)
    await server?.close()
    other?.close()
    rmSync(base, { recursive: true, force: true })
  })

  test('a link clicked on another site opens the page and saves', async () => {
    test.setTimeout(20_000)
    const page = cspSafe(await browser!.newPage())
    await page.goto(`http://localhost:${otherPort}/`)
    const documents: number[] = []
    page.on('response', (r) => {
      if (r.request().resourceType() === 'document') documents.push(r.status())
    })
    await page.click('#go')
    await page.waitForFunction(`location.pathname === '/d/demo'`)
    expect(page.url()).toBe(`http://127.0.0.1:${port}/d/demo`)
    // The link's 302 sets the cookie; the page it leads to must come back 200, not 401.
    await page.waitForFunction(`document.readyState === 'complete'`)
    expect(documents).toEqual([302, 200])
    await page.waitForFunction(SAVED)
    await page.close()
  })

  test('Back returns to the server page that opened a file, else opens the index', async () => {
    test.setTimeout(20_000)
    const page = cspSafe(await browser!.newPage())
    await page.goto(`http://127.0.0.1:${port}/?t=tok-123`)
    await page.goto(`http://127.0.0.1:${port}/d/demo`)
    await page.evaluate(`location.href = '/f/notes.ts'`)
    await page.waitForFunction(
      `location.pathname === '/f/notes.ts' && !!document.getElementById('back')`,
    )
    await page.click('#back')
    await page.waitForFunction(`location.pathname === '/d/demo'`)
    const fresh = cspSafe(await browser!.newPage())
    await fresh.goto(`http://127.0.0.1:${port}/f/notes.ts?t=tok-123`)
    await fresh.click('#back')
    await fresh.waitForFunction(`location.pathname === '/'`)
    await page.close()
    await fresh.close()
  })
})
