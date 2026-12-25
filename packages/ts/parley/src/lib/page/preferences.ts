/**
 * Per-browser preferences: appearance, text size, density, and the editor and checkout folder that
 * source links open in. Settings shows them.
 */
import { SOURCE_URLS_JS } from './source-urls.ts'

/** Theme, text size, density, editor scheme and checkout folder. */
export const PREFERENCES_JS = `\
  // ---- appearance, text size and density: each a radio group stored per browser. System follows
  // the OS; Light and Dark pin the page. Normal text and normal density set nothing on the root.
  // The checked button takes Tab, the arrow keys move the choice.
  function radioGroup(ctl, choiceKey, storeKey, fallback, apply) {
    const bs = $$('button', ctl);
    const show = (choice) => {
      apply(choice);
      bs.forEach((b) => { const on = b.dataset[choiceKey] === choice; b.setAttribute('aria-checked', String(on)); b.tabIndex = on ? 0 : -1; });
    };
    const pick = (b) => { show(b.dataset[choiceKey]); try { localStorage.setItem(storeKey, b.dataset[choiceKey]); } catch {} };
    let stored = null;
    try { stored = localStorage.getItem(storeKey); } catch {}
    show(bs.some((b) => b.dataset[choiceKey] === stored) ? stored : fallback);
    ctl.addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) pick(b); });
    ctl.addEventListener('keydown', (e) => {
      const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1, Home: 'first', End: 'last' }[e.key]; if (!step) return;
      e.preventDefault(); const b = step === 'first' ? bs[0] : step === 'last' ? bs[bs.length - 1] : bs[(bs.indexOf(e.target) + step + bs.length) % bs.length];
      pick(b); b.focus();
    });
  }
  const rootAttr = (name, off) => (choice) => { if (choice === off) delete document.documentElement.dataset[name]; else document.documentElement.dataset[name] = choice; };
  radioGroup($('#theme'), 'themeChoice', 'parley:theme', 'system', rootAttr('theme', 'system'));
  radioGroup($('#text-size'), 'textChoice', 'parley:text', 'normal', rootAttr('text', 'normal'));
  radioGroup($('#density'), 'densityChoice', 'parley:density', 'normal', rootAttr('density', 'normal'));
  // Each side pane pinned or a rail (DOCKS_JS); the boot script applied the stored choice already.
  for (const k of ['nav', 'right']) { let init = true; radioGroup($('#' + k + '-mode'), 'mode', 'parley:pane:' + k + ':mode', 'pin', (m) => setRail(k, m === 'rail', init)); init = false; }

  // ---- source links: the page holds repo paths, and absolute paths only in data-path. Each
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
    if (setRoot) { $('#root-now').textContent = checkout || 'Not set'; setRoot.textContent = checkout ? 'Change' : 'Set'; }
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

`
