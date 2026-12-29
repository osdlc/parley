/**
 * Orientation: the card a first visit shows, and Settings, which
 * holds what a reviewer sets once (style, appearance, text size, density, source links, the card,
 * export), the keys and About.
 */
import { ctl } from './icons.ts'
import { sheetHtml } from './sheet.ts'
import { BUILD_ID, BUILT, version, versionLine } from '../build-info.ts'
import type { DocMeta } from '../doc.ts'
import { escapeHtml, repoKey } from '../doc.ts'
import { KEYS_HTML } from './palette.ts'
import { LAYOUT_PREF, PREFS, prefGroup } from './preferences.ts'
import { route } from '../prose-kit.ts'

/** The id of each preference's group in Settings. */
const SETTING_IDS = {
  style: 'style',
  buttons: 'buttons',
  theme: 'theme',
  text: 'text-size',
  density: 'density',
} as const

/** The first-visit card: over the conversation's tabs' content, or a strip over the reading where the conversation starts closed. Its words depend on the question count, so the script fills them. */
export const INTRO_HTML = `<section id="intro" class="intro" aria-label="How to review" hidden><span id="intro-text"></span><button type="button" id="intro-close" class="quiet" title="Got it">${ctl('check', 'Got it')}</button></section>`

/** What About shows of the server: its program file, and whether a newer build is on disk. */
export interface ServerInfo {
  file: string
  stale: boolean
}

/** The line a stale server shows over the reading and in About. */
export const STALE_SERVER =
  'A newer parley is on disk than this server runs. Restart it to use the new one: parley stop, then parley serve.'

/** The version at the foot of the corner's fold-out, which opens About. */
export const ABOUT_LINK_HTML = /* @__PURE__ */ (() =>
  `<a href="#about" id="about-link" title="About parley">parley ${escapeHtml(versionLine())}</a>`)()

/**
 * About: the version, build id and date baked in at build, and the server's program file. Copy takes
 * it as text, for a bug report. A page from a server links to the server's load (`/server`).
 */
function aboutHtml(server: ServerInfo | undefined): string {
  const row = (k: string, v: string) => `<dt>${k}</dt><dd>${v}</dd>`
  return `<section class="set-group" id="about" aria-labelledby="about-title"><h4 id="about-title">About parley</h4><dl class="about">${row('Written by', '<span id="about-written"></span>')}${row('Version', escapeHtml(version()))}${row('Build', `<code>${escapeHtml(BUILD_ID)}</code>`)}${BUILT ? row('Built', escapeHtml(BUILT)) : ''}${row('Served by', server ? `<code>${escapeHtml(server.file)}</code>` : 'No server')}${row('Status', '<span id="about-status"></span>')}</dl><span class="say"><button type="button" id="about-copy" class="quiet" title="Copy the version, build, server file and browser, for a bug report">${ctl('copy', 'Copy')}</button></span>${server ? `<a id="about-server" class="if-served" href="${route('/server')}" target="_blank" rel="noopener">Server load</a>` : ''}</section>`
}

/**
 * Settings: a dialog opened from the corner island's fold-out. Each group says where its settings
 * are kept: this browser (style, appearance, text size, density, source links, checkout folder) or
 * the document's answers file (the first-visit card, whose close this browser also keeps for new
 * documents). Then the keys and About.
 */
export function SETTINGS_HTML(meta: DocMeta, server?: ServerInfo): string {
  const repo = meta.repo
  return sheetHtml({
    id: 'settings',
    name: 'settings',
    title: 'Settings',
    cls: 'settings-body',
    body: `<section class="set-group" aria-labelledby="set-browser"><h4 id="set-browser">This browser</h4><p class="set-where">Kept in this browser: Layout for this document, the rest for every document.</p>
  ${PREFS.map((p) => `<div class="menu-row"><span class="menu-label">${p.label}</span>${prefGroup(p, SETTING_IDS[p.pref])}</div>`).join('\n  ')}
  <div class="menu-row"><span class="menu-label">Layout of this document</span>${prefGroup(LAYOUT_PREF, 'layout')}</div>
  <label class="menu-row" id="editor-row" hidden><span class="menu-label">Source links open in</span><select id="editor" class="quiet"${repo ? ` data-remote="${escapeHtml(repo.remote)}" data-repo-key="${escapeHtml(repoKey(repo.remote))}"` : ''}>
    <optgroup label="Open in">
      <option value="vscode">VS Code</option>
      <option value="cursor">Cursor</option>
      <option value="zed">Zed</option>
      <option value="idea">IntelliJ IDEA</option>
      <option value="webstorm">WebStorm</option>
      <option value="pycharm">PyCharm</option>
      <option value="rustrover">RustRover</option>
      <option value="file">File link</option>
    </optgroup>
    <option value="copy">Copy path</option>${repo ? '\n    <option value="root">Set checkout folder…</option>' : ''}
  </select></label>${
    repo
      ? `<div class="menu-row" id="root-row"><span class="menu-label">Checkout folder of ${escapeHtml(repo.remote)}</span><span class="root-now"><code id="root-now">Not set</code><button id="set-root" type="button" class="quiet" data-cmd="Set the checkout folder" title="Source links open in your editor once this browser knows where the repository is checked out">${ctl('pencil', 'Change')}</button></span><span id="root-form" class="root-form" hidden><input id="root-input" type="text" aria-label="Checkout folder" placeholder="Checkout folder"><button id="root-save" type="button" class="quiet" title="Save">${ctl('check', 'Save')}</button><span id="root-msg" class="root-msg" role="alert"></span></span></div>`
      : ''
  }
  </section>
  <section class="set-group" aria-labelledby="set-doc"><h4 id="set-doc">This document</h4><p class="set-where" id="set-doc-where">Kept in its answers file, so it follows you to any browser.</p>
  <p class="set-where">Closing the how-to card also hides it for new documents in this browser.</p>
  <label class="check"><input type="checkbox" id="intro-on" data-cmd="Show the how-to card">Show the how-to card</label>
  <div class="menu-row" id="export-row"><span class="menu-label">Your answers</span></div>
  <div class="menu-row if-served" id="copy-row"><span class="menu-label">A copy of this page</span><span class="copy-links"><a id="dl-html" download>Download page (.html)</a> <a id="dl-md" download>Download markdown (.md)</a></span></div>
  </section>
  <section class="set-group" aria-labelledby="set-keys"><h4 id="set-keys">Keys</h4>${KEYS_HTML}</section>
  ${aboutHtml(server)}`,
  })
}

/** The first-visit card and Settings. */
export const ORIENTATION_CSS = `\
.intro { display: grid; gap: 8px; justify-items: start; padding: 12px 14px; margin: 12px 14px 0; font-size: 13px; background: var(--accent-soft); border-radius: var(--radius); }
/* The strip leaves its left end to the words. */
.banners > .intro, .left > .intro { grid-template-columns: 1fr auto; align-items: center; margin: 0; padding: 8px 12px; }
/* At the head of a tab's list, or of the reading on a phone, it scrolls away with them. */
.left > .intro { margin-bottom: 16px; }
.conv .pane > .intro { order: -2; flex: none; margin: 0 0 12px; }
#right > .intro { margin-bottom: 0; }
.intro[hidden] { display: none; }
.intro button { justify-self: end; }
.settings-body { gap: 14px; }
.set-group { display: grid; gap: 10px; justify-items: start; padding-top: 12px; border-top: 1px solid var(--line); }
.set-group h4 { margin: 0; font-size: 13px; }
.set-where { margin: -8px 0 0; font-size: 12px; color: var(--muted); }
.menu-row { display: grid; gap: 4px; justify-items: start; }
.copy-links { display: flex; flex-wrap: wrap; gap: 4px 14px; }
.check { display: flex; gap: 6px; align-items: center; font-size: 13px; }
.root-now { display: flex; gap: 8px; align-items: center; font-size: 13px; }
.keylist, .about { display: grid; grid-template-columns: auto 1fr; gap: 4px 12px; margin: 0; font-size: 13px; }
.keylist dd, .about dd { margin: 0; color: var(--muted); overflow-wrap: anywhere; }
.keylist kbd { font: 11px var(--mono); padding: 0 4px; border: 1px solid var(--line-strong); border-radius: 4px; }
.about dt { color: var(--muted); white-space: nowrap; }
.about dd code { overflow-wrap: anywhere; }
#about { scroll-margin-top: 56px; }
#about-link { display: block; padding: 6px 16px 10px; color: var(--muted); font-size: 12px; overflow-wrap: anywhere; }
#about-link:hover { color: var(--fg); }
.menu-label { font-size: 11px; font-weight: 600; color: var(--muted); text-transform: uppercase; letter-spacing: .06em; }
#settings #editor, #nav-pane #docs { width: 100%; }

`

/**
 * Settings opens and closes; placeExport(): Export sits in the status island on a static page,
 * where it is how answers reach the agent, and in Settings otherwise. renderIntro(): show the first-visit
 * card until closed; setIntro(on) keeps the choice in the answers file; showIntro() picks the first tab
 * and opens the conversation for the card on the first load.
 */
export const ORIENTATION_JS = /* @__PURE__ */ (() => `\
  // ---- Settings: a sheet. What it opens closes it.
  const settings = $('#settings'); const settingsBtn = $('#settings-btn');
  const openSettings = () => showSheet(settings, $('[role="radio"][tabindex="0"]', settings));
  settingsBtn.addEventListener('click', openSettings);
  const aboutCopy = $('#about-copy');
  const openAbout = () => { showSheet(settings, aboutCopy); $('#about').scrollIntoView(); };
  $('#about-link').addEventListener('click', (e) => { e.preventDefault(); openAbout(); cornerFold.close(); });
  aboutCopy.addEventListener('click', async () => {
    const rows = $$('.about dt').slice(1).map((dt) => dt.textContent + ': ' + dt.nextElementSibling.textContent);
    const lines = ['parley', ...rows, 'Browser: ' + navigator.userAgent].join('\\n');
    try { await navigator.clipboard.writeText(lines); } catch {
      // Over plain http on the local network a browser has no clipboard API: copy from a field.
      const old = $('#about textarea'); if (old) old.remove();
      const t = document.createElement('textarea'); t.value = lines; t.readOnly = true; aboutCopy.after(t); t.select();
      // iOS Safari leaves a read-only field unselected after select().
      t.setSelectionRange(0, lines.length);
      if (!document.execCommand('copy')) return; t.remove(); aboutCopy.focus();
    }
    copied(aboutCopy);
  });
  settings.addEventListener('click', (e) => { if (e.target.closest('#export, #export-download')) hideSheet(settings); });
  // The update time arrives as an ISO stamp; show it in the reader's time zone.
  function localTimes() {
    $$('time[data-local-time]').forEach((t) => {
      const d = new Date(t.dateTime); if (isNaN(d)) return;
      t.textContent = d.toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZoneName: 'short' });
    });
  }
  localTimes();
  // ---- the state of the page, on the status island and in About. A live page shows no mark.
  const HEALTH = {
    live: ['Live', 'connected to the server'],
    offline: ['Offline', "can't reach the server. Your answers wait in this browser", 'offline'],
    static: ['Static', 'a page with no server. Your answers stay in this browser until you export them', 'file'],
    old: ['Out of date', ${JSON.stringify(STALE_SERVER)}, 'clock'],
  };
  const health = $('#health');
  let outdated = false;
  const setOutdated = (on) => { outdated = on; drawHealth(); };
  health.addEventListener('click', () => { openAbout(); islandFold.close(); });
  /** After the connection, whether there is a server, or whether that server is outdated changed. */
  function drawHealth() {
    const at = body.classList.contains('static') ? 'static' : !$('#away').hidden ? 'offline' : outdated ? 'old' : 'live';
    const [word, why, glyph] = HEALTH[at];
    $('#about-status').textContent = word + ': ' + why;
    if (health.dataset.state === at) return;
    const had = document.activeElement === health;
    health.dataset.state = at; health.hidden = at === 'live';
    if (had && health.hidden) islandBtn.focus({ preventScroll: true });
    if (glyph) { setCtl(health, word, glyph); health.title = word + ': ' + why; }
  }
  const exportBtns = $('#export-btns'); const exportRow = $('#export-row');
  function placeExport() {
    const inBar = body.classList.contains('static');
    if (inBar) $('.island-acts').insertBefore(exportBtns, $('.review-state')); else exportRow.appendChild(exportBtns);
    exportRow.hidden = inBar;
    drawHealth();
  }
  placeExport();

  // ---- the first-visit card: shown until closed. The answers file keeps the close
  // (settings.intro), so another browser has it, and this browser keeps it too (INTRO_CLOSED), so a
  // new document from the same server does not show the card again. renderComments draws it once
  // the answers are in.
  const intro = $('#intro'), introCtl = $('#intro-on');
  const INTRO_CLOSED = 'parley:intro-closed';
  function introClosedHere() { try { return !!localStorage.getItem(INTRO_CLOSED); } catch { return false; } }
  if (body.classList.contains('static')) $('#set-doc-where').textContent = 'Kept with your answers: in this browser, and in the file you export.';
  // owed: what the top of the reading held back as the card left it (the reading was near its top), with the scroll it left.
  let placed = false, owed = 0, owedAt = -1;
  /** at: where the reading's top was before the change that moves the card, when the caller measured it first. */
  function renderIntro(at) {
    const on = !(answers.settings && answers.settings.intro) && !introClosedHere();
    intro.hidden = !on; introCtl.checked = on; if (!on) return;
    const n = qCounts().total, wide = isOpen('right'), then = body.classList.contains('static') ? ', and Export your answers.' : '.';
    // In an open conversation the card heads the tab's scrolling part, so it scrolls away and the
    // panel covers no strip. Else it is a strip over the reading, which on a phone scrolls with it.
    const strip = $('.banners'), to = wide ? $('#panel-' + tab + ' > .pane') : phoneMq.matches && !cvOn() ? left : strip;
    // The words under the reader's eye stay put as the card leaves the reading or comes back to it.
    const inner = $('.left-inner', left), moves = intro.parentElement !== to, y = typeof at === 'number' ? at : moves && inner.getBoundingClientRect().top;
    if (moves) to === strip ? to.append(intro) : to.prepend(intro);
    // A page with no numbered items (a markdown file in document mode) is commented by words or section.
    const how = DATA.nav.some((e) => e.n != null) ? 'Click a numbered item for details and to comment. ' : 'Select words or click a section to comment on it. ';
    $('#intro-text').textContent = 'Read down the page. ' + how + (n ? (wide ? 'Answer ' : 'Open the conversation, top right, and answer ') + 'the ' + (n === 1 ? 'question' : n + ' questions') + ' in ' + (wide ? 'the' : 'its') + ' Questions tab, then press Finish review at its foot' : 'Then press Finish review in the status at the top of the page') + then + ' The View button (the sliders, top right) can put words on the buttons.';
    // Not as the card first takes its place. Near the top the reading cannot scroll up as far as the
    // card was high; coming back, it scrolls down only as far as it went up, unless the reader has scrolled since.
    const by = moves && placed ? inner.getBoundingClientRect().top - y : 0; placed = true;
    if (by < 0) { const want = left.scrollTop + by; left.scrollTop = Math.max(0, want); owed = Math.max(0, -want); owedAt = left.scrollTop; }
    else if (by > 0) { left.scrollTop += Math.max(0, by - (left.scrollTop === owedAt ? owed : 0)); owed = 0; owedAt = -1; }
  }
  for (const q of [roomMq, phoneMq]) q.addEventListener('change', renderIntro);
  function setIntro(on) {
    const s = { ...answers.settings };
    if (on) delete s.intro; else s.intro = new Date().toISOString();
    try { if (on) localStorage.removeItem(INTRO_CLOSED); else localStorage.setItem(INTRO_CLOSED, s.intro); } catch {}
    if (Object.keys(s).length) answers.settings = s; else delete answers.settings;
    renderIntro(); save();
  }
  /**
   * The first load, with the answers in. With questions to answer and no thread yet the
   * conversation starts on the Questions tab, unless this browser keeps another. While the card is
   * due, a screen with room beside the reading opens the conversation for it. The reader asked for
   * neither, so the browser does not keep them.
   */
  function showIntro() {
    // A reader who picked a tab while the answers were loading stays on it.
    if (!tabPicked && !stored('tab') && qCounts().done < qCounts().total && !answers.comments.some((c) => DATA.sectionOf[c.node] && DATA.sectionOf[c.node] !== DATA.doc)) setTab('questions');
    if (tabPicked || intro.hidden || !beside('right')) return;
    // In place at once: the page is still arriving, and a slide would move the words being read.
    // The next change to a pane takes the class away.
    openRight(true); body.classList.add('still');
  }
  $('#intro-close').addEventListener('click', () => { setIntro(false); focusBack($('#tab-' + tab), $('#talk')); });
  introCtl.addEventListener('change', () => setIntro(introCtl.checked));

`)()
