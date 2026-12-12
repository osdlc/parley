import type { Waits } from './waits.js';
export interface IndexEntry {
    id: string;
    title: string;
    summary?: string | undefined;
    /** Who the document waits on (`waitsOn`), or `unreadable` for a file that cannot be read. */
    on: Waits['on'] | 'unreadable';
    /** `waitsOn`'s phrase, or why the file cannot be read. */
    detail: string;
    /** Agent replies the reviewer has not seen. */
    unread: number;
    updated?: string | undefined;
    created: string;
}
/** The filters, in the order the rail lists them: the `show` query value, its label and the states it holds. */
declare const FILTERS: readonly [readonly ["you", "Waiting for you", readonly ["reviewer", "unreadable"]], readonly ["agent", "Waiting for the agent", readonly ["agent"]], readonly ["finished", "Finished", readonly ["finished"]]];
export type Show = (typeof FILTERS)[number][0];
/** The theme picked in Settings on a document page, applied before the first paint. */
export declare const INDEX_SCRIPT = "try{const t=localStorage.getItem('parley:theme');if(t==='light'||t==='dark')document.documentElement.dataset.theme=t}catch{}";
export declare const INDEX_CSS: string;
export declare function sortEntries(entries: IndexEntry[]): IndexEntry[];
/** Documents found in subfolders of an empty folder. */
export interface Nested {
    count: number;
    /** A folder at the depth cap has subfolders the walk did not read, so there may be more. */
    atLeast: boolean;
    /** Up to three subfolders with the most documents, relative to the folder. */
    names: string[];
}
/**
 * What to do about documents in subfolders: how many, and the commands that serve them. Paths are
 * shell-quoted, and relative to `cwd`, when given, if that is shorter.
 */
export declare function nestedMessage(dir: string, n: Nested, cwd?: string): string;
/** `show` keeps only the entries of one filter; anything else shows them all. */
export declare function indexPage(dir: string, entries: IndexEntry[], nested?: Nested, show?: string): string;
export {};
