/**
 * Reader text size and density. Two root tokens drive every size on the page: `--ts` scales the
 * root font size, and every font size is in `rem`; `--su` is the spacing unit, and every padding,
 * margin and gap is a multiple of it. Normal text and normal density are 1 and 1px, so the page
 * renders as the plain pixel values would. Settings sets `data-text` and `data-density` on the
 * root; print drops both.
 *
 * The stylesheet is written in pixels and ships that way. `pageStyles` rewrites the font sizes and
 * spacings of every rule when the page is produced, so no rule carries its own scale and a new
 * rule in pixels scales too.
 */

/** The tokens, the choices and print. */
export const SCALE_CSS =
  ':root{--ts:1;--su:1px}html{font-size:calc(16px*var(--ts))}' +
  ':root[data-text=small]{--ts:.875}:root[data-text=large]{--ts:1.15}' +
  ':root[data-density=compact]{--su:.75px}:root[data-density=cozy]{--su:1.3px}' +
  '@media print{:root,:root[data-text],:root[data-density]{--ts:1;--su:1px}}'

// A declaration's value runs to `;` or `}`, past any quoted string; strings and url() are skipped.
const QUOTED = String.raw`"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'`
const VALUE = String.raw`((?:${QUOTED}|[^;}"'])*)`
const decl = (props: string): RegExp =>
  new RegExp(String.raw`(${QUOTED})|(^|[;{\s])(${props})(\s*:\s*)${VALUE}`, 'g')
const SPACING = decl(String.raw`(?:padding|margin)(?:-[a-z]+)*|gap|row-gap|column-gap`)
const FONT = decl('font-size|font')
// A px length that starts a token: not inside a name (`--pad-12px`), an exponent or a string.
const PX = new RegExp(String.raw`${QUOTED}|url\([^)]*\)|(?<![\w.-])(-?\d*\.?\d+)px`, 'g')

/** Rewrites font sizes to `rem` and spacings to multiples of `--su`; zero stays zero. */
export function scaleCss(css: string): string {
  const rem = (n: string): string => `${+(Number(n) / 16).toFixed(5)}rem`
  const space = (n: string) => `calc(${n}*var(--su))`
  const rewrite = (value: string, to: (n: string) => string, first = false): string => {
    let done = false
    return value.replace(PX, (whole, n?: string) => {
      if (n === undefined || Number(n) === 0 || (first && done)) return whole
      done = true
      return to(n)
    })
  }
  const apply =
    (re: RegExp, to: (n: string) => string, once: (prop: string) => boolean) => (text: string) =>
      text.replace(
        re,
        (m, quoted?: string, pre?: string, prop?: string, colon?: string, value?: string) =>
          quoted ? m : pre! + prop! + colon! + rewrite(value!, to, once(prop!)),
      )
  return apply(FONT, rem, (prop) => prop === 'font')(apply(SPACING, space, () => false)(css))
}

let base: { css: string; scaled: string } | undefined

/** The page stylesheet and the block styles, scaled, with the tokens between; the base once. */
export function pageStyles(css: string, blocks: string): string {
  if (base?.css !== css) base = { css, scaled: scaleCss(css) }
  return base.scaled + SCALE_CSS + scaleCss(blocks)
}
