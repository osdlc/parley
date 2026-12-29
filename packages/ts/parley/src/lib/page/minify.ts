/**
 * Minified page text. The page's script and stylesheet are source text; every page inlines them,
 * so they ship minified (whitespace, syntax and local names; the script is one IIFE, so no name
 * is visible outside it). The build runs this once and bakes the result into `parley.mjs` and
 * `dist/` through the `__PARLEY_CLIENT__` and `__PARLEY_CSS__` defines (`scripts/bundle.ts`), so
 * the shipped code carries no esbuild. Code run from source (tests, `tsx`) calls it at load.
 *
 * To debug the page script, run from source with `PARLEY_UNMINIFIED=1`: the script and stylesheet
 * then keep their formatting, names and comments.
 */
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'

type Transform = (code: string, options: Record<string, unknown>) => { code: string }

/** esbuild, loaded on first use; a dev dependency that only source runs and the build need. */
const transformSync = (): Transform =>
  (createRequire(import.meta.url)('esbuild') as { transformSync: Transform }).transformSync

type Build = (options: Record<string, unknown>) => { outputFiles: { text: string }[] }

const buildSync = (): Build =>
  (createRequire(import.meta.url)('esbuild') as { buildSync: Build }).buildSync

const keep = (): boolean => process.env.PARLEY_UNMINIFIED === '1'

/** The page script (one classic script), minified. */
export function minifyJs(code: string): string {
  if (keep()) return code
  return transformSync()(code, { loader: 'js', minify: true, target: 'es2022' }).code.trim()
}

/** The page stylesheet, minified. */
export function minifyCss(css: string): string {
  if (keep()) return css
  return transformSync()(css, { loader: 'css', minify: true }).code.trim()
}

/**
 * A module the server also imports, as a statement that declares `name`, an object holding its
 * `exports`, for the page script: bundled as ES module text (no helpers) and wrapped in a function.
 * Not minified here; the page script around it is.
 */
function kitJs(file: string, exports: string[], name: string): string {
  const path = fileURLToPath(new URL(file, import.meta.url))
  const list = exports.join(', ')
  const out = buildSync()({
    stdin: {
      contents: `export { ${list} } from ${JSON.stringify(path)}`,
      resolveDir: '/',
    },
    bundle: true,
    format: 'esm',
    target: 'es2022',
    write: false,
  })
  const body = out.outputFiles[0]!.text.replace(/\nexport \{[^}]*\};?\s*$/, '')
  return `const ${name} = (() => {\n${body}\nreturn { ${list} };\n})();`
}

/** The text kit (`src/lib/prose-kit.ts`), as `proseKit`. */
export const proseKitJs = (): string =>
  kitJs('../prose-kit.ts', ['escapeHtml', 'cut', 'plural', 'prose', 'withBase'], 'proseKit')

/** The Seen and new-reply rules (`src/lib/ack.ts`), as `ackKit`. */
export const ackKitJs = (): string =>
  kitJs('../ack.ts', ['acked', 'agentReplied', 'later', 'unreadReply', 'onWholeDoc'], 'ackKit')

/** The palette's matcher (`src/lib/palette-match.ts`), as `matchKit`. */
export const matchKitJs = (): string => kitJs('../palette-match.ts', ['rank'], 'matchKit')

/** How the server page shows its numbers (`src/lib/load-format.ts`), as `loadKit`. */
export const loadKitJs = (): string => kitJs('../load-format.ts', ['showAt'], 'loadKit')
