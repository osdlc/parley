/**
 * The package that `npm pack --json` describes. npm 11 prints a list with one entry per package;
 * npm 12 prints an object keyed by package name. Output before the JSON, such as a prepack
 * script's, is skipped.
 */

export type Packed = { filename: string; files: { path: string }[] }

export function packedEntry(stdout: string): Packed {
  const at = stdout.search(/^[[{]/m)
  const json = JSON.parse(at < 0 ? stdout : stdout.slice(at)) as Packed[] | Record<string, Packed>
  const entry = Array.isArray(json) ? json[0] : Object.values(json)[0]
  if (!entry) throw new Error('npm pack --json described no package')
  return entry
}
