/**
 * The block gallery: a development page with every block type, rendered as the reviewer sees it, in
 * light and dark, beside its data, its field reference and its JSON Schema. `npm run gallery`
 * serves it; it ships nothing in `parley.mjs` or in any page.
 *
 * It runs a real `parley serve` on a temporary folder holding one document per case
 * (`gallery-cases.ts`), so each frame is the real page, with the reviewer's comments and choices
 * where a case seeds them. The gallery sits in front of that server on one origin: it serves the
 * index and the edit route, and passes every other request through. A frame asks for
 * `/d/<case>?theme=light|dark`; the gallery sets the theme that page reads, so both themes show at
 * once. Editing a case's JSON runs `check`: its messages show under the editor, and a valid edit is
 * written to the case's document, which the served page re-renders in place.
 *
 *   npm run gallery            # http://127.0.0.1:4400/
 *   npm run gallery -- --port 0
 */
import { createHash } from 'node:crypto'
import { cpSync, existsSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import {
  createServer,
  request,
  type IncomingMessage,
  type Server,
  type ServerResponse,
} from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { startServer, type Server as ParleyServer } from '../src/commands/serve.ts'
import { CATALOGUE, CATEGORIES, typesIn } from '../src/lib/catalogue.ts'
import { inspectDoc } from '../src/lib/compose.ts'
import { escapeHtml } from '../src/lib/doc.ts'
import { blockFields, blockTypeSchema, note, type BlockType } from '../src/lib/reference.ts'
import { EXAMPLES_DIR, type GalleryCase, galleryCases, wrap } from './gallery-cases.ts'

export interface Gallery {
  /** The gallery's origin, `http://127.0.0.1:<port>`. */
  url: string
  cases: GalleryCase[]
  /** The temporary folder holding the case documents. */
  dir: string
  close(): Promise<void>
}

const THEMES = ['light', 'dark'] as const

/** Sets the theme the page reads from `localStorage`, so a frame shows the theme it was asked for. */
const themeScript = (theme: string): string =>
  `(()=>{try{const g=Storage.prototype.getItem;Storage.prototype.getItem=function(k){return k==='parley:theme'?${JSON.stringify(theme)}:g.call(this,k)}}catch(e){}})()`

const firstSentence = (s: string): string => s.replace(/\s+/g, ' ').split(/(?<=\.)\s/)[0] ?? ''

function fieldTable(type: BlockType): string {
  const rows = blockFields(type)
    .filter((f) => !f.path.includes('.') && !f.path.includes('['))
    .map(
      (f) =>
        `<tr><td><code>${escapeHtml(f.path)}</code></td><td>${escapeHtml(f.type)}</td><td>${f.required ? 'yes' : ''}</td><td>${escapeHtml(firstSentence(note(type, f.path, true)))}</td></tr>`,
    )
  return rows.length
    ? `<table><thead><tr><th>field</th><th>type</th><th>required</th><th>meaning</th></tr></thead><tbody>${rows.join('')}</tbody></table>`
    : '<p>No fields beyond id, type, title and source.</p>'
}

function caseHtml(c: GalleryCase): string {
  const ok = c.problems.length === 0
  const frames = THEMES.map(
    (theme) =>
      `<figure><figcaption>${theme}</figcaption><iframe title="${escapeHtml(`${c.type} ${c.label}, ${theme}`)}" data-theme="${theme}" data-src="/d/${c.id}?theme=${theme}"${ok ? ` src="/d/${c.id}?theme=${theme}" loading="lazy"` : ''}></iframe></figure>`,
  ).join('')
  return `<article class="case" data-case="${c.id}" data-state="${ok ? 'ok' : 'rejected'}">
<h3>${escapeHtml(c.label)}</h3><p class="note">${escapeHtml(c.note)}</p>
<div class="edit"><details><summary>Data (edit to re-render)</summary><textarea spellcheck="false" aria-label="${escapeHtml(`${c.type} ${c.label} JSON`)}">${escapeHtml(JSON.stringify(c.doc.blocks[0], null, 2))}</textarea></details>
<ul class="msgs" aria-live="polite">${c.problems.map((p) => `<li>${escapeHtml(p)}</li>`).join('')}</ul></div>
<div class="frames"${ok ? '' : ' hidden'}>${frames}</div></article>`
}

/** The index page. */
export function galleryPage(cases: GalleryCase[]): string {
  const types = (Object.keys(CATEGORIES) as (keyof typeof CATEGORIES)[]).flatMap((cat) =>
    typesIn(cat).map((type) => ({ cat, type })),
  )
  const nav = (Object.keys(CATEGORIES) as (keyof typeof CATEGORIES)[])
    .map(
      (cat) =>
        `<li><b>${cat}</b> ${typesIn(cat)
          .map((t) => `<a href="#type-${t}">${t}</a>`)
          .join(' ')}</li>`,
    )
    .join('')
  const sections = types
    .map(({ cat, type }) => {
      const e = CATALOGUE[type]!
      return `<section class="type" id="type-${type}" data-type="${type}">
<h2>${type}</h2><p class="meta">${cat} · ${e.tags.join(', ')}</p><p>${escapeHtml(e.summary)}</p>
<details><summary>Fields</summary>${fieldTable(type)}</details>
<details><summary>JSON Schema</summary><pre>${escapeHtml(JSON.stringify(blockTypeSchema(type), null, 2))}</pre></details>
${cases
  .filter((c) => c.type === type)
  .map(caseHtml)
  .join('\n')}</section>`
    })
    .join('\n')
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Parley block gallery</title><style>
:root{color-scheme:light dark;--bg:#fff;--fg:#1d1d1f;--mut:#5c5c63;--line:#d6d6db;--bad:#b3261e}
@media (prefers-color-scheme:dark){:root{--bg:#161618;--fg:#f2f2f5;--mut:#a4a4ad;--line:#3a3a40;--bad:#ff8a80}}
body{margin:0;background:var(--bg);color:var(--fg);font:14px/1.5 system-ui,sans-serif;padding:1rem 1.25rem 4rem}
h1{font-size:1.4rem;margin:.2rem 0}h2{font-size:1.2rem;margin:2.5rem 0 .2rem;border-top:1px solid var(--line);padding-top:1rem}h3{font-size:1rem;margin:1.2rem 0 .1rem}
.meta,.note{color:var(--mut);margin:.1rem 0}ul.cats{list-style:none;padding:0}ul.cats li{margin:.2rem 0}ul.cats a{margin-right:.6rem}
table{border-collapse:collapse}td,th{border:1px solid var(--line);padding:.2rem .5rem;text-align:left;vertical-align:top}
pre,textarea{font:12px/1.4 ui-monospace,monospace;width:100%;box-sizing:border-box;background:transparent;color:inherit;border:1px solid var(--line);border-radius:4px;padding:.4rem}
pre{max-height:20rem;overflow:auto}textarea{min-height:14rem}
.msgs{color:var(--bad);margin:.3rem 0;padding-left:1.2rem}.msgs:empty{display:none}.msgs.fine{color:var(--mut)}
.frames{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,520px),1fr));gap:.75rem;margin-top:.5rem}
figure{margin:0}figcaption{color:var(--mut);font-size:12px}iframe{width:100%;height:520px;border:1px solid var(--line);border-radius:4px}
</style></head><body><h1>Parley block gallery</h1>
<p class="note">${types.length} block types from the catalogue. Each case is a real page: light and dark, the data, the field reference and the JSON Schema. Edit a case's data to re-render it; <code>check</code> reports problems under the editor.</p>
<ul class="cats">${nav}</ul>
${sections}
<script>
for (const art of document.querySelectorAll('article.case')) {
  const area = art.querySelector('textarea'), msgs = art.querySelector('.msgs'), frames = art.querySelector('.frames');
  let timer = 0, seq = 0;
  area.addEventListener('input', () => {
    clearTimeout(timer);
    timer = setTimeout(async () => {
      const mine = ++seq;
      let block;
      try { block = JSON.parse(area.value); } catch (e) { msgs.className = 'msgs'; msgs.innerHTML = ''; const li = document.createElement('li'); li.textContent = 'not JSON: ' + e.message; msgs.append(li); return; }
      const r = await fetch('/gallery/save/' + art.dataset.case, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(block) });
      const j = await r.json();
      if (mine !== seq) return;
      msgs.innerHTML = '';
      msgs.className = j.ok ? 'msgs fine' : 'msgs';
      for (const m of j.ok ? ['check passes' + (j.warnings.length ? ', with warnings' : '')].concat(j.warnings) : j.problems) { const li = document.createElement('li'); li.textContent = m; msgs.append(li); }
      if (j.ok && frames.hidden) { frames.hidden = false; for (const f of frames.querySelectorAll('iframe')) f.src = f.dataset.src; art.dataset.state = 'ok'; }
    }, 400);
  });
}
</script></body></html>`
}

/** Send the request to the parley server; an HTML page asked for with `?theme=` gets that theme. */
function pass(req: IncomingMessage, res: ServerResponse, port: number): void {
  const url = new URL(req.url ?? '/', 'http://x')
  const theme =
    req.method === 'GET' && url.pathname.startsWith('/d/') ? url.searchParams.get('theme') : null
  url.searchParams.delete('theme')
  const origin = `http://127.0.0.1:${port}`
  const headers = { ...req.headers, host: `127.0.0.1:${port}`, 'accept-encoding': 'identity' }
  if (headers.origin) headers.origin = origin
  delete headers.referer
  const up = request(
    { host: '127.0.0.1', port, method: req.method, path: url.pathname + url.search, headers },
    (r) => {
      const type = String(r.headers['content-type'] ?? '')
      if (!theme || !type.startsWith('text/html')) {
        res.writeHead(r.statusCode ?? 502, r.headers)
        r.pipe(res)
        return
      }
      const chunks: Buffer[] = []
      r.on('data', (c: Buffer) => chunks.push(c))
      r.on('end', () => {
        const script = themeScript(theme === 'dark' ? 'dark' : 'light')
        const hash = `'sha256-${createHash('sha256').update(script).digest('base64')}'`
        const out = { ...r.headers }
        delete out['content-length']
        const csp = out['content-security-policy']
        if (typeof csp === 'string')
          out['content-security-policy'] = csp.replace('script-src ', `script-src ${hash} `)
        res.writeHead(r.statusCode ?? 502, out)
        const html = Buffer.concat(chunks).toString('utf8')
        // After `<head>`, so the doctype stays first.
        res.end(html.replace(/<head[^>]*>/i, (m) => `${m}<script>${script}</script>`))
      })
    },
  )
  up.on('error', () => {
    if (!res.headersSent) res.writeHead(502)
    res.end('the parley server is not reachable')
  })
  req.pipe(up)
}

/** `decodeURIComponent` that leaves a malformed escape as it is, so the lookup finds no case. */
const safeDecode = (s: string): string => {
  try {
    return decodeURIComponent(s)
  } catch {
    return s
  }
}

/** The most a save body may hold. */
export const MAX_BODY = 1_000_000

/** The body as text; rejects with `TOO_BIG` past {@link MAX_BODY}. */
const TOO_BIG = new Error('body too large')
function body(req: IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = []
    let size = 0
    req.on('data', (c: Buffer) => {
      size += c.length
      if (size > MAX_BODY) {
        reject(TOO_BIG)
        req.destroy()
      } else chunks.push(c)
    })
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')))
    req.on('error', reject)
  })
}

/** Start the gallery. `port` 0 picks a free port. */
export async function startGallery(
  opts: { port?: number; examples?: string } = {},
): Promise<Gallery> {
  const examples = opts.examples ?? EXAMPLES_DIR
  const cases = galleryCases(examples)
  const dir = mkdtempSync(join(tmpdir(), 'parley-gallery-'))
  // The media a case names sits in an `x/` folder beside its example document.
  for (const e of readdirSync(examples, { withFileTypes: true, recursive: true }))
    if (e.isDirectory() && e.name === 'x')
      cpSync(join(e.parentPath, e.name), join(dir, 'x'), { recursive: true })
  const written = (c: GalleryCase) => {
    writeFileSync(join(dir, `${c.id}.json`), JSON.stringify(c.doc, null, 2))
  }
  for (const c of cases) {
    if (c.problems.length) continue
    written(c)
    if (c.answers)
      writeFileSync(join(dir, `${c.id}.answers.json`), JSON.stringify(c.answers, null, 2))
  }
  const parley: ParleyServer = startServer({ dir, port: 0, root: dir })
  const inner = await parley.ready
  const byId = new Map(cases.map((c) => [c.id, c]))
  const page = galleryPage(cases)

  async function save(id: string, req: IncomingMessage, res: ServerResponse): Promise<void> {
    const c = byId.get(safeDecode(id))
    const send = (code: number, data: unknown) => {
      res.writeHead(code, { 'content-type': 'application/json' })
      res.end(JSON.stringify(data))
    }
    if (!c) return send(404, { ok: false, problems: [`no case "${id}"`] })
    if (!String(req.headers['content-type'] ?? '').startsWith('application/json'))
      return send(415, { ok: false, problems: ['send the block as application/json'] })
    let block: unknown
    try {
      block = JSON.parse(await body(req))
    } catch (e) {
      return e === TOO_BIG
        ? send(413, { ok: false, problems: ['the body is over 1 MB'] })
        : send(400, { ok: false, problems: ['the body is not JSON'] })
    }
    if (typeof block !== 'object' || block === null || Array.isArray(block))
      return send(400, { ok: false, problems: ['the block must be a JSON object'] })
    const doc = wrap(c.id, block as never, c.doc.questions)
    const report = inspectDoc(doc, doc.id)
    if (report.errors.length) return send(200, { ok: false, problems: report.errors })
    writeFileSync(join(dir, `${c.id}.json`), JSON.stringify(doc, null, 2))
    send(200, { ok: true, problems: [], warnings: report.warnings })
  }

  let port = 0
  /** Only this server's own loopback names, as Host and as Origin: no other page may read or write. */
  const local = (req: IncomingMessage): boolean => {
    const names = [`127.0.0.1:${port}`, `localhost:${port}`]
    const origin = req.headers.origin
    return (
      names.includes(String(req.headers.host ?? '').toLowerCase()) &&
      (origin === undefined || names.some((n) => origin === `http://${n}`))
    )
  }

  const http: Server = createServer((req, res) => {
    const path = (req.url ?? '/').split('?')[0]
    if (!local(req)) {
      res.writeHead(403)
      res.end('the gallery answers loopback requests only')
    } else if (req.method === 'GET' && path === '/') {
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' })
      res.end(page)
    } else if (req.method === 'POST' && path?.startsWith('/gallery/save/'))
      save(path.slice('/gallery/save/'.length), req, res).catch(() => {
        if (!res.headersSent) res.writeHead(500, { 'content-type': 'application/json' })
        res.end(JSON.stringify({ ok: false, problems: ['the gallery failed to save'] }))
      })
    else pass(req, res, inner)
  })
  await new Promise<void>((ok) => http.listen(opts.port ?? 0, '127.0.0.1', ok))
  port = (http.address() as AddressInfo).port
  return {
    url: `http://127.0.0.1:${port}`,
    cases,
    dir,
    async close() {
      http.closeAllConnections()
      await new Promise((ok) => http.close(ok))
      await parley.close()
      if (existsSync(dir)) rmSync(dir, { recursive: true, force: true })
    },
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const i = process.argv.indexOf('--port')
  const port = i >= 0 ? Number(process.argv[i + 1]) : 4400
  const g = await startGallery({ port })
  process.stdout.write(`block gallery: ${g.url}/ (${g.cases.length} cases; Ctrl-C to stop)\n`)
  const stop = () => void g.close().then(() => process.exit(0))
  process.on('SIGINT', stop)
  process.on('SIGTERM', stop)
}
