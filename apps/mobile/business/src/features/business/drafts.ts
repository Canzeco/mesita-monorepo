import { useSyncExternalStore } from "react";

// ONE PAGE'S DRAFTS, one per place, kept while the owner moves between menu
// pages: Profile's (profile/draft.ts) and Rewards' (rewards/draft.ts).
// profile/leave.ts asks before a leave that drops one.

export function draftStore<T>() {
  const drafts = new Map<string, T>();
  const listeners = new Set<() => void>();
  return {
    set(placeId: string, draft: T | null): void {
      if (draft) drafts.set(placeId, draft);
      else drafts.delete(placeId);
      for (const l of listeners) l();
    },
    get: (placeId: string): T | null => drafts.get(placeId) ?? null,
    ids: (): string[] => [...drafts.keys()],
    use: function useStoredDraft(placeId: string): T | null {
      return useSyncExternalStore(
        (l) => {
          listeners.add(l);
          return () => listeners.delete(l);
        },
        () => drafts.get(placeId) ?? null,
        () => null,
      );
    },
  };
}
