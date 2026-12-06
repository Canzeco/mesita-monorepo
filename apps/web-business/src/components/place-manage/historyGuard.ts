/**
 * Pure state machine for the dirty-navigation history trap.
 *
 * Browser Back unmounts the active section first (App Router), which clears
 * dirtyMap via useEffect cleanup — a naive popstate listener then sees
 * isDirty===false and lets the navigation through. The trap must re-assert
 * the URL and open the discard dialog before relying on mounted section state.
 *
 * The sentinel lives only while the editor is dirty: when the edits go away
 * (a save, a discard) the trap drops the entry it pushed, so a save leaves no
 * extra same-URL step in the Back stack (MESITA-6030).
 */

export type HistoryGuardState = {
  /** We pushed a sentinel while dirty. */
  trapping: boolean;
  /** Discard dialog opened from a Back attempt. */
  dialogOpen: boolean;
};

export type HistoryGuardEvent =
  | { type: "dirty-on" }
  | { type: "dirty-off" }
  | { type: "popstate" }
  | { type: "cancel-leave" };

/** "drop-sentinel": step back off the entry the trap pushed. The caller does
 *  it only while that entry is still the current one. */
export type HistoryGuardEffect = "push-sentinel" | "reassert" | "drop-sentinel";

export const INITIAL_HISTORY_GUARD: HistoryGuardState = {
  trapping: false,
  dialogOpen: false,
};

export function reduceHistoryGuard(
  state: HistoryGuardState,
  event: HistoryGuardEvent,
): { state: HistoryGuardState; effects: HistoryGuardEffect[] } {
  switch (event.type) {
    case "dirty-on": {
      if (state.trapping) return { state, effects: [] };
      return {
        state: { ...state, trapping: true },
        effects: ["push-sentinel"],
      };
    }
    case "dirty-off": {
      if (!state.trapping && !state.dialogOpen) {
        return { state, effects: [] };
      }
      // Clean while the Back dialog is open is a section unmounting under the
      // popstate (see above): reset, and leave the reasserted entry alone.
      if (state.dialogOpen) return { state: INITIAL_HISTORY_GUARD, effects: [] };
      return { state: INITIAL_HISTORY_GUARD, effects: ["drop-sentinel"] };
    }
    case "popstate": {
      if (state.trapping) {
        return {
          state: { ...state, dialogOpen: true },
          effects: ["reassert"],
        };
      }
      return { state, effects: [] };
    }
    case "cancel-leave": {
      return {
        state: { ...state, dialogOpen: false },
        effects: [],
      };
    }
    default:
      return { state, effects: [] };
  }
}

/**
 * Back (popstate) asks about unsaved profile edits on Profile only
 * (MESITA-6026). Every other tab's own history steps, such as closing a
 * Monitor row's `?open=` modal, pass: the draft stays in the mounted form.
 */
export function guardsPopstate(tab: string | null): boolean {
  return tab === "profile";
}

/**
 * The in-app address a link click leaves this place for, or null when the
 * click stays (MESITA-6026). Leaving the place unmounts the profile form and
 * its draft with it, so such a click asks first; a tab of the same place
 * keeps the draft. Another origin is a full load, which `beforeunload` asks
 * about already.
 */
export function leavesPlaceTo(href: string, origin: string, placeId: string): string | null {
  let url: URL;
  try {
    url = new URL(href, origin);
  } catch {
    return null;
  }
  if (url.origin !== origin) return null;
  const base = `/places/${encodeURIComponent(placeId)}`;
  if (url.pathname === base || url.pathname.startsWith(`${base}/`)) return null;
  return `${url.pathname}${url.search}${url.hash}`;
}
