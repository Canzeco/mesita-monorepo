"use client";

// Reservations Config — the Reservationist's operating limits.
//
// The FAQs render here, last, so the Give up sentence follows a save without
// a reload (MESITA-5641).
//
// MINIMAL PAGE (Pato, 2026-08-21: "make this much simpler by far … simple and
// clean UI minimalist few words"; 2026-10-10, MESITA-2122: "remove stupid
// stuff"). TWO boxes: Testing, and Retries (the retry protocol's two numbers,
// MESITA-5563). Needs attention moved to Logs (MESITA-4293: no logs on a
// Configurations page). No Calls card, no fleet strip, no workflow diagram.
//
// STOP RENDERING, NEVER STOP CARRYING: `limits` (kill switch + daily caps)
// and `reminder` have no controls — the Edge Functions still read them at
// their seeds — and save spreads the whole object so they survive a write.
//
// WHOLE-BLOB save; `dirty` gates on loadError so a failed read can never
// overwrite the live singleton (MESITA-737).

import { useMemo } from "react";
import { FaqCard, Notice } from "@/components/admin-ui";
import { SaveRow } from "@/components/admin-ui/config";
import { useConfigEditor } from "@/components/admin-ui/use-config-editor";
import { getReservationsConfig, updateReservationsConfig } from "./actions";
import {
  type ReservationsConfig,
  retryInvalid,
  testNumberInvalid,
} from "./catalog";
import { reservationsFaqs } from "./faqs";
import { RetriesCard } from "./RetriesCard";
import { TestingCard } from "./TestingCard";

export function ReservationsConfigClient({
  initialConfig,
  initialUpdatedAt,
  loadError,
  children,
}: {
  initialConfig: ReservationsConfig;
  /** The row's stamp at load: the save sends it back (MESITA-5979). */
  initialUpdatedAt: string | null;
  loadError: string | null;
  /** Call cost, a server card that streams in between Save and the FAQs. */
  children?: React.ReactNode;
}) {
  const {
    cfg,
    setCfg,
    saved,
    setOk,
    pending,
    error,
    loadBlocked,
    ok,
    updatedAt,
    saveWith,
  } = useConfigEditor({
    initialConfig,
    initialUpdatedAt,
    loadError,
    load: getReservationsConfig,
  });

  const testInvalid = testNumberInvalid(cfg.testCall);
  // A retry number the save EF would refuse holds Save; its field says why
  // (MESITA-5641).
  const blocked = testInvalid || retryInvalid(cfg.retry);

  const dirty = useMemo(
    () => JSON.stringify(cfg) !== JSON.stringify(saved),
    [cfg, saved],
  );

  const patch = (next: Partial<ReservationsConfig>) => {
    setCfg((c) => ({ ...c, ...next }));
    setOk(false);
  };

  const save = () => {
    if (blocked) return;
    saveWith(async (c) => {
      const payload: ReservationsConfig = {
        ...c,
        testCall: { ...c.testCall, number: c.testCall.number.trim() },
      };
      return updateReservationsConfig(payload, updatedAt);
    });
  };

  return (
    <div className="flex flex-col gap-4">
      <TestingCard
        cfg={cfg}
        live={loadBlocked ? null : saved}
        pending={pending}
        testInvalid={testInvalid}
        patch={patch}
      />
      <RetriesCard cfg={cfg} pending={pending} patch={patch} />
      <SaveRow
        pending={pending}
        dirty={dirty && !blocked}
        ok={ok}
        onClick={save}
        loadError={
          loadBlocked ? (error ?? "Failed to load Reservations config") : null
        }
      />
      {/* The column's gap spaces it; a margin of its own doubled the gap. */}
      {error && <Notice>{error}</Notice>}
      {children}
      {/* The Give up sentence states the number as saved, not as typed. */}
      <FaqCard
        items={reservationsFaqs(
          loadBlocked ? null : saved.retry.expireBeforeMinutes,
        )}
      />
    </div>
  );
}
