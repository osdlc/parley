import { describe, expect, it } from 'vitest'

import { PANES_BOOT_JS } from '../src/lib/page/navigation.ts'
import { pageStyles, SCALE_CSS, scaleCss } from '../src/lib/page/scale.ts'
import { CSS } from '../src/lib/page/styles.ts'

describe('scaleCss', () => {
  it('writes font sizes in rem, in the font shorthand too', () => {
    expect(scaleCss('a{font-size:14px}')).toBe('a{font-size:0.875rem}')
    expect(scaleCss('a { font: 600 10.5px/1 var(--sans); }')).toBe(
      'a { font: 600 0.65625rem/1 var(--sans); }',
    )
    expect(scaleCss('a{font:12.5px var(--mono)}')).toBe('a{font:0.78125rem var(--mono)}')
  })

  it('writes padding, margin and gap as multiples of the spacing unit', () => {
    expect(scaleCss('a{padding:5px 10px;margin-top:-4px;gap:6px}')).toBe(
      'a{padding:calc(5*var(--su)) calc(10*var(--su));margin-top:calc(-4*var(--su));gap:calc(6*var(--su))}',
    )
    expect(scaleCss('a{padding-block: 8px !important}')).toBe(
      'a{padding-block: calc(8*var(--su)) !important}',
    )
  })

  it('leaves px-like text in names, exponents, strings and url() alone', () => {
    for (const same of [
      'a{padding:var(--pad-12px)}',
      'a{margin:1e1px}',
      'a{margin:0;content:"a margin: 4px"}',
      "a{content:'x;gap:4px';padding:0}",
      'a{margin:url(a-4px.png)}',
      '.a{--margin-x:4px}',
    ])
      expect(scaleCss(same)).toBe(same)
    // A string before the length does not hide it.
    expect(scaleCss('a{padding:0 "x;" 4px}')).toBe('a{padding:0 "x;" calc(4*var(--su))}')
  })

  it('leaves zero, relative units, borders, widths and scroll offsets alone', () => {
    const same =
      'a{margin:0 auto;padding:.6em;border:1px solid;width:260px;scroll-margin-top:8px;font-family:x;line-height:20px}'
    expect(scaleCss(same)).toBe(same)
  })
})

describe('the page stylesheet', () => {
  it('carries the two tokens, their choices and a print reset', () => {
    expect(SCALE_CSS).toContain('--ts:1;--su:1px')
    expect(SCALE_CSS).toMatch(/data-text=small/)
    expect(SCALE_CSS).toMatch(/data-density=cozy/)
    expect(SCALE_CSS).toMatch(/@media print[^}]*--ts:1;--su:1px/)
  })

  it('scales the shipped stylesheet: no font size in pixels, spacing on the unit', () => {
    const out = pageStyles(CSS, '')
    expect(out.match(/font-size:\s*[\d.]+px/g)).toBeNull()
    expect(out).toContain('var(--su)')
    expect(out).toContain('html{font-size:calc(16px*var(--ts))}')
  })

  it('sets the choices before the first paint', () => {
    expect(PANES_BOOT_JS).toContain('["text",["small","large"]],["density",["compact","cozy"]]')
  })
})
