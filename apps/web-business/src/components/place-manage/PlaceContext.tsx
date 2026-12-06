"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type Dispatch,
  type ReactNode,
  type SetStateAction,
} from "react";
import { mergeReviewFoundFlags } from "@/lib/review-found";
import { guardUnsavedEdits } from "@/lib/unsaved-edits";
import { updatePlace, type AdminPlace, type ProfileRead } from "./actions";
import {
  dirtyDialogNavBody,
  dirtyDialogReenrichBody,
  dirtyDialogTitle,
  dirtySectionLabels,
} from "./dirtySections";
import {
  INITIAL_HISTORY_GUARD,
  guardsPopstate,
  leavesPlaceTo,
  reduceHistoryGuard,
  type HistoryGuardState,
} from "./historyGuard";
import { useRouter } from "next/navigation";
import { ConfirmDialog } from "@/components/ui/manage";
import { attempt } from "@/lib/attempt";
import { useT } from "@/i18n/useT";
import { usePlaceTab } from "@/lib/place-tab";

/** Something that would throw away unsaved edits if it ran right now. */
type GuardedIntent = {
  /** Picks the confirm copy. "leave": an in-app link out of this place. */
  kind: "reenrich" | "back" | "leave";
  /** Runs only after the operator confirms the discard. */
  run: () => void;
};

/**
 * ONE SAVE, and it is genuinely atomic.
 *
 * The page used to carry eight SaveBars — four inside PlaceSection plus Menus,
 * Visits, Orders, Reservations and Enrichment — so "have I saved?" was eight
 * separate questions and the answer to each was an amber dot inside whichever
 * card you last touched. Pato, 2026-08-22: make it one.
 *
 * All-or-nothing was his call over per-box partial success, and the code makes
 * that honest rather than aspirational: PlaceSection and MenusSection both
 * write through the SAME Edge Function (`updatePlace` →
 * admin-web-update-place) with a patch keyed by `id`, and their patch
 * fragments touch disjoint columns. So the whole page's edits merge
 * into ONE object and go over ONE call — one row write, which either lands or
 * does not. There is no compensating-write fiction here and no window where
 * half the page is saved.
 *
 * A section registers what it would write and how to resync when it lands.
 * `getPatch` returns null when that section is clean, so a save only ever sends
 * columns somebody actually edited.
 */
export type PatchResult =
  /** Nothing edited here — contributes no columns. */
  | { kind: "clean" }
  /** These columns, please. */
  | { kind: "patch"; patch: Record<string, unknown> }
  /** The draft cannot be written yet, and this is why. */
  | { kind: "invalid"; error: string };

type SectionSaver = {
  /** What this section would write right now. */
  getPatch: () => PatchResult;
  /** Re-seed this section's local draft from the row the save returned. */
  onSaved: (fresh: AdminPlace) => void;
};

type PlaceContextValue = {
  place: AdminPlace;
  setPlace: Dispatch<SetStateAction<AdminPlace>>;
  /** Vocabulary and resolved Family / Category from the one profile read. */
  profile: ProfileRead;
  setProfile: (profile: ProfileRead) => void;
  /** Any registered section has unsaved drafts. */
  isDirty: boolean;
  setSectionDirty: (section: string, dirty: boolean) => void;
  /** Register a reset callback invoked when the operator discards dirty edits. */
  registerDiscardHandler: (section: string, handler: (() => void) | null) => void;
  requestDiscard: () => void;
  /** Join this section to the page-level save. Pass null to leave. */
  registerSaver: (section: string, saver: SectionSaver | null) => void;
  /** Human labels of every currently-dirty section, in UI order. */
  dirtyLabels: string[];
  /** A page-level save is in flight. */
  savePending: boolean;
  /** The last save's failure, or null. Cleared when a new save starts. */
  saveError: string | null;
  /** True briefly after a save lands, for the confirmation state. */
  saveOk: boolean;
  /** Merge every dirty section into one patch and write it in one call. */
  saveAll: () => void;
  /**
   * Intercept an action that would discard unsaved edits. Returns true when it
   * was intercepted (a confirm dialog is now open) and false when the caller
   * should just proceed.
   */
  guardIntent: (intent: GuardedIntent) => boolean;
};

const PlaceContext = createContext<PlaceContextValue | null>(null);

const HISTORY_MARKER = { __mesitaPlaceDirty: true as const };

let sentinelHref: string | null = null;

function pushSentinel() {
  sentinelHref = window.location.href;
  window.history.pushState(HISTORY_MARKER, "", window.location.href);
}

/** Step back off our sentinel, but only while it is still the entry we are
 *  on: after a navigation away the current entry is someone else's, and a
 *  back() there would undo that navigation (MESITA-6030). The popstate this
 *  fires finds the trap already reset, so the listener lets it through. */
function dropSentinel() {
  const state: unknown = window.history.state;
  const ours =
    typeof state === "object" &&
    state !== null &&
    (state as { __mesitaPlaceDirty?: unknown }).__mesitaPlaceDirty === true &&
    sentinelHref === window.location.href;
  sentinelHref = null;
  if (ours) window.history.back();
}

export function PlaceProvider({
  placeId,
  place,
  setPlace,
  profile,
  setProfile,
  children,
}: {
  placeId: string;
  place: AdminPlace;
  setPlace: Dispatch<SetStateAction<AdminPlace>>;
  profile: ProfileRead;
  setProfile: (profile: ProfileRead) => void;
  children: ReactNode;
}) {
  const t = useT();
  const [dirtyMap, setDirtyMap] = useState<Record<string, boolean>>({});
  const discardHandlers = useRef<Record<string, () => void>>({});
  const savers = useRef<Record<string, SectionSaver>>({});
  const historyRef = useRef<HistoryGuardState>(INITIAL_HISTORY_GUARD);
  const isDirtyRef = useRef(false);
  const [savePending, setSavePending] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saveOk, setSaveOk] = useState(false);

  const setSectionDirty = useCallback((section: string, dirty: boolean) => {
    setDirtyMap((prev) => {
      if (Boolean(prev[section]) === dirty) return prev;
      if (!dirty) {
        const next = { ...prev };
        delete next[section];
        return next;
      }
      return { ...prev, [section]: true };
    });
  }, []);

  const registerDiscardHandler = useCallback(
    (section: string, handler: (() => void) | null) => {
      if (!handler) {
        delete discardHandlers.current[section];
        return;
      }
      discardHandlers.current[section] = handler;
    },
    [],
  );

  const registerSaver = useCallback(
    (section: string, saver: SectionSaver | null) => {
      if (!saver) {
        delete savers.current[section];
        return;
      }
      savers.current[section] = saver;
    },
    [],
  );

  const requestDiscard = useCallback(() => {
    for (const handler of Object.values(discardHandlers.current)) {
      handler();
    }
    setDirtyMap({});
    setSaveError(null);
  }, []);

  // ONE call for the whole page. Object.assign is safe here precisely because
  // the fragments are disjoint — each box owns its own columns — so no section
  // can silently clobber another's edit on the way into the patch.
  const saveAll = useCallback(() => {
    const results = Object.values(savers.current).map((s) => s.getPatch());

    // One invalid draft blocks the whole save. That follows from all-or-
    // nothing rather than fighting it: if a box cannot be written, writing the
    // others would be a partial save wearing a success message.
    const invalid = results.find((r) => r.kind === "invalid");
    if (invalid && invalid.kind === "invalid") {
      setSaveOk(false);
      setSaveError(invalid.error);
      return;
    }

    const fragments = results.flatMap((r) => (r.kind === "patch" ? [r.patch] : []));
    if (fragments.length === 0) return;

    const patch = Object.assign({ id: placeId }, ...fragments) as {
      id: string;
    } & Record<string, unknown>;
    setSaveError(null);
    setSaveOk(false);
    setSavePending(true);
    void (async () => {
      const r = await attempt(updatePlace(patch));
      setSavePending(false);
      if (!r.ok) {
        // Nothing was written, so nothing is re-seeded and every draft stays
        // exactly as the operator left it — the whole point of one call.
        setSaveError(r.error);
        return;
      }
      // Over the row on screen, never instead of it: the save answers the
      // stored row, without the fields only the overview computes (scores).
      const merge = (prev: AdminPlace): AdminPlace => ({
        ...prev,
        ...r.data.place,
        ...mergeReviewFoundFlags(prev, r.data.place),
      });
      const next = merge(place);
      for (const s of Object.values(savers.current)) s.onSaved(next);
      setPlace(merge);
      if (r.data.familyStored) {
        setProfile({ ...profile, familyStored: r.data.familyStored });
      }
      setDirtyMap({});
      setSaveOk(true);
      window.setTimeout(() => setSaveOk(false), 2500);
    })();
  }, [place, placeId, setPlace, profile, setProfile]);

  const isDirty = useMemo(
    () => Object.values(dirtyMap).some(Boolean),
    [dirtyMap],
  );

  const dirtyLabels = useMemo(
    () => dirtySectionLabels(dirtyMap),
    [dirtyMap],
  );

  const [pending, setPending] = useState<GuardedIntent | null>(null);

  const applyHistory = useCallback((event: Parameters<typeof reduceHistoryGuard>[1]) => {
    const { state, effects } = reduceHistoryGuard(historyRef.current, event);
    historyRef.current = state;
    for (const effect of effects) {
      if (effect === "push-sentinel" || effect === "reassert") {
        pushSentinel();
      } else if (effect === "drop-sentinel") {
        dropSentinel();
      }
    }
    return state;
  }, []);

  // Sync history trap to dirty flips (pushState is an external system).
  // DeploymentWatcher never reloads over these drafts (MESITA-3181).
  useEffect(() => {
    if (!isDirty) return;
    return guardUnsavedEdits("profile");
  }, [isDirty]);

  useEffect(() => {
    isDirtyRef.current = isDirty;
    if (isDirty) applyHistory({ type: "dirty-on" });
    else applyHistory({ type: "dirty-off" });
  }, [isDirty, applyHistory]);

  // The tab being left when Back fires: the ref still holds it, since the
  // address's re-render comes after the popstate listeners run.
  const tab = usePlaceTab();
  const tabRef = useRef(tab);
  useEffect(() => {
    tabRef.current = tab;
  }, [tab]);

  useEffect(() => {
    const onPopState = () => {
      // MESITA-6026: Back asks on Profile only. Closing a Monitor row's
      // modal (?open=) or Back between other tabs keeps the mounted draft.
      if (!guardsPopstate(tabRef.current)) return;
      // Prefer the ref so a just-unmounted section's cleanup hasn't raced us
      // into thinking we're clean before the trap can reassert.
      if (!isDirtyRef.current && !historyRef.current.trapping) return;
      const next = applyHistory({ type: "popstate" });
      if (next.dialogOpen) {
        // Stay on this URL (already reasserted). Confirm only discards drafts —
        // navigating away via history.back() races App Router unmount cleanup.
        setPending({
          kind: "back",
          run: () => {
            applyHistory({ type: "cancel-leave" });
          },
        });
      }
    };
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, [applyHistory]);

  const guardIntent = useCallback(
    (intent: GuardedIntent) => {
      if (!isDirty) return false;
      setPending(intent);
      return true;
    },
    [isDirty],
  );

  // MESITA-6026: an in-app link out of this place (Places, Account, another
  // place) unmounts the form and its draft, so while dirty it asks first.
  // Captured on the document, before Next's Link handles the click; a click
  // that opens a new tab or window, or a download, passes untouched.
  const router = useRouter();
  useEffect(() => {
    if (!isDirty) return;
    const onClick = (e: MouseEvent) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const a = e.target instanceof Element ? e.target.closest("a[href]") : null;
      if (!(a instanceof HTMLAnchorElement) || a.hasAttribute("download")) return;
      if (a.target && a.target !== "_self") return;
      const to = leavesPlaceTo(a.href, window.location.origin, placeId);
      if (!to) return;
      e.preventDefault();
      e.stopPropagation();
      setPending({ kind: "leave", run: () => router.push(to) });
    };
    document.addEventListener("click", onClick, true);
    return () => document.removeEventListener("click", onClick, true);
  }, [isDirty, placeId, router]);

  const confirmDiscard = useCallback(() => {
    if (!pending) return;
    const intent = pending;
    setPending(null);
    requestDiscard();
    intent.run();
  }, [pending, requestDiscard]);

  const cancelPending = useCallback(() => {
    if (pending?.kind === "back") {
      applyHistory({ type: "cancel-leave" });
    }
    setPending(null);
  }, [pending, applyHistory]);

  const value = useMemo(
    () => ({
      place,
      setPlace,
      profile,
      setProfile,
      isDirty,
      setSectionDirty,
      registerDiscardHandler,
      requestDiscard,
      registerSaver,
      dirtyLabels,
      savePending,
      saveError,
      saveOk,
      saveAll,
      guardIntent,
    }),
    [
      place,
      setPlace,
      profile,
      setProfile,
      isDirty,
      setSectionDirty,
      registerDiscardHandler,
      requestDiscard,
      registerSaver,
      dirtyLabels,
      savePending,
      saveError,
      saveOk,
      saveAll,
      guardIntent,
    ],
  );

  const title = dirtyDialogTitle(dirtyLabels, t);
  const bodyText =
    pending?.kind === "reenrich"
      ? dirtyDialogReenrichBody(dirtyLabels)
      : dirtyDialogNavBody(dirtyLabels, t);

  return (
    <PlaceContext.Provider value={value}>
      {children}
      <ConfirmDialog
        open={pending != null}
        title={title}
        body={<p>{bodyText}</p>}
        confirmLabel={
          pending?.kind === "reenrich" ? "Discard & re-enrich" : "Discard changes"
        }
        danger
        onConfirm={confirmDiscard}
        onCancel={cancelPending}
      />
    </PlaceContext.Provider>
  );
}

export function usePlaceContext() {
  const ctx = useContext(PlaceContext);
  if (!ctx) {
    throw new Error("usePlaceContext must be used within PlaceProvider");
  }
  return ctx;
}
