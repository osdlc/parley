/**
 * Relative link check: every relative markdown link and image in the repository's `.md` files
 * names a file or folder that exists. Links with a scheme (`https:`, `mailto:`), bare anchors and
 * wikilinks are not checked. Prints each broken link as `file:line: target` and exits 1 when there
 * is one.
 *
 *   node scripts/check-links.ts            # every .md file under the repository root
 *   node scripts/check-links.ts <dir> ...  # only these folders
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'

const ROOT = resolve(import.meta.dirname, '..')
/**
 * Folders never walked: dependencies, build output, git, the site (its links are the built site's
 * URLs) and the generated plugin packs (copies of the skill folder, checked at their source).
 */
const SKIP = new Set([
  'node_modules',
  '.git',
  'build',
  'dist',
  'target',
  'test-results',
  '.moon',
  'site',
  '.claude-plugin',
  '.agents',
  '.cursor-plugin',
  '.pi',
])

function markdownFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    if (SKIP.has(e.name)) return []
    const p = join(dir, e.name)
    if (e.isDirectory()) return markdownFiles(p)
    return e.name.endsWith('.md') ? [p] : []
  })
}

/** Each link target in `text` with its 1-based line, outside fenced code and inline code. */
export function linkTargets(text: string): { line: number; target: string }[] {
  const out: { line: number; target: string }[] = []
  let fence: string | undefined
  text.split('\n').forEach((raw, i) => {
    const open = /^\s*(`{3,}|~{3,})/.exec(raw)
    if (open) {
      if (fence === undefined) fence = open[1]![0]!
      else if (open[1]![0] === fence) fence = undefined
      return
    }
    if (fence !== undefined) return
    const line = raw.replace(/`+[^`]*`+/g, '').replace(/<!--.*?-->/g, '')
    for (const m of line.matchAll(/\]\(\s*(<[^>]*>|[^)\s]+)(?:\s+"[^"]*")?\s*\)/g))
      out.push({ line: i + 1, target: m[1]!.replace(/^<|>$/g, '') })
    const def = /^\s{0,3}\[[^\]]+\]:\s+(<[^>]*>|\S+)/.exec(line)
    if (def) out.push({ line: i + 1, target: def[1]!.replace(/^<|>$/g, '') })
  })
  return out
}

/** True when `target` is a relative path this check covers. */
export function isRelative(target: string): boolean {
  return !/^[a-z][a-z0-9+.-]*:/i.test(target) && !target.startsWith('#') && target !== ''
}

/** The file a relative link from `file` names, without its anchor or query. */
export function resolveTarget(file: string, target: string): string {
  const path = decodeURI(target.replace(/[#?].*$/, ''))
  return path.startsWith('/') ? join(ROOT, path) : resolve(dirname(file), path)
}

if (process.argv[1] === import.meta.filename) {
  const dirs = process.argv.slice(2)
  const files = (dirs.length ? dirs.map((d) => resolve(d)) : [ROOT]).flatMap(markdownFiles)
  let broken = 0
  for (const file of files)
    for (const { line, target } of linkTargets(readFileSync(file, 'utf8'))) {
      if (!isRelative(target)) continue
      if (existsSync(resolveTarget(file, target))) continue
      broken++
      process.stdout.write(`${relative(ROOT, file)}:${line}: ${target}\n`)
    }
  if (broken) {
    process.stderr.write(`${broken} broken relative link${broken === 1 ? '' : 's'}\n`)
    process.exit(1)
  }
  process.stdout.write(`links: ${files.length} markdown files, no broken relative link\n`)
}
