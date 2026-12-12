import type { ParleyDoc } from './compose.js';
export * from './md-kit.js';
/** What the export may record about where it came from. */
export interface MarkdownOptions {
    /** The JSON file's name, written to the frontmatter as `source`. */
    source?: string;
    /** The answers file, for the regions reviewers drew: each box is listed under its block. */
    answers?: unknown;
}
/**
 * OKF frontmatter for a docs/ file: a non-empty `type` is what the bundle check
 * requires of every concept document. `canvas` is the OKF concept type for a review document
 * (the name predates the package's rename to parley). Strings are JSON-quoted, which is valid
 * YAML, so a title with a colon, a quote or a newline parses as written. `created`
 * is omitted when the document has none. `source` names the JSON file and `hash` is the content
 * hash of the JSON, so `parley check <doc> --export <file>` can tell when the export is stale.
 */
export declare function frontmatter(doc: ParleyDoc, opts?: MarkdownOptions): string;
export declare function renderMarkdown(doc: ParleyDoc, opts?: MarkdownOptions): string;
