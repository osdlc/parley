/**
 * Sheets: the page's dialogs. One head (the title, then the close button), the body, and a foot only when there is
 * something to do. One place holds how they behave: the close button, Esc or a press outside closes
 * the sheet and gives the focus back to what opened it, and Tab stays inside.
 */
import { closeBtn } from './icons.ts'

/** `name` is the id's stem: `<name>-title` names the dialog and `<name>-close` its close button. */
export function sheetHtml(s: {
  id: string
  name: string
  title: string
  cls?: string
  body: string
  foot?: string
}): string {
  return `<div id="${s.id}" class="sheet" hidden><div class="sheet-body${s.cls ? ` ${s.cls}` : ''}" role="dialog" aria-modal="true" aria-labelledby="${s.name}-title"><div class="sheet-head"><h3 id="${s.name}-title">${s.title}</h3>${closeBtn(`id="${s.name}-close"`)}</div>
${s.body}${s.foot ? `\n<div class="form-row">${s.foot}</div>` : ''}
</div></div>`
}

export const SHEET_CSS = `\
.sheet { position: fixed; inset: 0; z-index: 60; background: rgba(0,0,0,.35); display: flex; align-items: center; justify-content: center; padding: 24px; }
.sheet-body { width: 480px; max-width: 100%; max-height: 100%; overflow-y: auto; background: var(--pane); border-radius: 14px; box-shadow: var(--shadow); padding: 0 20px 18px; display: grid; gap: 10px; }
.sheet-head { position: sticky; top: 0; z-index: 1; display: flex; align-items: center; gap: 8px; margin: 0 -20px; padding: 10px 12px 9px 20px; border-bottom: 1px solid var(--line); background: var(--pane); }
.sheet-head h3 { flex: 1; min-width: 0; margin: 0; font-size: 16px; }
.sheet-lead { margin: 0; color: var(--muted); font-size: 13px; }
.sheet-body h4 { margin-top: 4px; }
.sheet-body .form-row .spacer { flex: 1; }
.sheet-body button:disabled { opacity: .5; cursor: not-allowed; }
.x-btn { flex: none; display: inline-grid; place-items: center; width: 28px; height: 28px; padding: 0; border: 0; border-radius: 50%; background: transparent; color: var(--muted); cursor: pointer; }
.x-btn:hover { background: var(--code-bg); color: var(--fg); }

`

/** Uses `focusBack` (DOCKS_JS). */
export const SHEET_JS = `\
  // ---- sheets: one keeps what had the focus when it opened, and gives the focus back as it closes
  const sheetFrom = new Map();
  const openSheets = () => $$('.sheet:not([hidden])');
  /** Opens s with the focus at \`at\`, else on its close button. */
  function showSheet(s, at) { if (s.hidden) sheetFrom.set(s, document.activeElement); s.hidden = false; (at || $('.x-btn', s)).focus(); }
  // One that closes under another leaves the focus there.
  function hideSheet(s) { if (s.hidden) return; s.hidden = true; if (!openSheets().length) focusBack(sheetFrom.get(s)); }
  document.addEventListener('click', (e) => { const s = e.target.closest('.sheet'); if (s && (e.target === s || e.target.closest('.sheet-head .x-btn'))) hideSheet(s); });
  window.addEventListener('keydown', (e) => {
    const s = openSheets().pop(); if (!s) return;
    if (e.key === 'Escape') {
      // In the checkout-folder field Esc closes that form alone, which its own handler does.
      if (!e.target.closest('.root-form')) { e.preventDefault(); e.stopPropagation(); hideSheet(s); }
    } else if (e.key === 'Tab') {
      // Past the last control Tab wraps to the first, and back; from outside it comes in.
      const f = $$('a[href], button, select, input, textarea', s).filter((x) => !x.disabled && x.tabIndex >= 0 && x.getClientRects().length), i = f.indexOf(e.target);
      if (i < 0 || i === (e.shiftKey ? 0 : f.length - 1)) { e.preventDefault(); (e.shiftKey ? f[f.length - 1] : f[0]).focus(); }
    }
  }, true);
`
