/**
 * Line number links (`lineNo` in `lib/excerpt.ts`): a block's numbers are one tab stop. Up and
 * down move along a column; in a diff, left and right move to the nearest number in the old or
 * new column. A focused number gets a label that says where it goes.
 */
export const LINE_LINKS_JS = `\
  document.addEventListener('keydown', (e) => {
    const a = e.target.closest && e.target.closest('a.ln'), k = e.key;
    if (!a || !/^Arrow(Up|Down|Left|Right)$/.test(k) || e.altKey || e.metaKey || e.ctrlKey) return;
    const col = (x) => x.parentElement.cellIndex, all = $$('a.ln', a.closest('pre, .udiff')), i = all.indexOf(a);
    let to;
    if (k === 'ArrowUp' || k === 'ArrowDown') { const c = all.filter((x) => col(x) === col(a)); to = c[c.indexOf(a) + (k === 'ArrowDown' ? 1 : -1)]; }
    else {
      // A diff's old column is cell 0, its new cell 1. A tie goes the arrow's way, to the same row.
      const want = k === 'ArrowRight' ? 1 : 0, d = (x) => { const j = all.indexOf(x); return Math.abs(j - i) + ((j > i) === !!want ? 0 : 0.5); };
      if (col(a) !== undefined && col(a) !== want) to = all.filter((x) => col(x) === want).sort((x, y) => d(x) - d(y))[0];
    }
    if (!to) return;
    e.preventDefault(); e.stopPropagation();
    a.tabIndex = -1; to.tabIndex = 0; to.focus();
  }, true);
  document.addEventListener('focusin', (e) => { const a = e.target; if (a.matches && a.matches('a.ln')) a.setAttribute('aria-label', 'Line ' + a.textContent + ' on GitHub, new tab'); });
`
