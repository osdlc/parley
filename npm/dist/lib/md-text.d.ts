/**
 * The text pieces every markdown writer shares: escaping a reader's words and writing an id comment.
 * A leaf module, so media, regions and the kit can all use it.
 */
/** A stretch of markdown that is code (a fence or a code span) or text. */
interface Seg {
    code: boolean;
    text: string;
}
/**
 * Markdown split into code (fenced blocks and code spans, as CommonMark reads them) and the text
 * between. A span never crosses a blank line. Shared by `mdProse` and the export reader, so the
 * two agree on what is code.
 */
export declare function segments(s: string, state?: {
    open?: string;
}): Seg[];
/**
 * Prose a reader wrote as markdown (a `detail`, a `text`, a caption): code spans and fences stay as
 * written. Outside them a live `<` is escaped, so the text cannot open raw HTML or fake an id
 * comment, and a link to `javascript:`, `vbscript:` or `data:` becomes its text. A fence left open is closed.
 */
export declare function mdProse(s: string): string;
/** Markdown prose on one line: the whitespace runs become one space, then as `mdProse`. */
export declare const mdLine: (s: string) => string;
/**
 * The id comment that ties a line of the export to an item in the JSON: `<!-- parley:item <id> -->`,
 * invisible on GitHub. An id is written so the comment stays valid in every place a line can go:
 * `%`, whitespace, `<`, `>`, `|`, backtick and `\` are percent-encoded, and so is a `-` that would
 * make `--` or end the text. `hash` (12 hex digits) is the content hash of the item's JSON, set on
 * blocks and questions.
 */
export declare function idMark(id: string, hash?: string): string;
/**
 * Text as one line of markdown that reads as written: no markup, no raw HTML, no line breaks. `_`
 * is escaped only at a word edge (inside a word CommonMark reads it as a letter); `*` always is.
 * A leading `>`, or a `#`, `-`, `+` or `1.` that would start a heading, list or rule, is escaped, so
 * text at the start of a line stays text.
 */
export declare const mdText: (s: string) => string;
/** A link target safe inside `](...)`: space, parentheses and angle brackets percent-encoded. */
export declare const mdTarget: (href: string) => string;
export {};
