/**
 * The page's inline script: one IIFE, no framework, no build step. Each part is a slice of the
 * IIFE's body; they share its scope, so a part may call a function another declares.
 */
import { AGENT_LINE_JS } from '../agent-line.ts'
import { ANNOTATIONS_JS, QUOTED_WORDS_JS } from './annotations.ts'
import { CALLOUT_JS } from './callout.ts'
import { COMMENT_FORMS_JS, COMMENTS_JS, THREADS_JS } from './comments.ts'
import { DETAIL_JS } from './detail.ts'
import { EXPORT_JS } from './export-sheet.ts'
import { NAME_JS } from './identity.ts'
import { SHARE_JS } from './lan-share.ts'
import { FINISH_JS } from './finish.ts'
import { LIGHTBOX_JS } from './lightbox.ts'
import { LINE_LINKS_JS } from './line-links.ts'
import { CANVAS_JS } from './canvas.ts'
import { CHROME_JS } from './chrome.ts'
import { MARKS_JS } from './marks.ts'
import { DOCKS_JS, DOCS_MENU_JS, SELECTION_JS } from './navigation.ts'
import { PREFERENCES_JS } from './preferences.ts'
import { CHECKS_JS } from './checks.ts'
import { KEEP_JS } from './keep.ts'
import { CHOICES_JS, QUESTIONS_JS } from './questions.ts'
import { SEEN_JS } from './seen.ts'
import { SEND_JS } from './send.ts'
import { SHEET_JS } from './sheet.ts'
import { ORIENTATION_JS } from './orientation.ts'
import { NOTICE_JS } from './status.ts'
import { FINDINGS_JS } from './findings.ts'
import { STEPS_JS } from './steps.ts'
import { THREAD_VIEW_JS } from './thread-view.ts'
import { STORYBOOK_JS } from './storybook.ts'
import { ackKitJs, matchKitJs, minifyJs, proseKitJs } from './minify.ts'
import { KEYS, PALETTE_JS } from './palette.ts'
import { SWAP_JS, SYNC_JS } from './sync.ts'
import { UNREAD_JS } from './unread.ts'
import { VIEWER_JS } from './viewer.ts'
import { RECT_JS } from './rects.ts'

/** Page state and DOM helpers every part uses. */
export const STATE_JS = `\
  /** A control's words, after its icon (ctl). g also changes the icon. A number stands apart: it shows whatever Buttons says. */
  function setCtl(b, text, g) {
    if (g) $('use', b).setAttribute('href', '#i-' + g);
    $$('.w, .ctl-n', b).forEach((x) => x.remove());
    $('.ic', b).insertAdjacentHTML('afterend', text.replace(/\\d+|\\D+/g, (t) => (/\\d/.test(t) ? '<b class="ctl-n">' + t + '</b>' : '<span class="w">' + esc(t) + '</span>')));
  }
  /** A Copy button after its copy. */
  function copied(b) { setCtl(b, 'Copied', 'check'); setTimeout(() => setCtl(b, 'Copy', 'copy'), 1200); }
  // DATA, ORDER and QBY are replaced when a rewritten document is swapped in (swapDoc).
  // Maps keyed by an id (or by one from the answers file) have no prototype, so constructor and
  // __proto__ read and write like any other id.
  function dict(o) { return Object.assign(Object.create(null), o); }
  function readData(d) { d.sectionOf = dict(d.sectionOf || {}); d.nodeTitles = dict(d.nodeTitles || {}); d.qAt = dict(d.qAt || {}); return d; }
  let DATA = readData(JSON.parse(document.getElementById('parley-data').textContent));
  // The path the server is mounted under (RenderOptions.base); every server route is under it.
  const BASE = DATA.base || '';
  const KEY = 'parley:answers:' + DATA.doc;
  let ORDER = DATA.nav.map((e) => e.id);
  let answers = { doc: DATA.doc, updated: new Date(0).toISOString(), verdict: 'reviewing', comments: [], choices: dict() };
  // \`hosted\`: the page came from a server. \`server\`: the last write reached it. While false, answers
  // are kept in this browser and this page retries the server; a tab closed meanwhile leaves them
  // in this browser only (a later load reads the server's copy).
  // \`met\`: the server has answered for this document since the page loaded.
  let hosted = false, met = false;
  let server = false;
  let selected = null;
  let savedAt = 0;
  // A random id for a comment or message. getRandomValues, not randomUUID: a LAN server serves
  // plain http, where randomUUID is missing.
  const rid = () => Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => b.toString(16).padStart(2, '0')).join('');
  // This page load, stamped on each answer it gives, so the server keeps another tab's answer it replaces.
  const TAB = rid();
  // Agent messages already on screen, so one that arrives later fades in rather than popping.
  // Seeded on the first render (nothing animates on load) and carried across a full reload.
  const seen = new Map(); let primed = false;
  // esc and md (text to HTML), cut and plural are the server's own code, src/lib/prose-kit.ts, put in at build.
  /*PROSE_KIT*/
  /*ACK_KIT*/
  const { escapeHtml: esc, cut, plural } = proseKit;
  const md = (text, keepBreaks) => proseKit.withBase(BASE, () => proseKit.prose(text, keepBreaks));
  const { acked, agentReplied, later, unreadReply, onWholeDoc } = ackKit;
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => Array.from(el.querySelectorAll(s));
  const right = $('#right');
  const left = $('#left');
  /** How a scroll the page makes moves: at once for a reader who asked for less motion. */
  const glide = () => (matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth');
  /** The key goes into a field. A radio or a checkbox takes no letters, so the page's single keys work on it. */
  function isTyping(e) { return e.target.matches('textarea, select, input:not([type=radio], [type=checkbox])'); }
  // A page opened from a file, or rendered static, has no server; load() settles it for any other.
  document.body.classList.toggle('static', location.protocol === 'file:' || !!DATA.static);

`

/** The first load and render. */
export const BOOT_JS = `\
  load().then(() => {
    // After a full reload, messages the page had already shown stay put and new ones fade in.
    let carried = null; try { carried = (JSON.parse(sessionStorage.getItem('parley:scroll:' + DATA.doc) || 'null') || {}).seen; } catch {}
    if (Array.isArray(carried)) { carried.forEach((k) => seen.set(k, 0)); primed = true; }
    recallSeen(); hydrateChoices(); renderComments(); checkChips(); keepToggles(); primed = true;
    showIntro(); probe();
    const first = location.hash.slice(1);
    const restored = restoreScroll();
    // A reload keeps the address of the last selection: it comes back into view, as j and k bring an item, with no flash.
    const reloaded = (performance.getEntriesByType('navigation')[0] || {}).type === 'reload';
    if (first) select(first, restored ? { from: 'none' } : reloaded ? { from: 'key' } : LINKED);
  });
`

/** The parts in the order they run. */
const PARTS = [
  STATE_JS,
  AGENT_LINE_JS,
  DOCKS_JS,
  SHEET_JS,
  MARKS_JS,
  CANVAS_JS,
  CHROME_JS,
  SYNC_JS,
  DETAIL_JS,
  CALLOUT_JS,
  SELECTION_JS,
  COMMENTS_JS,
  ANNOTATIONS_JS,
  COMMENT_FORMS_JS,
  THREAD_VIEW_JS,
  CHOICES_JS,
  SEND_JS,
  CHECKS_JS,
  KEEP_JS,
  QUESTIONS_JS,
  DOCS_MENU_JS,
  FINISH_JS,
  NOTICE_JS,
  PREFERENCES_JS,
  ORIENTATION_JS,
  PALETTE_JS,
  VIEWER_JS,
  RECT_JS,
  EXPORT_JS,
  SHARE_JS,
  NAME_JS,
  THREADS_JS,
  UNREAD_JS,
  QUOTED_WORDS_JS,
  SEEN_JS,
  STORYBOOK_JS,
  LIGHTBOX_JS,
  STEPS_JS,
  FINDINGS_JS,
  LINE_LINKS_JS,
  SWAP_JS,
  BOOT_JS,
]

/** The built bundle bakes in the minified script; source runs minify it here. */
declare const __PARLEY_CLIENT__: string | undefined

export const CLIENT: string =
  typeof __PARLEY_CLIENT__ === 'string'
    ? __PARLEY_CLIENT__
    : minifyJs(`
(() => {
${PARTS.join('')
  .replace('/*PROSE_KIT*/', proseKitJs)
  .replace('/*ACK_KIT*/', ackKitJs)
  .replace('/*MATCH_KIT*/', matchKitJs)
  .replace('/*KEYS*/', () => JSON.stringify(KEYS))}})();
`)
