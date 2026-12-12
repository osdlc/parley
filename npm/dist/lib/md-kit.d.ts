/**
 * The pieces of markdown the blocks write with: code spans, fences, tables, lists, locations and a
 * question. They sit apart from `markdown.ts`, which reaches the block registry, so a block can
 * import them without a cycle.
 */
import { type DocMeta, type Question, type Repo, type Source } from './doc.js';
export * from './md-text.js';
/**
 * `path:L12` for a source, or the list of them. A repo path prints as itself; any other path
 * prints only its file name, so an export carries no local path; one with no name prints nothing.
 */
export declare function loc(source: Source | Source[] | undefined): string;
/**
 * A block's sources as links to their lines at `repo.commit`, one per source, on a `Source:` line;
 * a source the host cannot link prints as `loc` does. Empty with no source.
 */
export declare function sourceLine(source: Source | Source[] | undefined, repo?: Repo): string;
/**
 * Inline code for `text` on one line: line breaks become spaces, and the backtick run around it is
 * one longer than the longest inside it. Text that starts or ends with a space or a backtick gets
 * one space of padding inside each end, which CommonMark strips again.
 */
export declare function codeSpan(text: string): string;
/** A code fence one backtick longer than the longest run of backticks in `code`, and at least three. */
export declare function fence(code: string | undefined, lang?: string): string;
/** Paragraphs as given, blank line separated; a `<` outside code is escaped (see `mdProse`). */
export declare function para(text: string | undefined): string;
/** One markdown table. Cells are escaped for the pipe. A column whose `right` entry is true aligns right. */
export declare function table(header: string[], rows: string[][], right?: boolean[]): string;
/** Indent a list item's body under its marker; blank lines stay empty. */
export declare function indent(body: string): string;
/** Join list items; a blank line separates two when the first ends in a fence, which the formatter wants. */
export declare function items(list: string[]): string;
/** Join the non-empty parts with a blank line between them; a part keeps its own indentation. */
export declare function parts(...xs: (string | undefined | false)[]): string;
export declare function questionMarkdown(q: Question, n: number, doc?: Pick<DocMeta, 'storybook'>, mark?: string): string;
