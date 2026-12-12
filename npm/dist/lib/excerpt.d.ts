import type { Source } from './doc.js';
/**
 * The text of a repo-relative file at a commit, or undefined when it cannot be read. `prefetch`
 * reads several files of one commit in one git process, so a render pays one spawn, not one per
 * file; `commitKnown` says whether the checkout has the commit at all.
 */
export interface FileAt {
    (rel: string, commit: string): string | undefined;
    prefetch?(commit: string, rels: string[]): void;
    commitKnown?(commit: string): boolean;
}
/** The bytes a runner gives back: the part of node's `Buffer` `gitFileAt` reads, so the declarations need no node types. */
export interface Bytes {
    readonly length: number;
    indexOf(byte: number, from?: number): number;
    toString(encoding: 'utf8', start?: number, end?: number): string;
    subarray(start?: number, end?: number): Bytes;
}
/**
 * The part of a byte-output command runner `gitFileAt` uses. Declared here, not imported from
 * `@osdlc/command-seam`, so the published declarations need no dependency; the seam's runner fits.
 */
export interface GitRunner {
    run(argv: string[], opts: {
        cwd: string;
        input?: string;
        maxOutputBytes?: number;
    }): {
        stdout: Bytes;
        exitCode: number | null;
    };
}
/** Longest excerpt the page prints; the rest is named and left to the file view. */
export declare const MAX_EXCERPT_LINES = 120;
/**
 * A reader of files at commits in the checkout `root`, through `git cat-file --batch`, which gives
 * a blob and nothing else (a folder, a submodule or a missing path is `missing`). A commit's files
 * never change, so a file read is kept. A failed read is kept for `failTtlMs` only, since the
 * commit may be fetched later. `git` is injected by tests.
 */
export declare function gitFileAt(root: string, git?: GitRunner, failTtlMs?: number): FileAt;
/** Every `source` nested in a node (not its own), with where it sits. */
export declare function nestedSources(v: unknown, at: string, out?: {
    src: Source;
    at: string;
}[]): {
    src: Source;
    at: string;
}[];
/**
 * The lines a range covers, whole, as the source link counts them: an end at character 0 leaves
 * its line out, and a range is at least one line. `first` is the 1-based number of the first line.
 * Undefined when the range is missing, malformed or past the end of the file.
 */
export declare function rangeLines(text: string, range: Source['range']): {
    first: number;
    lines: string[];
} | undefined;
/** The lines of `source` at the pinned commit, or undefined (no repo, no range, unreadable). */
export declare function sourceLinesAt(src: Source, commit: string | undefined, read: FileAt | undefined): {
    first: number;
    lines: string[];
    truncated: number;
} | undefined;
/**
 * A line number, linked to `href` when there is one. Only the block's first link (`stop`) is a tab
 * stop; the arrow keys move between the rest (`page/line-links.ts`). Copy leaves out `.ln` and
 * `.ex-ln`.
 */
export declare function lineNo(n: number, href: string | undefined, cls: string, stop?: boolean): string;
/**
 * The collapsed excerpt for one source: a summary line, and the highlighted lines beneath, each
 * line number a link to the line at `commit` on the host of `remote`.
 */
export declare function excerptHtml(src: Source, commit: string | undefined, read: FileAt | undefined, remote?: string): string;
/**
 * Null when `copy` equals the range's lines, ignoring line endings, trailing space, blank lines at
 * either end and a common indent. Otherwise a short description of the first difference.
 */
export declare function verbatimMismatch(copy: string, file: string[]): string | null;
