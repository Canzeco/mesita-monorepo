"use client";

// Discovery: ONE page (MESITA-2327). Numbers first (MESITA-4694, Pato:
// "make it cleaner … simpler"); anything longer is a question in the page's
// FAQs (MESITA-7414). Four boxes, in render order (page.tsx):
//
//   Feeds               one row of eleven numbers per list → `params.feeds` (MESITA-7432)
//   Map                 pins, marks and reload timing → four `map` keys
//   Search bars         the guest bar and the Business bar
//   Social              Home › Social's length and order → `social`
//   (How ranking works is the FAQs' first questions, MESITA-5280.)
//
// The page's one Save (MESITA-7452) writes each changed box in turn, and each
// sends only its own slices (BOX_SLICES, pinned by actions.test.ts), so two
// boxes can never overwrite each other. Every write carries the stamp this
// page last saw (`DiscoverySaveScope`), so a stale page is refused with
// "Config changed, reload" instead of overwriting a newer save (H-3).
//
// This file is what every box shares. Each box is its own file (MESITA-7020):
// FeedsBox, MapDisplayBox, SearchbarsBox, SocialDiscoveryBox; Settings ›
// Memo's are in memo-config/MemoBoxes.tsx.

import { createContext, useContext, useEffect, useState } from "react";
import { Notice, usePageSave } from "@/components/admin-ui";
import { useConfigEditor, type ConfigSeed } from "@/components/admin-ui/use-config-editor";
import { getDiscoveryConfig, updateDiscoveryConfig } from "./actions";
import { type DiscoveryConfig, type DiscoverySlice, laySlices } from "./catalog";

export const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** What each box writes (actions.ts `DiscoverySlice`). Exported so
 *  actions.test.ts proves exactly these sets cannot reach each other. */
export const BOX_SLICES = {
  searchbars: ["nameDeep", "nameLocations", "nameIdle", "nameAdmin"],
  feeds: ["feeds"],
  map: ["map"],
  social: ["social"],
  // Settings › Memo (memo-config/MemoBoxes.tsx, MESITA-7173).
  memoVoice: ["memoVoice"],
  memoSearch: ["memoSearch"],
} as const satisfies Record<string, readonly DiscoverySlice[]>;

// ── The page's stamp (H-3) ────────────────────────────────────────────────
//
// The `updatedAt` this page last saw, shared by every box: a box's write sends
// it and a successful write or load moves it, so one Save over several boxes
// never conflicts with itself, while a save from another tab makes the server
// answer "Config changed, reload". A write also hands the stored blob to every
// other box (MESITA-6015): each lays its own slices over it, so no box holds
// another's old numbers.

type Saved = (from: symbol, config: DiscoveryConfig) => void;

type Stamp = {
  get: () => string | null;
  set: (updatedAt: string | null) => void;
  /** The page's one mount reload (MESITA-6000): every box's editor asks, the
   *  first ask reads the config and the rest share its answer. */
  load: typeof getDiscoveryConfig;
  /** Tell every box what a box's write stored. */
  publish: Saved;
  /** Hear every box's write; the answer stops listening. */
  subscribe: (listener: Saved) => () => void;
};
const PageStamp = createContext<Stamp | null>(null);

export function DiscoverySaveScope({
  initialUpdatedAt,
  children,
}: {
  initialUpdatedAt: string | null;
  children: React.ReactNode;
}) {
  const [stamp] = useState<Stamp>(() => {
    let seen = initialUpdatedAt;
    let loading: ReturnType<typeof getDiscoveryConfig> | null = null;
    const listeners = new Set<Saved>();
    return {
      get: () => seen,
      set: (updatedAt) => {
        seen = updatedAt;
      },
      load: () => (loading ??= getDiscoveryConfig()),
      publish: (from, config) => {
        for (const listener of listeners) listener(from, config);
      },
      subscribe: (listener) => {
        listeners.add(listener);
        return () => {
          listeners.delete(listener);
        };
      },
    };
  });
  return <PageStamp.Provider value={stamp}>{children}</PageStamp.Provider>;
}

/** One box over the discovery config, under the page's one Save. `changed`
 *  compares the box's own slices; `off` is while the page saves or when the
 *  live numbers did not load. */
export function useDiscoveryBox(
  name: string,
  seed: ConfigSeed<DiscoveryConfig>,
  slices: readonly DiscoverySlice[],
  changed: (cfg: DiscoveryConfig, saved: DiscoveryConfig) => boolean,
) {
  const stamp = useContext(PageStamp);
  const [self] = useState(() => Symbol("discovery-box"));
  const { cfg, setCfg, saved, pending, error, loadBlocked, readStamp, saveWith } = useConfigEditor({
    ...seed,
    load: stamp ? stamp.load : getDiscoveryConfig,
    onLoaded: (r) => {
      stamp?.set(r.updatedAt);
    },
  });
  // Another box was written: take what it stored, keep this box's own slices
  // as edited.
  useEffect(() => {
    if (!stamp) return;
    return stamp.subscribe((from, stored) => {
      if (from !== self) setCfg((c) => laySlices(stored, c, slices));
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- one listener per box
  }, [stamp, self]);

  const saving = usePageSave(name, {
    dirty: changed(cfg, saved),
    blocked: loadBlocked,
    save: () =>
      saveWith(async (c) => {
        const r = await updateDiscoveryConfig(c, [...slices], stamp ? stamp.get() : readStamp(), saved);
        if (r.ok) {
          stamp?.set(r.updatedAt);
          stamp?.publish(self, r.config);
        }
        return r;
      }),
    discard: () => setCfg((c) => laySlices(c, saved, slices)),
  });
  return { cfg, setCfg, off: saving || pending || loadBlocked, loadError: loadBlocked ? error : null };
}

/** The live numbers did not load: the box shows the defaults and is off (MESITA-737). */
export function LoadNotice({ error }: { error: string | null }) {
  return error ? (
    <Notice tone="error" className="mb-ds-lg">
      The live numbers did not load: {error}
      <span className="block font-normal">The numbers shown are the defaults and cannot be saved. Reload to read the live ones.</span>
    </Notice>
  ) : null;
}

export function Group({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-ds-md">
      <p className="text-ds-muted text-ds-eyebrow uppercase font-semibold">{title}</p>
      {children}
    </div>
  );
}
