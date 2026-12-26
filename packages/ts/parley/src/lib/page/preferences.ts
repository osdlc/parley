/**
 * Per-browser preferences: style, buttons, appearance, text size, density, and the editor and checkout
 * folder that source links open in. Settings shows them all; the corner island's fold-out shows the
 * first five again.
 */
import { escapeHtml } from '../doc.ts'
import { SOURCE_URLS_JS } from './source-urls.ts'

/**
 * The choices a reader makes with a row of buttons. `pref` is the key under `parley:` in the
 * browser's storage and the root's `data-<pref>`; the `fallback` choice sets nothing on the root.
 */
export const PREFS = [
  { pref: 'style', label: 'Style', fallback: 'islands', choices: ['islands', 'bars'] },
  { pref: 'buttons', label: 'Buttons', fallback: 'icons', choices: ['icons', 'labels', 'both'] },
  { pref: 'theme', label: 'Appearance', fallback: 'system', choices: ['system', 'light', 'dark'] },
  { pref: 'text', label: 'Text size', fallback: 'normal', choices: ['small', 'normal', 'large'] },
  { pref: 'density', label: 'Density', fallback: 'normal', choices: ['compact', 'normal', 'cozy'] },
] as const

/** A row of choices: one of `PREFS`, or the review page's Layout (`LAYOUT_PREF`), which a document keeps for itself. */
export interface Pref {
  readonly pref: string
  readonly label: string
  readonly fallback: string
  readonly choices: readonly string[]
}

/**
 * How this browser shows one document: the document's own `layout` until the reader picks, then
 * the reader's pick, kept under `parley:layout:<doc>` (`page/canvas.ts`).
 */
export const LAYOUT_PREF: Pref = {
  pref: 'layout',
  label: 'Layout',
  fallback: 'linear',
  choices: ['linear', 'canvas'],
}

const word = (s: string) => s[0]!.toUpperCase() + s.slice(1)

/**
 * One preference as a radio group. Every group of a preference on the page shows the same choice
 * (`PREFERENCES_JS`). `id` is for the one in Settings, whose buttons also name a palette command.
 */
export function prefGroup(p: Pref, id?: string): string {
  const cmd = (c: string) => (id ? ` data-cmd="${escapeHtml(`${p.label}: ${word(c)}`)}"` : '')
  return `<div class="segmented"${id ? ` id="${id}"` : ''} role="radiogroup" aria-label="${p.label}" data-pref="${p.pref}">${p.choices
    .map(
      (c) =>
        `<button type="button" role="radio" data-${p.pref}-choice="${c}"${cmd(c)} aria-checked="${c === p.fallback}"${c === p.fallback ? '' : ' tabindex="-1"'}>${word(c)}</button>`,
    )
    .join('')}</div>`
}

/** The choice this browser keeps for one of `PREFS`, or its fallback. The index also runs it before its first paint. */
export const KEPT_JS = `\
  function keptChoice(p) {
    let kept = null;
    try { kept = localStorage.getItem('parley:' + p.pref); } catch {}
    return p.choices.includes(kept) ? kept : p.fallback;
  }
`

/** The choices as the scripts read them. */
export const PREFS_JSON = /* @__PURE__ */ JSON.stringify(
  PREFS.map(({ pref, fallback, choices }) => ({ pref, fallback, choices })),
)

/** The rows of buttons, on a review page and on the index. It uses `root`, `$`, `$$`, `placePanes` and `keptChoice`. */
export const PREFS_JS = /* @__PURE__ */ (() => `\
  // ---- style, appearance, text size and density: each a radio group stored per browser, shown in
  // Settings and again in the corner island. System follows the OS; Light and Dark pin the page.
  // The fallback choice sets nothing on the root. The checked button takes Tab, the arrow keys
  // move the choice. prefs[name](choice) picks one from anywhere else on the page.
  const prefs = {};
  /** Check choice's button in every group of pref on the page. */
  function prefShow(pref, choice) {
    for (const ctl of $$('[data-pref="' + pref + '"]')) $$('button', ctl).forEach((b) => { const on = b.dataset[pref + 'Choice'] === choice; b.setAttribute('aria-checked', String(on)); b.tabIndex = on ? 0 : -1; });
  }
  /** A press or an arrow key in a group of pref picks its choice. */
  function prefKeys(pref, pick) {
    for (const ctl of $$('[data-pref="' + pref + '"]')) {
      const bs = $$('button', ctl), key = pref + 'Choice';
      ctl.addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) pick(b.dataset[key]); });
      ctl.addEventListener('keydown', (e) => {
        const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1, Home: 'first', End: 'last' }[e.key]; if (!step) return;
        e.preventDefault(); const b = step === 'first' ? bs[0] : step === 'last' ? bs[bs.length - 1] : bs[(bs.indexOf(e.target) + step + bs.length) % bs.length];
        pick(b.dataset[key]); b.focus();
      });
    }
  }
  for (const p of ${PREFS_JSON}) {
    const { pref, fallback } = p;
    const show = (choice) => {
      if (choice === fallback) delete root.dataset[pref]; else root.dataset[pref] = choice;
      prefShow(pref, choice);
      if (pref === 'style') placePanes();
    };
    const pick = prefs[pref] = (choice) => { show(choice); try { localStorage.setItem('parley:' + pref, choice); } catch {} };
    const read = () => show(keptChoice(p));
    read();
    // A change on another open page, or before this one came back from the browser's history.
    addEventListener('storage', (e) => { if (e.key === 'parley:' + pref) read(); });
    addEventListener('pageshow', (e) => { if (e.persisted) read(); });
    prefKeys(pref, pick);
  }

`)()

/** The settings above, the editor scheme and the checkout folder. */
export const PREFERENCES_JS = /* @__PURE__ */ (() => `\
${KEPT_JS}${PREFS_JS}  // ---- source links: the page holds repo paths, and absolute paths only in data-path. Each
  // browser keeps its own checkout folder per repository and its editor choice. A page opened as a
  // file links an absolute path as file:// unless the reader chose an editor, which then wins; a
  // served page cannot open file:// (browsers block it from http), so there it opens in the
  // editor. With no folder set a repo source shows its path and GitHub link.
${SOURCE_URLS_JS}
  const LOCAL = location.protocol === 'file:';
  const editorSel = $('#editor');
  const setRoot = $('#set-root'), rootForm = $('#root-form'), rootInput = $('#root-input');
  const rootKey = editorSel && editorSel.dataset.repoKey ? 'parley:root:' + editorSel.dataset.repoKey : '';
  // A checkout folder is an absolute path: /… or a Windows drive. Anything else keeps the field
  // open with a message, since it would make a wrong link (or one to a network host).
  const absRoot = (v) => /^(\\/(?![\\\\/])|[A-Za-z]:[\\\\/])/.test(v);
  let checkout = '';
  try { checkout = (rootKey && localStorage.getItem(rootKey)) || ''; } catch {}
  // A stored folder gets the same check as a typed one; an invalid one is dropped.
  if (checkout && !absRoot(checkout)) checkout = '';
  let scheme = 'vscode';
  // The absolute path a link opens, or '' for a repo path with no folder set.
  const fullPath = (a) => a.dataset.path || (checkout ? joinPath(checkout, a.dataset.rel) : '');
  const EDITOR_NAMES = { vscode: 'VS Code', cursor: 'Cursor', zed: 'Zed', idea: 'IntelliJ IDEA', webstorm: 'WebStorm', pycharm: 'PyCharm', rustrover: 'RustRover' };
  // Whether the reader picked an editor (stored, or chosen in the menu), not the VS Code default.
  let chosen = false;
  // Whether a link opens as file:// rather than in the editor: always for File link, and for an
  // absolute path on a page opened as a file unless the reader chose an editor.
  const asFile = (a) => scheme === 'file' || (LOCAL && !!a.dataset.path && !chosen);
  function applyEditor() {
    const copy = scheme === 'copy';
    $$('.src-local, .src-abs').forEach((a) => {
      const p = fullPath(a);
      if (p && !copy) a.href = asFile(a) ? fileUrl(p) : editorUrl(scheme, p, a.dataset.line); else a.removeAttribute('href');
      a.classList.toggle('src-on', !!p || copy);
      // Copy path has no href, so the link takes focus as a button instead.
      if (copy) { a.tabIndex = 0; a.setAttribute('role', 'button'); } else { a.removeAttribute('tabindex'); a.removeAttribute('role'); }
      const title = copy ? (p ? 'copy the full path' : 'copy the repo path')
        : p ? (asFile(a) ? 'open the local file' : 'open in ' + EDITOR_NAMES[scheme])
        // With no document repo there is no folder to set, so no hint.
        : rootKey ? 'set your checkout folder to open this in an editor' : '';
      if (title) a.title = title; else a.removeAttribute('title');
    });
    const links = !!$('.src-local, .src-abs');
    if (editorSel) editorSel.hidden = editorSel.closest('.menu-row').hidden = !links;
    // The checkout folder serves the source links, so its row hides with theirs.
    if ($('#root-row')) $('#root-row').hidden = !links;
    if (setRoot) { $('#root-now').textContent = checkout || 'Not set'; setCtl(setRoot, checkout ? 'Change' : 'Set'); }
  }
  function saveRoot(v) {
    v = v.trim();
    if (v && !absRoot(v)) {
      if (rootForm) { rootForm.hidden = false; rootInput.value = v; $('#root-msg').textContent = 'Give the full path, starting with / or a drive like C:\\\\'; rootInput.focus(); }
      return;
    }
    checkout = v;
    if (rootForm) $('#root-msg').textContent = '';
    try { if (checkout) localStorage.setItem(rootKey, checkout); else localStorage.removeItem(rootKey); } catch {}
    if (rootForm) rootForm.hidden = true;
    applyEditor();
  }
  function askRoot() {
    const v = prompt('The folder of your checkout of ' + editorSel.dataset.remote, checkout);
    if (v !== null) return saveRoot(v);
    // Cancelled, or a browser that shows no dialogs: offer the field on the page instead.
    if (rootForm) { rootForm.hidden = false; rootInput.value = checkout; rootInput.focus(); }
  }
  if (editorSel) {
    try { const s = localStorage.getItem('parley:editor'); if (s) { scheme = s; chosen = true; } } catch {}
    // A stored choice this page does not offer (or no longer offers) falls back to VS Code.
    if (scheme === 'root' || !$('option[value="' + CSS.escape(scheme) + '"]', editorSel)) { scheme = 'vscode'; chosen = false; }
    editorSel.value = scheme;
    editorSel.addEventListener('change', () => {
      if (editorSel.value === 'root') {
        editorSel.value = scheme;
        askRoot();
        return;
      }
      scheme = editorSel.value; chosen = true;
      try { localStorage.setItem('parley:editor', scheme); } catch {}
      applyEditor();
    });
    if (setRoot) setRoot.addEventListener('click', askRoot);
    if (rootForm) {
      $('#root-save').addEventListener('click', () => saveRoot(rootInput.value));
      rootInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') saveRoot(rootInput.value); else if (e.key === 'Escape') rootForm.hidden = true; });
    }
    applyEditor();
  }
  document.addEventListener('click', async (e) => {
    const a = e.target.closest('.src-local, .src-abs'); if (!a) return;
    e.stopPropagation();
    if (scheme === 'copy') {
      e.preventDefault();
      const p = fullPath(a);
      try { await navigator.clipboard.writeText((p ? nativePath(p) : a.dataset.rel) + ':' + a.dataset.line); a.classList.add('copied'); setTimeout(() => a.classList.remove('copied'), 800); } catch {}
      return;
    }
    if (!a.hasAttribute('href')) e.preventDefault();
  }, true);
  document.addEventListener('keydown', (e) => {
    const a = e.target.closest && e.target.closest('.src-local[role="button"], .src-abs[role="button"]');
    if (a && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); a.click(); }
  });

`)()
