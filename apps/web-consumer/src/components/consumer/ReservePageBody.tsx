"use client";

import { Panel } from "@/components/shared/Panel";
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { ChevronRight } from "lucide-react";

import { useRouter } from "next/navigation";
import {
  ReservationForm,
  type ReservationFormPlace,
} from "@/components/consumer/place-detail/ReservationForm";
import {
  apiListReservations,
  type EFReservationRow,
} from "@/lib/api/reservations";
import { href } from "@/lib/routes/href";
import { goBack } from "@/lib/navigate";
import { toReservationItem } from "@/lib/reservations-adapter";
import { whenLine } from "@/lib/reservation-when";
import { reservationStatus } from "@/lib/reservation-status";
import { STATUS_BOX_CLASS, STATUS_TONE_CLASS } from "@/lib/ticket-status";
import { useBrowserSupabase } from "@/lib/supabase/browser";
import { isAwaitingPlace, usePollWhile } from "@/lib/use-poll-while";
import { cn } from "@/lib/utils";
import { useLocale, useT } from "@/i18n/useT";

/** The reservation's one status box, word and colour from the catalog
 *  (MESITA-5580): the box its row wears on Tickets. */
function StatusPill({ row }: { row: EFReservationRow }) {
  const status = reservationStatus(row);
  return (
    <span className={cn("shrink-0", STATUS_BOX_CLASS, STATUS_TONE_CLASS[status.tone])} data-ticket-status={status.tone}>
      {status.label}
    </span>
  );
}

function ReservationRow({ row, tz }: { row: EFReservationRow; tz: string | null }) {
  const t = useT();
  const locale = useLocale();
  const name = [row.guest_first_name, row.guest_last_name]
    .map((s) => (s ?? "").trim())
    .filter(Boolean)
    .join(" ");
  const notes = row.notes?.trim();
  const detail = [
    name,
    row.reference_code ? t("bookings.reserve.ref", { code: row.reference_code }) : "",
    notes ? `"${notes}"` : "",
  ]
    .filter(Boolean)
    .join(" · ");
  return (
    <Link
      href={href("reservation", { id: row.id })}
      className="border-border hover:bg-muted/50 flex items-center gap-3 border-t px-4 py-3 transition"
    >
      <div className="min-w-0 flex-1">
        <p className="text-base font-semibold">
          {whenLine(row.reserved_at, tz, locale)} ·{" "}
          {t("bookings.list.people", { count: row.party_size })}
        </p>
        {detail && (
          <p className="text-muted-foreground text-base truncate">{detail}</p>
        )}
      </div>
      <StatusPill row={row} />
      <ChevronRight className="text-muted-foreground h-4 w-4 shrink-0" />
    </Link>
  );
}

/**
 * THE RESERVE PAGE (MESITA-3609): back + place name, "Reserve a table", the
 * guest's upcoming tables at this place (only when there are any), then the
 * form the Reserve sheet used to hold.
 */
export function ReservePageBody({ place }: { place: ReservationFormPlace }) {
  const t = useT();
  const supabase = useBrowserSupabase();
  const [mine, setMine] = useState<EFReservationRow[]>([]);
  const [checking, setChecking] = useState(true);
  const [reads, setReads] = useState(0);

  // Back and Done slide the page away to the place under it (the screen
  // slide, MESITA-3644; it slid in over a blank card before).
  const router = useRouter();
  const onBack = () => goBack(router);

  // The guest's live tables HERE. `upcoming` is exactly "active" server-side:
  // consumer-reservations-list filters to state pending|confirmed AND
  // reserved_at >= now - 4h. Re-read after every booking (`reads`).
  useEffect(() => {
    let cancelled = false;
    apiListReservations(supabase, { scope: "upcoming", limit: 100 })
      // place.id is place_profiles.id == places.id, the id the list EF
      // stitches onto each row via attachPlaces.
      .then(({ reservations }) =>
        reservations.filter((r) => r.place?.id === place.id),
      )
      // Fail OPEN: a flaky list read must not block someone from booking. A
      // failed re-read keeps the tables already known.
      .catch(() => null)
      .then((rows) => {
        if (cancelled) return;
        if (rows) setMine(rows);
        setChecking(false);
      });
    return () => {
      cancelled = true;
    };
  }, [place.id, reads, supabase]);

  // While any table here is still Booking, read again every 10 s; stop once
  // none is (MESITA-3619).
  const reread = useCallback(() => setReads((n) => n + 1), []);
  usePollWhile(
    mine.some((r) => isAwaitingPlace(toReservationItem(r).state)),
    reread,
  );

  return (
    <div className="bg-background relative flex flex-1 flex-col overflow-hidden">
      {/* No page header bar (MESITA-4259 D1): Back, the place and the steps
          share the form's one top box. */}
      <div className="flex min-h-0 flex-1 flex-col">

        <ReservationForm
          place={place}
          existing={mine[0] ?? null}
          checking={checking}
          onBooked={reread}
          onDone={onBack}
          onExit={onBack}
          intro={
            mine.length > 0 ? (
              <Panel title={t("bookings.reserve.yoursHere")}>
                <div className="mt-3">
                  {mine.map((row) => (
                    <ReservationRow key={row.id} row={row} tz={place.timezone || null} />
                  ))}
                </div>
              </Panel>
            ) : null
          }
        />
      </div>
    </div>
  );
}
