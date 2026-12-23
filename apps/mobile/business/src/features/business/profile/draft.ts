import { draftStore } from "../drafts";
import type { Form } from "./model";

// The Profile draft, kept while the owner moves between menu pages (the web
// keeps its editor mounted under the shell): one per place, gone on save or
// Discard.

const store = draftStore<{ form: Form; saved: Form }>();

export const setDraft = store.set;
/** The draft now, outside render: an upload that ends later edits the latest. */
export const getDraft = store.get;
/** The places holding a draft now. */
export const draftIds = store.ids;
export const useDraft = store.use;
