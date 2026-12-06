"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { PushLink } from "@/components/consumer/nav/PushLink";
import { Screen } from "@/components/consumer/nav/Screen";
import { ReservationBodySkeleton } from "@/components/consumer/overlay/DetailSkeletons";
import {
  ReservationLoadFailed,
  useReservationById,
} from "@/components/consumer/reservation-detail-fetch";
import { PANEL_CLASS } from "@/components/shared/Panel";
import { CalendarClock, CalendarPlus, Loader2, MapPin, XCircle } from "lucide-react";

import { LocalDialog } from "@/components/consumer/overlay/LocalOverlay";
import {
  buildDateOptions,
  firstOpenDate,
  ReservationDatePicker,
  ReservationPartyPicker,
  ReservationTimePicker,
} from "@/components/consumer/reservation-pickers";
import {
  apiCancelReservation,
  apiUpdateReservation,
} from "@/lib/api/reservations";
import { reservationWhenIn } from "@/lib/reservations-adapter";
import type { ReservationItem } from "@/lib/reservation-types";
import { placeHref } from "@/lib/place-route";
import { href } from "@/lib/routes/href";
import { isOver } from "@/lib/reservation-status";
import { resolveSlot, weeklyHoursFrom } from "@/lib/reservation-slots";
import { useBrowserSupabase } from "@/lib/supabase/browser";
import { toast } from "@/lib/toast";
import {
  ERROR_BOX_CLASS,
  SHEET_TITLE_CLASS,
} from "@/lib/ui-classes";
import { cn, errMsg, guestNoun } from "@/lib/utils";
import { useLocale, useT } from "@/i18n/useT";
import {
  placeDateTime,
  placeInstantIso,
} from "@mesita/place-profile/lib/place-time";

// Action cluster for reservation detail. The two that MOVE the reservation —
// reschedule and cancel — are live: each hits its consumer-* EF, and a
// reschedule sends it back to `booking` because Mesita has to ask the
// place again. `onChanged` lets the detail view refetch so the phase, banner
// and available actions update in place.

const DEFAULT_TIME = "20:00";

// The place's wall clock in its own zone (MESITA-3626) — the pickers speak
// local date + HH:mm, and @mesita/place-profile/lib/place-time owns the
// offsets for the whole app.
function localDate(iso: string | undefined, tz: string | null): string {
  return (iso ? placeDateTime(iso, tz)?.date : "") ?? "";
}

function localTime(iso: string | undefined, tz: string | null): string {
  return (iso ? placeDateTime(iso, tz)?.time : DEFAULT_TIME) ?? DEFAULT_TIME;
}

/** The fields a move sends: only what the guest changed. */
export type RescheduleChanges = {
  reservedAt?: string;
  partySize?: number;
  notes?: string;
};

/**
 * WHAT A MOVE CHANGES. Any change sends the table back to pending and has
 * Mesita call the place again, so a move sends only the fields that differ
 * from the booked row, and nothing changed is null: the button waits.
 */
export function rescheduleChanges(
  booked: { reservedAt: string | undefined; party: number; notes?: string | null },
  picked: { reservedAt: string | null; party: number; notes?: string },
): RescheduleChanges | null {
  const patch: RescheduleChanges = {};
  if (
    picked.reservedAt &&
    Date.parse(picked.reservedAt) !== Date.parse(booked.reservedAt ?? "")
  ) {
    patch.reservedAt = picked.reservedAt;
  }
  if (picked.party !== booked.party) patch.partySize = picked.party;
  if (
    picked.notes !== undefined &&
    picked.notes.trim() !== (booked.notes ?? "").trim()
  ) {
    patch.notes = picked.notes;
  }
  return Object.keys(patch).length > 0 ? patch : null;
}

export function ReservationActions({
  r,
  onChanged,
}: {
  r: ReservationItem;
  onChanged?: () => void;
}) {
  const t = useT();
  const locale = useLocale();
  const supabase = useBrowserSupabase();
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const canReschedule = r.canReschedule ?? false;
  const canCancel = r.canCancel ?? false;

  async function submitCancel() {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await apiCancelReservation(supabase, { reservationId: r.id });
      setConfirmOpen(false);
      toast.success(t("bookings.actions.cancelled"));
      onChanged?.();
    } catch (e) {
      setError(errMsg(e, t("bookings.actions.cancelFailed")));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section
      className={cn(PANEL_CLASS, "divide-border flex flex-col divide-y")}
      data-reservation-actions
    >
      <PushLink
        href={placeHref(r.projectId)}
        className="hover:bg-muted flex items-center justify-between gap-3 px-4 py-3 transition"
      >
        <span className="flex items-center gap-3">
          <span className="bg-muted text-foreground flex h-9 w-9 items-center justify-center rounded-full">
            <MapPin className="h-4 w-4" />
          </span>
          <span className="text-sm font-semibold">View place</span>
        </span>
        <span className="text-muted-foreground text-xs">
          {t("bookings.actions.viewPlaceHint")}
        </span>
      </PushLink>

      {/* BOOK AGAIN (MESITA-5215): a table that is over, cancelled or never
          confirmed opens the place's Reserve page; the page had nothing to do
          but View place. */}
      {isOver(r.state) ? (
        <PushLink
          href={href("placeReserve", { id: r.projectId })}
          className="hover:bg-muted flex items-center justify-between gap-3 px-4 py-3 transition"
          data-book-again
        >
          <span className="flex items-center gap-3">
            <span className="bg-muted text-foreground flex h-9 w-9 items-center justify-center rounded-full">
              <CalendarPlus className="h-4 w-4" />
            </span>
            <span className="text-sm font-semibold">Book again</span>
          </span>
          <span className="text-muted-foreground text-xs">{t("bookings.actions.bookAgainHint")}</span>
        </PushLink>
      ) : null}

      {canReschedule && (
        <PushLink
          href={href("reservationReschedule", { id: r.id })}
          className="hover:bg-muted flex items-center justify-between gap-3 px-4 py-3 text-left transition"
        >
          <span className="flex items-center gap-3">
            <span className="bg-muted text-foreground flex h-9 w-9 items-center justify-center rounded-full">
              <CalendarClock className="h-4 w-4" />
            </span>
            <span className="text-sm font-semibold">Reschedule</span>
          </span>
          <span className="text-muted-foreground text-xs">
            {t("bookings.actions.rescheduleHint")}
          </span>
        </PushLink>
      )}

      {canCancel && (
        <button
          type="button"
          onClick={() => {
            setError(null);
            setConfirmOpen(true);
          }}
          className="hover:bg-muted flex items-center justify-between gap-3 px-4 py-3 text-left transition"
        >
          {/* The same row as View place and Reschedule (MESITA-4115, Pato:
              "cancel reservation and reschedule must have same format"). */}
          <span className="flex items-center gap-3">
            <span className="bg-muted text-foreground flex h-9 w-9 items-center justify-center rounded-full">
              <XCircle className="h-4 w-4" />
            </span>
            <span className="text-sm font-semibold">Cancel reservation</span>
          </span>
          <span className="text-muted-foreground text-xs">
            {t("bookings.actions.cancelHint")}
          </span>
        </button>
      )}

      {/* ── Cancel ─────────────────────────────────────────────────────── */}
      <LocalDialog
        open={confirmOpen}
        onClose={() => (busy ? undefined : setConfirmOpen(false))}
        ariaLabel={t("bookings.actions.cancelLabel")}
      >
        <div className="flex flex-col gap-3 p-5 text-center">
          <span className="bg-muted text-foreground mx-auto flex h-12 w-12 items-center justify-center rounded-full">
            <XCircle className="h-5 w-5" />
          </span>
          <h2 className={SHEET_TITLE_CLASS}>{t("bookings.actions.cancelTitle")}</h2>
          <p className="text-muted-foreground type-body leading-relaxed">
            {t("bookings.actions.cancelBody", { place: r.placeName, when: reservationWhenIn(r, locale) })}
          </p>

          {error && <p className={ERROR_BOX_CLASS}>{error}</p>}

          <div className="mt-1 flex flex-col gap-2">
            <button
              type="button"
              onClick={submitCancel}
              disabled={busy}
              className="bg-foreground inline-flex h-11 w-full items-center justify-center gap-2 rounded-full text-sm font-semibold text-white transition active:scale-[0.99] disabled:opacity-60"
            >
              {busy && <Loader2 className="h-4 w-4 animate-spin" />}
              {busy ? "Cancelling…" : "Yes, cancel it"}
            </button>
            <button
              type="button"
              onClick={() => setConfirmOpen(false)}
              disabled={busy}
              className="border-border bg-card hover:bg-muted inline-flex h-11 w-full items-center justify-center rounded-full border text-sm font-semibold transition disabled:opacity-60"
            >
              Keep it
            </button>
          </div>
        </div>
      </LocalDialog>
    </section>
  );
}

// Move your table, on its own page (MESITA-4113). Same EF as the old sheet.
export function RescheduleForm({ r }: { r: ReservationItem }) {
  const t = useT();
  const locale = useLocale();
  const supabase = useBrowserSupabase();
  const router = useRouter();
  const tz = r.placeTimezone || null;
  const hours = useMemo(() => weeklyHoursFrom(r.placeHours), [r.placeHours]);
  const dateOptions = buildDateOptions(hours, tz);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [dateChoice, setDateChoice] = useState(() =>
    localDate(r.reservedAt, tz),
  );
  const [timeChoice, setTimeChoice] = useState(() =>
    localTime(r.reservedAt, tz),
  );
  const [party, setParty] = useState(r.partySize);
  const date =
    dateOptions.find((d) => d.iso === dateChoice && !d.disabled)?.iso ??
    firstOpenDate(dateOptions);
  const time = resolveSlot(
    date,
    timeChoice,
    hours,
    tz,
    r.reservedAt ? placeDateTime(r.reservedAt, tz) : null,
  );

  // The booked slot and party send nothing: the button waits for a change.
  const changes = rescheduleChanges(
    { reservedAt: r.reservedAt, party: r.partySize },
    { reservedAt: date && time ? placeInstantIso(date, time, tz) : null, party },
  );

  async function submitReschedule() {
    if (busy || !date || !time || !changes) return;
    setBusy(true);
    setError(null);
    try {
      await apiUpdateReservation(supabase, {
        reservationId: r.id,
        ...changes,
      });
      toast.success(t("bookings.reschedule.sent"));
      router.replace(href("reservation", { id: r.id }));
    } catch (e) {
      setError(errMsg(e, t("bookings.reschedule.failed")));
      setBusy(false);
    }
  }

  return (
    <Screen title="Reschedule" scrolls>
      <div className="flex flex-col px-4 py-5">
        <div className="flex items-center gap-3">
          <span className="bg-primary/10 text-primary flex h-12 w-12 shrink-0 items-center justify-center rounded-full">
            <CalendarClock className="h-5 w-5" />
          </span>
          <div className="min-w-0">
            <h2 className={SHEET_TITLE_CLASS}>{t("bookings.reschedule.title")}</h2>
            <p className="text-muted-foreground truncate text-xs">
              {t("bookings.reschedule.now", { place: r.placeName, when: reservationWhenIn(r, locale) })}
            </p>
          </div>
        </div>
        <p className="text-muted-foreground type-body mt-3 leading-snug">
          {t("bookings.reschedule.explain", { place: r.placeName })}
        </p>
        <div className="mt-4 flex flex-col gap-4">
          <ReservationDatePicker
            options={dateOptions}
            value={date}
            onChange={setDateChoice}
          />
          <ReservationTimePicker
            value={time}
            onChange={setTimeChoice}
            date={date}
            hours={hours}
            tz={tz}
          />
          <ReservationPartyPicker value={party} onChange={setParty} />
        </div>
        {error && <p className={cn(ERROR_BOX_CLASS, "mt-4")}>{error}</p>}
        <button
          type="button"
          onClick={submitReschedule}
          disabled={busy || !date || !time || !changes}
          className="bg-primary text-primary-foreground mt-5 inline-flex h-11 w-full items-center justify-center gap-2 rounded-full text-sm font-semibold transition active:scale-[0.99] disabled:opacity-60"
        >
          {busy && <Loader2 className="h-4 w-4 animate-spin" />}
          {busy
            ? "Updating…"
            : !time
              ? "No times left"
              : !changes
                ? "Pick a new time or party"
                : `Ask for ${party} ${guestNoun(party)} at ${time}`}
        </button>
      </div>
    </Screen>
  );
}

// The table is read the way its own page reads it (useReservationById): the
// reservation's silhouette while it loads, and Try again when the read fails.
export function RescheduleRoute({ id }: { id: string }) {
  const t = useT();
  const { state: loaded, retry } = useReservationById(id);

  if (loaded.state === "loading") {
    return (
      <Screen title="Reschedule" scrolls>
        <ReservationBodySkeleton />
      </Screen>
    );
  }
  if (loaded.state === "failed") {
    return (
      <Screen title="Reschedule" scrolls>
        <ReservationLoadFailed onRetry={retry} />
      </Screen>
    );
  }
  if (loaded.state === "missing" || !loaded.r.canReschedule) {
    return (
      <Screen title="Reschedule" scrolls>
        <p className="text-muted-foreground px-4 py-6 text-sm">
          {t("bookings.reschedule.cantMove")}
        </p>
      </Screen>
    );
  }
  return <RescheduleForm r={loaded.r} />;
}
