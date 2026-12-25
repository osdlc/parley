/**
 * `THIRD-PARTY-NOTICES` for a bundle: every package esbuild inlined, read from the build's
 * metafile, with its version, its license and the text of its license files. A license text two
 * packages share is printed once. A bundled package with no license file fails the build.
 */
import { readdirSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'

/** The notices file's name, beside the bundle. */
export const NOTICES = 'THIRD-PARTY-NOTICES'

interface Package {
  name: string
  version: string
  license: string
  /** File name → text, sorted by file name. */
  texts: [string, string][]
}

/** The `node_modules/<name>` folder an esbuild input lies in, or undefined for this package's own source. */
export function packageDir(input: string): string | undefined {
  const parts = input.split(/[\\/]/)
  const i = parts.lastIndexOf('node_modules')
  if (i < 0 || parts[i + 1] === undefined) return undefined
  const n = parts[i + 1]!.startsWith('@') ? 2 : 1
  return parts.slice(0, i + 1 + n).join('/')
}

function readPackage(dir: string): Package {
  const pkg = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')) as {
    name: string
    version: string
    license?: string
  }
  const files = readdirSync(dir)
    .filter((f) => /^(licen[cs]e|copying)/i.test(f))
    .sort()
  if (!files.length) throw new Error(`${pkg.name} is bundled but has no license file in ${dir}`)
  return {
    name: pkg.name,
    version: pkg.version,
    license: pkg.license ?? 'see its license file',
    texts: files.map((f) => [f, readFileSync(join(dir, f), 'utf8').trimEnd()]),
  }
}

const RULE = '-'.repeat(72)

/**
 * The notices for a bundle whose esbuild metafile lists `inputs`, paths relative to `cwd`, for
 * the bundle file `bundle`.
 */
export function noticesText(inputs: Iterable<string>, cwd: string, bundle: string): string {
  const dirs = new Set<string>()
  for (const input of inputs) {
    const dir = packageDir(input)
    if (dir) dirs.add(resolve(cwd, dir))
  }
  const packages = [...dirs].map(readPackage).sort((a, b) => a.name.localeCompare(b.name))
  /** Each distinct text, with its file name and the packages it covers. */
  const texts = new Map<string, { file: string; names: string[] }>()
  for (const p of packages)
    for (const [file, text] of p.texts) {
      const seen = texts.get(text)
      if (seen) seen.names.push(p.name)
      else texts.set(text, { file, names: [p.name] })
    }
  const lines = [
    'Third-party notices',
    '',
    `${bundle} bundles the packages below, each under its own license. Each license text follows`,
    'once, with the packages it covers.',
    '',
    ...packages.map((p) => `${p.name} ${p.version} (${p.license})`),
  ]
  for (const [text, { file, names }] of texts)
    lines.push('', RULE, `${file}: ${names.join(', ')}`, RULE, '', text)
  return `${lines.join('\n')}\n`
}
