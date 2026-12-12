import type { DocMeta, Question, Section } from './doc.js';
import { type ServerInfo } from './page/orientation.js';
export interface Page {
    meta: DocMeta;
    /** When the document was last written, as the header shows it. */
    updated?: string | undefined;
    /** The same time as an ISO stamp; the page's script shows it in the reader's time zone. */
    updatedIso?: string | undefined;
    /** Whether the conversation pane opens on a first visit to a wide screen: the page has questions or findings. */
    details?: boolean;
    /** HTML for the reading column. */
    left: string;
    /** Styles of the block types on the page that carry their own; after the page stylesheet. */
    css?: string | undefined;
    /** The sections of the Threads tab and the contents, in order; also the j/k order. */
    nav: Section[];
    /** Titles for selectable nodes that live inside a section (e.g. columns inside a table). */
    titles?: Record<string, string>;
    /** Optional links to sibling pages. */
    links?: {
        href: string;
        label: string;
    }[] | undefined;
    /**
     * Every question on the page in reading order, with where it sits: `center` in a question block
     * (which leaves a marker in the reading), `section` about an item (its Threads section links to
     * it), `end` about nothing. Every question is answered in the Questions tab.
     */
    questions: PlacedQuestion[];
    /** The server that renders the page, for About; a static page has none. */
    server?: ServerInfo | undefined;
    /** The answers a static copy starts from (`RenderOptions.answers`). */
    seed?: unknown;
    /** The page never calls a server (`RenderOptions.static`). */
    static?: boolean | undefined;
    /** The ids that get a Keep / Drop toggle: the document has `keep: true`. */
    keep?: string[] | undefined;
}
export interface PlacedQuestion {
    q: Question;
    place: 'center' | 'section' | 'end';
    /** For `section`: the Threads section that links to it. For `center`: its question block. */
    section?: string;
}
/**
 * Map every selectable node id to the Threads section that shows its comments; a block maps to its
 * first section, the document id to the whole-document section. A comment on any other node has no
 * section, so the page does not show it.
 */
export declare function sectionOf(page: Page): Record<string, string>;
/**
 * The page, stamped with two digests. `version` covers the whole page but its update time: a page that lost its live
 * connection compares it with the served one to learn the document was rewritten. `shell` covers
 * the page outside its `data-live` regions (styles, script, chrome): a rewritten document whose
 * shell is unchanged is swapped into the open page region by region; any other reloads it.
 */
export declare function renderPage(page: Page): string;
