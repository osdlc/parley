/**
 * The text-to-HTML kit shared by the server and the page script: `escapeHtml`, the link rules and
 * `prose`. The page script draws comments and replies in the browser, so it gets a bundled copy of
 * this module (`proseKitJs` in `page/minify.ts`). It imports nothing, so the copy stays small.
 */
/**
 * Text safe in element content and in a quoted attribute. Takes any value, since a document that
 * fails `check` still renders: a number prints as itself, `null` and `undefined` as nothing.
 */
export declare const escapeHtml: (text: unknown) => string;
/** A repo path as URL path segments: each segment percent-encoded, the `/`s kept. */
export declare const encodePath: (path: string) => string;
/**
 * A `[[name]]` or `[[name|label]]` as an anchor through the server's /w/. `name` is already
 * HTML-escaped. The page asks the server which ones resolve and unlinks the rest.
 */
export declare function wikilinkHtml(name: string): string;
/**
 * What a link target in markdown or prose becomes. `http:`, `https:`, `mailto:` and `#fragment`
 * pass as they are; any other `scheme:` (`javascript:`, `data:`, `file:`) gets no target at all, so
 * the caller renders plain text. Anything else is a repo path, served by /f/: rebased on the folder
 * by `rebase` when given (the server resolves it against the document's folder), and undefined when
 * it climbs out of the repo. `href` is already
 * HTML-escaped and in URL form (`%20` for a space); the result is safe inside a double-quoted attribute.
 */
export declare function linkTarget(href: string, rebase?: (path: string) => string): {
    kind: 'web' | 'mailto' | 'fragment' | 'repo';
    href: string;
} | undefined;
/**
 * A `[label](target)`: a web link opens in a new tab, a repo path in the page's file viewer,
 * `mailto:` and `#anchor` stay as written, any other scheme is just the label. Both arguments are
 * already HTML-escaped.
 */
export declare function linkHtml(label: string, href: string): string;
/**
 * Plain text as HTML, escaped first. It renders paragraphs (split on blank lines), inline `code`,
 * **strong**, `[[wikilinks]]`, `[label](target)` links (outside code), `- ` bullet lists (a
 * paragraph where every line starts with `- `) and GFM pipe tables (a header row, a delimiter row
 * such as `| --- | :-: |`, then rows; `\|` is a literal pipe). Headings, italics, numbered and
 * nested lists and code fences show as typed. `keepBreaks` keeps a line break inside a paragraph.
 */
export declare function prose(text: string | undefined, keepBreaks?: boolean): string;
