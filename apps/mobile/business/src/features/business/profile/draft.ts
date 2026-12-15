import { useSyncExternalStore } from "react";

import type { Form } from "./model";

// The Profile draft, kept while the owner moves between menu pages (the web
// keeps its editor mounted under the shell): one per place, gone on save or
// Discard.

type Draft = { form: Form; saved: Form };
const drafts = new Map<string, Draft>();
const listeners = new Set<() => void>();

function emit() {
  for (const l of listeners) l();
}

export function setDraft(placeId: string, draft: Draft | null) {
  if (draft) drafts.set(placeId, draft);
  else drafts.delete(placeId);
  emit();
}

/** The draft now, outside render: an upload that ends later edits the latest. */
export function getDraft(placeId: string): Draft | null {
  return drafts.get(placeId) ?? null;
}

/** The places holding a draft now. */
export function draftIds(): string[] {
  return [...drafts.keys()];
}

export function useDraft(placeId: string): Draft | null {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => drafts.get(placeId) ?? null,
    () => null,
  );
}
