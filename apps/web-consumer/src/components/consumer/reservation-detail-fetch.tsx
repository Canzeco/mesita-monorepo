"use client";

import { useCallback, useEffect, useState } from "react";
import { CalendarX, RotateCw } from "lucide-react";

import { ReservationDetailBody } from "@/components/consumer/ReservationDetailBody";
import { ReservationDetailModalShell } from "@/components/consumer/ReservationDetailModalShell";
import { EmptyState } from "@/components/shared/EmptyState";
import { ReservationBodySkeleton } from "@/components/consumer/overlay/DetailSkeletons";
import { apiListReservations } from "@/lib/api/reservations";
import type { ReservationItem } from "@/lib/reservation-types";
import { toReservationItem } from "@/lib/reservations-adapter";
import { useBrowserSupabase } from "@/lib/supabase/browser";
import { useReservationEvents } from "@/lib/use-live-reservations";
import { isAwaitingPlace, usePollWhile } from "@/lib/use-poll-while";
import { SHEET_TITLE_CLASS } from "@/lib/ui-classes";
import { useT } from "@/i18n/useT";

type State =
  | { state: "loading" }
  | { state: "found"; r: ReservationItem }
  | { state: "missing" }
  | { state: "failed" };

// consumer-reservations-list has no get-by-id, so the detail surface pulls
// the caller's full list once (scope "all") and finds the row. N is small — a
// single account rarely holds more than a handful of bookings.
export function useReservationById(id: string): {
  state: State;
  reload: () => void;
  retry: () => void;
} {
  const supabase = useBrowserSupabase();
  const [state, setState] = useState<State>({ state: "loading" });
  // Bumped by the detail actions (cancel / reschedule) so the reservation's phase,
  // banner and available actions re-derive from the server, not from guesses.
  const [nonce, setNonce] = useState(0);
  const reload = useCallback(() => setNonce((n) => n + 1), []);
  // Try again after a failed first read: the bones, then the answer.
  const retry = useCallback(() => {
    setState({ state: "loading" });
    reload();
  }, [reload]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const { reservations } = await apiListReservations(supabase, {
          scope: "all",
          limit: 200,
        });
        const match = reservations.find((row) => row.id === id);
        if (!cancelled) {
          setState(
            match
              ? { state: "found", r: toReservationItem(match) }
              : { state: "missing" },
          );
        }
      } catch {
        // A failed re-read (poll or reload) keeps the row already on screen;
        // only a first read that fails has nothing to show.
        if (!cancelled) {
          setState((s) =>
            s.state === "found" && s.r.id === id ? s : { state: "failed" },
          );
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [supabase, id, nonce]);

  // Live (MESITA-5800): this reservation changed on the server, or the
  // channel was away, so read it again now. The poll below stays the
  // fallback when no channel is open.
  useReservationEvents((event) => {
    if (event.resync || event.id === id.toLowerCase()) reload();
  });

  // While the place hasn't answered, read again every 10 s (MESITA-3619).
  usePollWhile(state.state === "found" && isAwaitingPlace(state.r.state), reload);

  return { state, reload, retry };
}

function ReservationNotFound() {
  const t = useT();
  return (
    <div className="flex min-h-full flex-col items-center justify-center gap-4 px-6 py-16 text-center">
      <span className="bg-muted text-muted-foreground flex h-16 w-16 items-center justify-center rounded-2xl">
        <CalendarX className="h-7 w-7" strokeWidth={2} />
      </span>
      <div className="flex flex-col items-center gap-1.5">
        <h2 className={SHEET_TITLE_CLASS}>{t("bookings.detail.notFoundTitle")}</h2>
        <p className="text-muted-foreground max-w-xs text-sm leading-snug">
          {t("bookings.detail.notFoundLine")}
        </p>
      </div>
    </div>
  );
}

// The read failed: nothing is known about the reservation, so never "not found".
export function ReservationLoadFailed({ onRetry }: { onRetry: () => void }) {
  const t = useT();
  return (
    <EmptyState
      icon={RotateCw}
      title={t("bookings.detail.loadFailed")}
      description={t("bookings.list.checkConnection")}
      action={{ label: "Try again", onClick: onRetry }}
      className="min-h-full"
    />
  );
}

// Body for the hard-nav /reservation/[id] page — the page supplies its
// own header around this.
// WHILE THE ROW LOADS, THE RESERVATION'S SILHOUETTE (Pato, MESITA-2701: "the
// placeholders must be similar to the page you are loading, like the
// sizes"): the same ReservationBodySkeleton the route's loading.tsx draws,
// so the route's placeholder hands straight over to this one and then to
// the body. It was a centred spinner between the two.
export function ReservationDetailFetcher({ id }: { id: string }) {
  const { state, reload, retry } = useReservationById(id);
  if (state.state === "loading") {
    return <ReservationBodySkeleton />;
  }
  if (state.state === "failed") return <ReservationLoadFailed onRetry={retry} />;
  if (state.state === "missing") return <ReservationNotFound />;
  return <ReservationDetailBody r={state.r} onChanged={reload} />;
}

// Intercepted soft-nav modal: owns the slide-over shell so the place name is
// available for the share action once the row resolves. While it loads the
// name is null and the share square waits, as it does in the segment's
// loading.tsx (ReservationSlideOverSkeleton), so the two are one frame.
export function ReservationDetailModalClient({ id }: { id: string }) {
  const t = useT();
  const { state, reload, retry } = useReservationById(id);
  const placeName =
    state.state === "found"
      ? state.r.placeName
      : state.state === "missing" || state.state === "failed"
        ? t("bookings.detail.yourReservation")
        : null;
  return (
    <ReservationDetailModalShell placeName={placeName}>
      {state.state === "loading" ? (
        <ReservationBodySkeleton />
      ) : state.state === "failed" ? (
        <ReservationLoadFailed onRetry={retry} />
      ) : state.state === "missing" ? (
        <ReservationNotFound />
      ) : (
        <ReservationDetailBody r={state.r} onChanged={reload} />
      )}
    </ReservationDetailModalShell>
  );
}
