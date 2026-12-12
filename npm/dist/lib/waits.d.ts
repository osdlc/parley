import { type ParleyDoc } from './compose.js';
import { type Answers, type Question, type Verdict } from './doc.js';
export interface Waits {
    on: 'agent' | 'reviewer' | 'finished';
    verdict: Verdict;
    /** Sends the agent has not answered. */
    unreplied: number;
    answered: number;
    /** Questions in the document. */
    questions: number;
    /** Agent replies the reviewer has not seen, counted as the page counts them. */
    unread: number;
    /** An agent's `answers --wait` or `--notify` runs for the document. */
    listening: boolean;
    /** The state as one phrase. */
    detail: string;
}
export declare function waitsOn(doc: ParleyDoc, read: Answers, listening: boolean): Waits;
/**
 * Agent replies new to the reviewer: in comment threads the page shows (`shown`, every one when
 * not given) and in the threads of the document's questions.
 */
export declare function unreadReplies(a: Answers, qs: Question[], shown?: (node: string) => boolean): number;
