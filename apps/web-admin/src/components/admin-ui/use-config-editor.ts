// The whole-blob config editor behind Controls, Visits, Reservations and
// Discovery's Map, Families and source floors: the seven pieces of state, the
// mount re-fetch, and the save tail that adopts what the server wrote. A good
// server seed is the config: no second fetch on mount (MESITA-6020).
// MESITA-737: a failed server load blocks Save until the mount re-fetch
// succeeds, and that re-fetch runs only then. Dirty checks, patchers and
// payload shaping stay with each page.

import { useCallback, useEffect, useRef, useState, useTransition } from "react";
import type { ActionResult } from "@/lib/action-result";
import { DROPPED } from "./save-run";

/** What a config page's server component seeds its client with. */
export type ConfigSeed<C> = {
  initialConfig: C;
  initialUpdatedAt: string | null;
  loadError: string | null;
};

type Loaded<C> = ActionResult<{ config: C; updatedAt?: string | null }>;

export function useConfigEditor<C, R extends Loaded<C>>({
  initialConfig,
  initialUpdatedAt = null,
  loadError,
  load,
  onLoaded,
}: {
  initialConfig: C;
  initialUpdatedAt?: string | null;
  loadError: string | null;
  load: () => Promise<R>;
  onLoaded?: (r: Extract<R, { ok: true }>) => void;
}) {
  const [cfg, setCfg] = useState<C>(initialConfig);
  const [saved, setSaved] = useState<C>(initialConfig);
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(loadError);
  const [loadBlocked, setLoadBlocked] = useState(!!loadError);
  // A ref, not state: a page's one Save writes several parts in a row, and
  // each must send the stamp the part before it was answered (MESITA-7452).
  const stamp = useRef<string | null>(initialUpdatedAt);

  useEffect(() => {
    // Only a failed seed re-fetches; while it is blocked, edits wait on it.
    if (!loadError) return;
    let active = true;
    (async () => {
      const r = await load();
      if (!active) return;
      if (!r.ok) {
        setError(r.error);
        return;
      }
      setCfg(r.config);
      setSaved(r.config);
      onLoaded?.(r as Extract<R, { ok: true }>);
      stamp.current = r.updatedAt ?? null;
      setError(null);
      setLoadBlocked(false);
    })();
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- seed once on mount
  }, []);

  /** Answers what the write answered; a failed load never reaches the write. */
  const saveWith = (write: (cfg: C) => Promise<Loaded<C>>) =>
    new Promise<Loaded<C>>((resolve) => {
      if (loadBlocked) return resolve({ ok: false, error: "The live settings did not load." });
      setError(null);
      startTransition(async () => {
        const r = await write(cfg).catch((): Loaded<C> => ({ ok: false, error: DROPPED }));
        if (r.ok) {
          setSaved(r.config);
          setCfg(r.config);
          stamp.current = r.updatedAt ?? null;
        } else {
          setError(r.error);
        }
        resolve(r);
      });
    });

  /** The stamp to save against, as it is now. */
  const readStamp = useCallback(() => stamp.current, []);
  /** Takes what a save of one part stored, and leaves the edits alone. */
  const adopt = (stored: C, updatedAt: string | null) => {
    setSaved(stored);
    stamp.current = updatedAt;
  };

  return { cfg, setCfg, saved, pending, error, loadBlocked, readStamp, adopt, saveWith };
}
