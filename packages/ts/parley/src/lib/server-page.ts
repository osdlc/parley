/**
 * The server page, `/server`: the server's load in four groups, with the index's chrome and
 * settings. Its script fetches `/server.json` every few seconds while the tab is shown and writes
 * each number again, as the server first wrote it (lib/load-format.ts).
 */
import { escapeHtml } from './doc.ts'
import { INDEX_SCRIPT, indexStyles } from './index-page.ts'
import { type Format, showAt } from './load-format.ts'
import { cornerHtml } from './page/corner.ts'
import { SPRITE_HTML } from './page/icons.ts'
import { loadKitJs, minifyJs } from './page/minify.ts'
import { route } from './prose-kit.ts'
import type { ServerLoad } from './server-load.ts'

/** How often the page fetches the numbers again. */
export const REFRESH_MS = 3000

/** Each group's title and rows: the label, the key in `/server.json` and how it is shown. */
const GROUPS: [string, [string, string, Format][]][] = [
  [
    'Process',
    [
      ['Resident memory', 'process.rss', 'bytes'],
      ['Heap used', 'process.heapUsed', 'bytes'],
      ['Heap total', 'process.heapTotal', 'bytes'],
      ['CPU, of one core', 'process.cpu', 'pct'],
      ['Uptime', 'process.uptime', 'time'],
      ['Runtime', 'process.runtime', 'text'],
    ],
  ],
  [
    'Machine',
    [
      ['Load, 1 · 5 · 15 min', 'machine.load', 'load'],
      ['CPUs', 'machine.cpus', 'n'],
      ['Free memory', 'machine.free', 'bytes'],
      ['Total memory', 'machine.total', 'bytes'],
    ],
  ],
  [
    'Event loop',
    [
      ['Delay, median', 'loop.p50', 'ms'],
      ['Delay, p99', 'loop.p99', 'ms'],
      ['Delay, longest', 'loop.max', 'ms'],
    ],
  ],
  [
    'parley',
    [
      ['Version', 'parley.version', 'text'],
      ['Build', 'parley.build', 'text'],
      ['Documents', 'parley.documents', 'n'],
      ['Pages connected', 'parley.pages', 'n'],
      ['Saves since start', 'parley.saves', 'n'],
    ],
  ],
]

/**
 * The page's own script, beside the index's settings script. It fetches the numbers from its own
 * path with `.json` added, so it is the same text under any base, and its CSP hash holds. The build
 * bakes in the minified text.
 */
declare const __PARLEY_SERVER_SCRIPT__: string | undefined
export const SERVER_SCRIPT: string =
  typeof __PARLEY_SERVER_SCRIPT__ === 'string'
    ? __PARLEY_SERVER_SCRIPT__
    : minifyJs(`(() => {
  ${loadKitJs()}
  const src = location.pathname + '.json';
  const note = document.getElementById('load-note');
  let busy = false;
  async function refresh() {
    if (document.hidden || busy) return;
    busy = true;
    try {
      const r = await fetch(src, { cache: 'no-store' });
      if (!r.ok) {
        note.textContent = 'The server answered ' + r.status + '. Trying again.';
        note.dataset.away = '';
        return;
      }
      const load = await r.json();
      for (const el of document.querySelectorAll('[data-k]')) el.textContent = loadKit.showAt(load, el.dataset.k, el.dataset.f);
      note.textContent = 'Updated ' + new Date().toLocaleTimeString() + '. It updates every ${REFRESH_MS / 1000} s while this tab is shown.';
      delete note.dataset.away;
    } catch {
      note.textContent = "Can't reach the server. Trying again.";
      note.dataset.away = '';
    } finally {
      busy = false;
    }
  }
  setInterval(refresh, ${REFRESH_MS});
  document.addEventListener('visibilitychange', refresh);
})()`)

/** The page, with the numbers of one sample. */
export function serverPage(load: ServerLoad): string {
  const value = (key: string, f: Format) =>
    `<span data-k="${key}" data-f="${f}">${escapeHtml(showAt(load, key, f))}</span>`
  const cards = GROUPS.map(
    ([title, rows]) =>
      `<section class="card load" aria-label="${escapeHtml(title)}"><h2>${escapeHtml(title)}</h2><dl>${rows
        .map(([label, key, f]) => `<dt>${escapeHtml(label)}</dt><dd>${value(key, f)}</dd>`)
        .join('')}</dl></section>`,
  ).join('\n')
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Server · parley</title>
<script>${INDEX_SCRIPT}</script>
<style>${indexStyles()}</style>
</head>
<body>
<header class="top"><a class="brand" href="${route('/')}">parley</a><span class="sep">/</span><span>Server</span>${cornerHtml()}</header>
<main class="wrap">
  <h1>Server</h1>
  <p class="load-lead">CPU and event loop delay are over the last ${value('window', 'time')}.</p>
  <div class="cards">${cards}</div>
  <p class="load-note" id="load-note">It updates every ${REFRESH_MS / 1000} s while this tab is shown.</p>
</main>
${SPRITE_HTML}
<script>${SERVER_SCRIPT}</script>
</body>
</html>
`
}
