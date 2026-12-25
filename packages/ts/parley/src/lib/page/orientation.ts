/**
 * Orientation: the card a first visit shows at the head of the Threads tab, and Settings, which
 * holds what a reviewer sets once (appearance, text size, density, source links, panes, the card,
 * export), the keys and About.
 */
import { BUILD_ID, BUILT, version } from '../build-info.ts'
import type { DocMeta } from '../doc.ts'
import { escapeHtml, repoKey } from '../doc.ts'
import { KEYS_HTML } from './palette.ts'

/** The first-visit card. Its words depend on the question count, so the script fills them. */
export const INTRO_HTML = `<section id="intro" class="intro" aria-label="How to review" hidden><span id="intro-text"></span><button type="button" id="intro-close" class="quiet">Got it</button></section>`

/** What About shows of the server: its program file, and whether a newer build is on disk. */
export interface ServerInfo {
  file: string
  stale: boolean
}

/** The line a stale server shows under the top bar and in About. */
export const STALE_SERVER =
  'A newer parley is on disk than this server runs. Restart it to use the new one: parley stop, then parley serve.'

/** About: the version, build id and date baked in at build, and the server's program file. */
function aboutHtml(server: ServerInfo | undefined): string {
  const row = (k: string, v: string) => `<dt>${k}</dt><dd>${v}</dd>`
  return `<section class="set-group" id="about" aria-labelledby="about-title"><h4 id="about-title">About parley</h4><dl class="about">${row('Version', escapeHtml(version()))}${row('Build', `<code>${escapeHtml(BUILD_ID)}</code>`)}${BUILT ? row('Built', escapeHtml(BUILT)) : ''}${row('Served by', server ? `<code>${escapeHtml(server.file)}</code>` : 'No server: a static page')}</dl>${server?.stale ? `<p class="about-stale">${STALE_SERVER}</p>` : ''}</section>`
}

/**
 * Settings: a dialog opened from the status bar. Each group says where its settings are kept:
 * this browser (appearance, text size, density, source links, checkout folder, panes and rails)
 * or the document's answers file (the first-visit card). Then the keys and About.
 */
export function SETTINGS_HTML(meta: DocMeta, server?: ServerInfo): string {
  const repo = meta.repo
  return `<div id="settings" class="sheet" hidden><div class="sheet-body settings-body" role="dialog" aria-modal="true" aria-labelledby="settings-title">
  <h3 id="settings-title">Settings</h3>
  <section class="set-group" aria-labelledby="set-browser"><h4 id="set-browser">This browser</h4><p class="set-where">Kept in this browser, for every document.</p>
  <div class="menu-row"><span class="menu-label">Appearance</span><div class="segmented" id="theme" role="radiogroup" aria-label="Appearance">
    <button type="button" role="radio" data-theme-choice="system" data-cmd="Appearance: System" aria-checked="true">System</button><button type="button" role="radio" data-theme-choice="light" data-cmd="Appearance: Light" aria-checked="false" tabindex="-1">Light</button><button type="button" role="radio" data-theme-choice="dark" data-cmd="Appearance: Dark" aria-checked="false" tabindex="-1">Dark</button>
  </div></div>
  <div class="menu-row"><span class="menu-label" id="text-label">Text size</span><div class="segmented" id="text-size" role="radiogroup" aria-labelledby="text-label">
    <button type="button" role="radio" data-text-choice="small" data-cmd="Text size: Small" aria-checked="false" tabindex="-1">Small</button><button type="button" role="radio" data-text-choice="normal" data-cmd="Text size: Normal" aria-checked="true">Normal</button><button type="button" role="radio" data-text-choice="large" data-cmd="Text size: Large" aria-checked="false" tabindex="-1">Large</button>
  </div></div>
  <div class="menu-row"><span class="menu-label" id="density-label">Density</span><div class="segmented" id="density" role="radiogroup" aria-labelledby="density-label">
    <button type="button" role="radio" data-density-choice="compact" data-cmd="Density: Compact" aria-checked="false" tabindex="-1">Compact</button><button type="button" role="radio" data-density-choice="normal" data-cmd="Density: Normal" aria-checked="true">Normal</button><button type="button" role="radio" data-density-choice="cozy" data-cmd="Density: Cozy" aria-checked="false" tabindex="-1">Cozy</button>
  </div></div>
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
      ? `<div class="menu-row" id="root-row"><span class="menu-label">Checkout folder of ${escapeHtml(repo.remote)}</span><span class="root-now"><code id="root-now">Not set</code><button id="set-root" type="button" class="quiet" data-cmd="Set the checkout folder" title="Source links open in your editor once this browser knows where the repository is checked out">Change</button></span><span id="root-form" class="root-form" hidden><input id="root-input" type="text" aria-label="Checkout folder" placeholder="Checkout folder"><button id="root-save" type="button" class="quiet">Save</button><span id="root-msg" class="root-msg" role="alert"></span></span></div>`
      : ''
  }
  <div class="menu-row"><span class="menu-label">Panes on a wide screen</span><label class="check"><input type="checkbox" data-pane="nav" data-cmd="Contents pane open">Contents open</label><label class="check"><input type="checkbox" data-pane="right" data-cmd="Conversation pane open">Conversation open</label></div>
  <div class="menu-row"><span class="menu-label">Contents pane</span><div class="segmented" id="nav-mode" role="radiogroup" aria-label="Contents pane">
    <button type="button" role="radio" data-mode="pin" data-cmd="Contents: pin" aria-checked="true">Pinned</button><button type="button" role="radio" data-mode="rail" data-cmd="Contents: rail" aria-checked="false" tabindex="-1">Rail</button>
  </div></div>
  <div class="menu-row"><span class="menu-label">Conversation pane</span><div class="segmented" id="right-mode" role="radiogroup" aria-label="Conversation pane">
    <button type="button" role="radio" data-mode="pin" data-cmd="Conversation: pin" aria-checked="true">Pinned</button><button type="button" role="radio" data-mode="rail" data-cmd="Conversation: rail" aria-checked="false" tabindex="-1">Rail</button>
  </div></div>
  </section>
  <section class="set-group" aria-labelledby="set-doc"><h4 id="set-doc">This document</h4><p class="set-where" id="set-doc-where">Kept in its answers file, so it follows you to any browser.</p>
  <label class="check"><input type="checkbox" id="intro-on" data-cmd="Show the how-to card">Show the how-to card</label>
  <div class="menu-row" id="export-row"><span class="menu-label">Your answers</span></div>
  <div class="menu-row if-served" id="copy-row"><span class="menu-label">A copy of this page</span><span class="copy-links"><a id="dl-html" download>Download page (.html)</a> <a id="dl-md" download>Download markdown (.md)</a></span></div>
  </section>
  <section class="set-group" aria-labelledby="set-keys"><h4 id="set-keys">Keys</h4>${KEYS_HTML}</section>
  ${aboutHtml(server)}
  <div class="form-row"><button type="button" id="settings-close" class="quiet">Close</button></div>
</div></div>`
}

/** The first-visit card and Settings. */
export const ORIENTATION_CSS = `\
.intro { display: grid; gap: 8px; justify-items: start; padding: 12px 14px; margin-bottom: 12px; font-size: 13px; background: var(--accent-soft); border-radius: var(--radius); }
.intro button { font-size: 12.5px; padding: 3px 10px; justify-self: end; }
.settings-body { gap: 14px; max-height: calc(100vh - 48px); overflow-y: auto; }
.set-group { display: grid; gap: 10px; justify-items: start; padding-top: 12px; border-top: 1px solid var(--line); }
.set-group h4 { margin: 0; font-size: 13px; }
.set-where { margin: -8px 0 0; font-size: 12px; color: var(--muted); }
.menu-row { display: grid; gap: 4px; justify-items: start; }
.copy-links { display: flex; flex-wrap: wrap; gap: 4px 14px; }
.check { display: flex; gap: 6px; align-items: center; font-size: 13px; }
.root-now { display: flex; gap: 8px; align-items: center; font-size: 12.5px; }
.keylist, .about { display: grid; grid-template-columns: auto 1fr; gap: 4px 12px; margin: 0; font-size: 12.5px; }
.keylist dd, .about dd { margin: 0; color: var(--muted); overflow-wrap: anywhere; }
.keylist kbd { font: 11px var(--mono); padding: 0 4px; border: 1px solid var(--line-strong); border-radius: 4px; }
.about dt { color: var(--muted); }
.about-stale { margin: 0; font-size: 12.5px; padding: 6px 10px; border-radius: var(--radius-sm); background: var(--warn-soft); color: var(--warn-text); }
.menu-label { font-size: 11px; font-weight: 600; color: var(--muted); text-transform: uppercase; letter-spacing: .06em; }
#settings #editor, #nav-pane #docs { width: 100%; }

`

/**
 * Settings opens and closes; placeExport(): Export sits in the top bar on a static page, where it
 * is how answers reach the agent, and in Settings otherwise. renderIntro(): show the first-visit
 * card until closed; setIntro(on) keeps the choice in the answers file.
 */
export const ORIENTATION_JS = `\
  // ---- Settings: a dialog; Close, Esc or a click outside closes it and gives the focus back
  const settings = $('#settings'); const settingsBtn = $('#settings-btn');
  function setSettings(on) { settings.hidden = !on; if (on) $('[data-theme-choice][tabindex="0"]', settings).focus(); else settingsBtn.focus(); }
  settingsBtn.addEventListener('click', () => setSettings(true));
  $('#settings-close').addEventListener('click', () => setSettings(false));
  settings.addEventListener('click', (e) => { if (e.target === settings || e.target.closest('#export, #export-download')) setSettings(false); });
  // Tab stays inside the dialog: past the last control it wraps to the first, and back.
  settings.addEventListener('keydown', (e) => {
    if (e.key !== 'Tab') return;
    const f = $$('button, select, input', settings).filter((x) => x.tabIndex >= 0 && x.getClientRects().length);
    const end = e.shiftKey ? f[0] : f[f.length - 1];
    if (e.target === end) { e.preventDefault(); (e.shiftKey ? f[f.length - 1] : f[0]).focus(); }
  });
  // A control in the top bar that is partly out of view when the bar scrolls (a narrow screen, large text).
  $('.top').addEventListener('focusin', (e) => e.target.scrollIntoView({ block: 'nearest', inline: 'nearest' }));
  // In the checkout-folder field Esc closes that form alone, which its own handler does.
  window.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !settings.hidden && !e.target.closest('.root-form')) { e.stopPropagation(); setSettings(false); } }, true);
  // The update time arrives as an ISO stamp; show it in the reader's time zone.
  function localTimes() {
    $$('time[data-local-time]').forEach((t) => {
      const d = new Date(t.dateTime); if (isNaN(d)) return;
      t.textContent = d.toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZoneName: 'short' });
    });
  }
  localTimes();
  const exportBtns = $('#export-btns'); const exportRow = $('#export-row');
  function placeExport() {
    const inBar = body.classList.contains('static');
    if (inBar) $('.top-tools').insertBefore(exportBtns, $('.review-state')); else exportRow.appendChild(exportBtns);
    exportRow.hidden = inBar;
  }
  placeExport();

  // ---- the first-visit card: shown until closed, which the answers file keeps (settings.intro).
  // renderComments draws it once the answers are in.
  const intro = $('#intro'), introCtl = $('#intro-on');
  if (body.classList.contains('static')) $('#set-doc-where').textContent = 'Kept with your answers: in this browser, and in the file you export.';
  function renderIntro() {
    const on = !(answers.settings && answers.settings.intro);
    intro.hidden = !on; introCtl.checked = on; if (!on) return;
    const n = DATA.questions.length; const done = body.classList.contains('static') ? 'Finish review, then Export your answers' : 'Finish review';
    // A page with no numbered items (a markdown file in document mode) is commented by words or section.
    const how = DATA.nav.some((e) => e.n != null) ? 'Click a numbered item for details and to comment. ' : 'Select words or click a section to comment on it. ';
    $('#intro-text').textContent = 'Read down the page. ' + how + (n ? 'Answer the ' + (n === 1 ? 'question' : n + ' questions') + ', then press ' + done + '.' : 'Then press ' + done + '.');
  }
  function setIntro(on) {
    const s = { ...answers.settings };
    if (on) delete s.intro; else s.intro = new Date().toISOString();
    if (Object.keys(s).length) answers.settings = s; else delete answers.settings;
    renderIntro(); save();
  }
  $('#intro-close').addEventListener('click', () => setIntro(false));
  introCtl.addEventListener('change', () => setIntro(introCtl.checked));
  // ---- panes: Settings shows whether each is open; a change there is the same as its toggle
  $$('[data-pane]').forEach((x) => x.addEventListener('change', () => openPane(x.dataset.pane, x.checked, true)));

`
