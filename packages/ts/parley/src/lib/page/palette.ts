/**
 * The command palette: ⌘K or Ctrl+K, or the Search button in the corner island's fold-out. One list, filtered as
 * the reader types: commands (each single-key action, each Settings choice, the page's actions),
 * the items in the contents tree, the questions and the other documents. Arrow keys move, Enter
 * runs, Esc closes and gives the focus back.
 *
 * KEYS is the one list of single-key actions. Settings shows it, and the palette runs a key's
 * command by pressing that key on the page, so each key keeps one handler.
 */
import { escapeHtml } from '../doc.ts'

/** The single-key actions: the key, how it is shown, and what it does. */
export const KEYS: { key: string; show?: string; label: string }[] = [
  { key: 'j', label: 'Next item' },
  { key: 'k', label: 'Previous item' },
  { key: 'Enter', label: 'Open the focused item' },
  { key: 'n', label: 'Next question' },
  { key: 'p', label: 'Previous question' },
  { key: 'u', label: 'Next new reply' },
  { key: 'c', label: 'Comment on the selected words or item' },
  { key: 'm', label: 'Message the agent about the whole document' },
  { key: '[', label: 'Open or close the contents' },
  { key: ']', label: 'Open or close the conversation' },
  {
    key: 'Escape',
    show: 'Esc',
    label:
      'Close the form or the open thread, leave the question, then close the fold, clear the selection, close a floating conversation',
  },
  { key: '?', label: 'Show or hide the keyboard shortcuts' },
]

/** The keys as Settings lists them, the palette's own key first. */
export const KEYS_HTML = `<dl class="keylist"><dt><kbd class="mod-k">⌘K</kbd></dt><dd>Search commands, items and questions</dd>${KEYS.map((k) => `<dt><kbd>${escapeHtml(k.show ?? k.key)}</kbd></dt><dd>${escapeHtml(k.label)}</dd>`).join('')}</dl>`

export const PALETTE_BTN_HTML = (icon: string): string =>
  `<button type="button" id="palette-btn" class="bar-btn palette-btn" aria-haspopup="dialog" aria-keyshortcuts="Meta+K" title="Search commands, items and questions">${icon}<span class="palette-word">Search</span><kbd class="mod-k">⌘K</kbd></button>`

export const PALETTE_HTML = `<div id="palette" class="sheet palette" hidden><div class="sheet-body palette-body" role="dialog" aria-modal="true" aria-label="Command palette">
  <input id="palette-input" type="text" role="combobox" aria-expanded="true" aria-controls="palette-list" aria-autocomplete="list" aria-label="Search commands, items and questions" placeholder="Type a command, an item or a question" autocomplete="off" spellcheck="false">
  <ul id="palette-list" role="listbox" aria-label="Results"></ul>
  <p id="palette-n" class="sr-only" role="status"></p>
</div></div>`

export const PALETTE_CSS = `\
.palette-btn kbd { font: 10.5px var(--mono); padding: 0 4px; border: 1px solid var(--line-strong); border-radius: 4px; }
.palette { align-items: flex-start; padding-top: 12vh; z-index: 70; }
.palette-body { width: 600px; padding: 8px; gap: 6px; }
#palette-input { width: 100%; font: inherit; font-size: 15px; padding: 9px 10px; border: 0; border-bottom: 1px solid var(--line); background: transparent; color: var(--fg); outline: none; }
#palette-list { list-style: none; margin: 0; padding: 0; max-height: min(420px, 60vh); overflow-y: auto; }
#palette-list li { display: flex; gap: 10px; align-items: baseline; padding: 7px 10px; border-radius: var(--radius-sm); cursor: pointer; font-size: 13.5px; }
#palette-list li[aria-selected="true"] { background: var(--accent-soft); }
#palette-list li[aria-selected="true"] :is(.pal-kind, .pal-hint) { color: var(--fg); }
#palette-list .pal-kind { flex: none; width: 70px; font-size: 11px; color: var(--muted); }
#palette-list .pal-label { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
#palette-list .pal-hint { flex: none; max-width: 40%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 12px; color: var(--muted); }
#palette-list .pal-empty { color: var(--muted); cursor: default; }
@media (max-width: 760px) { .palette { padding: 8px; } #palette-list .pal-kind { display: none; } }

`

/** The palette; MATCH_KIT (`src/lib/palette-match.ts`) and KEYS are put in at build. */
export const PALETTE_JS = `\
  // ---- command palette
  /*MATCH_KIT*/
  const KEYS = /*KEYS*/;
  const pal = $('#palette'), palIn = $('#palette-input'), palList = $('#palette-list');
  let palBack = null, palAll = [], palShown = [], palAt = 0;
  // Cmd+K on a Mac, where Ctrl+K deletes to the end of the line in a text field; Ctrl+K elsewhere.
  const MAC = /Mac|iP/.test(navigator.platform);
  if (!MAC) { $$('.mod-k').forEach((k) => { k.textContent = 'Ctrl K'; }); $('#palette-btn').setAttribute('aria-keyshortcuts', 'Control+K'); }
  /** Press a key on the page, where the focus was before the palette: the key's own handler runs. */
  function pressKey(key) {
    const t = palBack && palBack.isConnected && !palBack.matches('textarea, input, select') ? palBack : body;
    t.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
  }
  /** Everything the palette lists, built when it opens: kind, label, hint (found, shown faint), run. */
  function palEntries() {
    const out = [];
    const add = (kind, label, run, hint = '') => out.push({ kind, label, run, hint: kind.toLowerCase() + ' ' + hint, show: hint });
    // A control in Settings or in the status island's fold-out is there while its parent is closed.
    const usable = (el) => el && !el.disabled && !el.closest('[hidden]:not(#settings, #island-more)');
    KEYS.forEach((k) => add('Command', k.label, () => pressKey(k.key), k.show || k.key));
    [['threads', 'Threads'], ['questions', 'Questions'], ['doc', 'Agent chat']].forEach(([t, n]) => add('Command', 'Show the ' + n + ' tab', () => { setTab(t, true); openRight(true); }));
    for (const [sel, label] of [['#send-all', 'Send all to the agent'], ['#finish', 'Finish review'], ['#change-verdict', 'Change verdict'], ['#export', 'Export answers'], ['#export-download', 'Download answers']])
      if (usable($(sel))) add('Command', label, () => $(sel).click());
    // The copies are links in Settings, which may be closed; a link click needs no visible parent.
    if (hosted) [['#dl-html', 'Download a copy of the page (.html)'], ['#dl-md', 'Download the markdown (.md)']].forEach(([sel, label]) => add('Command', label, () => $(sel).click()));
    add('Command', 'Settings', () => setSettings(true));
    add('Command', 'About parley', () => { setSettings(true); $('#about').scrollIntoView({ block: 'nearest' }); });
    // Every Settings choice: a control there names its command in data-cmd.
    $$('#settings [data-cmd]').forEach((el) => { if (usable(el)) add('Setting', el.dataset.cmd, () => el.click(), el.matches('[aria-checked="true"], :checked') ? 'on' : ''); });
    if (usable(editorSel)) $$('option', editorSel).forEach((o) => { if (o.value !== 'root') add('Setting', 'Source links: ' + o.textContent, () => { editorSel.value = o.value; editorSel.dispatchEvent(new Event('change')); }, o.value === scheme ? 'on' : ''); });
    $$('#nav .nav-item').forEach((a) => {
      const n = $('.nav-n', a); const within = []; for (let g = a.closest('.nav-kids'); g; g = g.parentElement.closest('.nav-kids')) { const h = $('.nav-title', g.previousElementSibling); if (h) within.unshift(h.textContent); }
      add('Item', (n ? n.textContent + '. ' : '') + $('.nav-title', a).textContent, () => { select(a.dataset.node, { from: 'nav' }); const c = itemControl(a.dataset.node); if (c) c.focus({ preventScroll: true }); }, within.join(' › '));
    });
    DATA.questions.forEach((q) => add('Question', q.prompt, () => showQuestion(q.id), isAnswered(q.id) ? 'answered' : 'open'));
    $$('#docs option').forEach((o) => { if (o.value) add('Document', o.textContent, () => { location.href = o.value; }); });
    return out;
  }
  function palDraw() {
    palShown = matchKit.rank(palAll, palIn.value);
    palAt = Math.min(palAt, Math.max(0, palShown.length - 1));
    palList.innerHTML = palShown.length ? palShown.map((e, i) => '<li role="option" id="pal-' + i + '" aria-selected="' + (i === palAt) + '"><span class="pal-kind">' + e.kind + '</span><span class="pal-label">' + esc(e.label) + '</span>' + (e.show ? '<span class="pal-hint">' + esc(e.show) + '</span>' : '') + '</li>').join('') : '<li class="pal-empty" role="option" aria-disabled="true" aria-selected="false">Nothing matches</li>';
    if (palShown.length) palIn.setAttribute('aria-activedescendant', 'pal-' + palAt); else palIn.removeAttribute('aria-activedescendant');
    $('#palette-n').textContent = palShown.length === 1 ? '1 result' : palShown.length + ' results';
  }
  function palMove(i) {
    if (!palShown.length) return;
    palAt = (i + palShown.length) % palShown.length;
    $$('li', palList).forEach((li, j) => li.setAttribute('aria-selected', String(j === palAt)));
    palIn.setAttribute('aria-activedescendant', 'pal-' + palAt);
    $('#pal-' + palAt).scrollIntoView({ block: 'nearest' });
  }
  function openPalette() {
    if (!settings.hidden) { settings.hidden = true; palBack = settingsBtn; } else palBack = document.activeElement;
    palAll = palEntries(); palIn.value = ''; palAt = 0; pal.hidden = false; palDraw(); palIn.focus();
  }
  function closePalette() { pal.hidden = true; focusBack(palBack); }
  /** Close, give the focus back, then run: a command that moves the focus has the last word. */
  function palRun(i) { const e = palShown[i]; if (!e) return; closePalette(); e.run(); }
  $('#palette-btn').addEventListener('click', openPalette);
  document.addEventListener('keydown', (e) => {
    if (!(MAC ? e.metaKey && !e.ctrlKey : e.ctrlKey && !e.metaKey) || e.altKey || e.shiftKey || e.key.toLowerCase() !== 'k') return;
    e.preventDefault(); e.stopPropagation(); if (pal.hidden) openPalette(); else closePalette();
  }, true);
  palIn.addEventListener('input', () => { palAt = 0; palDraw(); });
  palIn.addEventListener('keydown', (e) => {
    // The page's own keys never see what is typed here.
    e.stopPropagation();
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); palMove(palAt + (e.key === 'ArrowDown' ? 1 : -1)); }
    else if (e.key === 'Enter') { e.preventDefault(); palRun(palAt); }
    else if (e.key === 'Escape') { e.preventDefault(); closePalette(); }
    else if (e.key === 'Tab') e.preventDefault();
  });
  palList.addEventListener('mousemove', (e) => { const li = e.target.closest('[id^="pal-"]'); if (li && li.id !== 'pal-' + palAt) palMove(+li.id.slice(4)); });
  palList.addEventListener('click', (e) => { const li = e.target.closest('[id^="pal-"]'); if (li) palRun(+li.id.slice(4)); });
  pal.addEventListener('click', (e) => { if (e.target === pal) closePalette(); });

`
