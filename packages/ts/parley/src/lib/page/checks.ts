/**
 * Checklist states set on the page. On a served page an item's state chip is a button that opens a
 * menu of states. The choice goes in `answers.checks` and saves with the answers; the server lays
 * it over the document (lib/checks.ts), so the page is fetched again to show the bars, the columns
 * and who set it, the same for every reader. A static page leaves the chips as text.
 */

/** checkChips, the state menu and setCheck. */
export const CHECKS_JS = `\
  const CK = [['todo', '☐'], ['doing', '◐'], ['done', '✔︎'], ['blocked', '⊘'], ['skip', '–']];
  const ckState = (chip) => (Array.from(chip.classList).find((c) => c.startsWith('st-')) || 'st-todo').slice(3);
  /** Make each state chip a button that opens the menu. Run on load and after a swap. */
  function checkChips() {
    if (!hosted) return;
    for (const c of $$('#left .checklist [data-node] .chip[class*="st-"]')) {
      const item = c.closest('[data-node]').dataset.node;
      c.tabIndex = 0; c.setAttribute('role', 'button'); c.setAttribute('aria-haspopup', 'menu');
      c.setAttribute('aria-label', 'State ' + ckState(c) + (c.title ? ', ' + c.title : '') + '. Set the state of ' + (DATA.nodeTitles[item] || item));
    }
  }
  let ckMenu = null;
  function closeCkMenu(focus) {
    if (!ckMenu) return;
    const { el, chip } = ckMenu; ckMenu = null; el.remove();
    if (focus && chip.isConnected) chip.focus();
  }
  function openCkMenu(chip) {
    closeCkMenu(false);
    const id = chip.closest('[data-node]').dataset.node, cur = ckState(chip);
    const el = document.createElement('div'); el.className = 'ck-menu'; el.setAttribute('role', 'menu'); el.setAttribute('aria-label', 'Set the state');
    for (const [s, g] of CK) {
      const b = document.createElement('button'); b.type = 'button'; b.dataset.ckSet = s; b.textContent = g + ' ' + s;
      b.setAttribute('role', 'menuitemradio'); b.setAttribute('aria-checked', String(s === cur)); el.append(b);
    }
    document.body.append(el);
    const r = chip.getBoundingClientRect();
    el.style.left = Math.min(r.left, innerWidth - el.offsetWidth - 8) + 'px';
    el.style.top = (r.bottom + el.offsetHeight + 8 > innerHeight ? r.top - el.offsetHeight - 4 : r.bottom + 4) + 'px';
    ckMenu = { el, chip, id };
    (el.querySelector('[aria-checked="true"]') || el.firstChild).focus();
  }
  /** Set item \`id\` to \`state\`: shown at once, saved, then the page the server renders replaces it. */
  function setCheck(id, state) {
    const chips = $$('#left .checklist [data-node="' + CSS.escape(id) + '"] .chip[class*="st-"]');
    if (chips.every((c) => ckState(c) === state)) return;
    answers.checks = dict(answers.checks); answers.checks[id] = { state, at: new Date().toISOString() };
    const glyph = CK.find((x) => x[0] === state)[1];
    for (const c of chips) { c.classList.remove('st-' + ckState(c)); c.classList.add('st-' + state); c.textContent = glyph + ' ' + state; }
    save(); readerSwap = true; refreshDoc();
    notice('Set to ' + state);
  }
  // Capture: the chip's click and keys are its own, not its item's.
  document.addEventListener('click', (e) => {
    if (ckMenu && ckMenu.el.contains(e.target)) {
      const b = e.target.closest('[data-ck-set]'); if (!b) return;
      const id = ckMenu.id; closeCkMenu(true); setCheck(id, b.dataset.ckSet); return;
    }
    closeCkMenu(false);
    const chip = e.target.closest('#left .checklist .chip[role=button]');
    if (chip) { e.stopPropagation(); openCkMenu(chip); }
  }, true);
  document.addEventListener('keydown', (e) => {
    if (ckMenu && ckMenu.el.contains(e.target)) {
      const bs = $$('button', ckMenu.el), i = bs.indexOf(e.target);
      if (e.key === 'Escape' || e.key === 'Tab') { e.preventDefault(); e.stopPropagation(); closeCkMenu(true); }
      else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); e.stopPropagation(); bs[(i + (e.key === 'ArrowDown' ? 1 : bs.length - 1)) % bs.length].focus(); }
      else if (e.key !== 'Enter' && e.key !== ' ') e.stopPropagation();
      return;
    }
    const chip = e.target.closest && e.target.closest('#left .checklist .chip[role=button]');
    if (chip && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); e.stopPropagation(); openCkMenu(chip); }
  }, true);
  addEventListener('scroll', () => closeCkMenu(false), true);
`
