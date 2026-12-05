"use client";

// The Reservations switch (MESITA-2786/2787; its own page since MESITA-3600).
// It saves the moment it flips, as the operator's answer, so a later Enrich
// cannot reopen or close bookings (reservationsPatch). No "Mesita" prefix
// (MESITA-3588: the booking is between the guest and the place). Under it the
// Reservations phone (MESITA-3601, Pato: "You can add another phone number for
// Reservations, not necessarily the one in Google"): the number the
// Reservationist dials, reservation_target, else Google's phone; Use Google's
// number clears it. The server stores it as E.164 and repeats the rule.
//
// Design pass (MESITA-5805): the state is said in words beside the title, an
// On chip in status green with a dot or an Off chip in grey, so the switch is
// never the only sign; the phone's field and Save take their own line under
// the text, full width on a phone, so nothing scrolls sideways at 375 px.

import { useState } from "react";
import { CalendarCheckIcon, PhoneIcon } from "@phosphor-icons/react/dist/ssr";
import { usePlaceContext } from "@/components/place-manage/PlaceContext";
import { updatePlace } from "@/components/place-manage/actions";
import { reservationsPatch } from "@/components/place-manage/sections/action-patches";
import { Card } from "@/components/shell/Page";
import { Switch } from "@/components/ui/config";
import { INPUT_BASE } from "@/components/ui/manage";
import { useT } from "@/i18n/useT";
import { ERROR_BOX_CLASS, FOCUS_RING_CLASS } from "@/lib/ui-classes";
import { cn } from "@/lib/utils";
import { attempt } from "@/lib/attempt";

const QUIET = cn(
  "border-border hover:bg-muted inline-flex h-10 shrink-0 items-center justify-center rounded-full border px-4 text-sm font-semibold transition-colors disabled:opacity-40",
  FOCUS_RING_CLASS,
);

const ROW = "flex gap-4 px-5 py-4 text-sm sm:px-6";

/** The row's mark: tinted in status green while the thing it names works. */
function Mark({ on, children }: { on: boolean; children: React.ReactNode }) {
  return (
    <span
      className={cn(
        "grid size-10 shrink-0 place-items-center rounded-xl",
        on ? "bg-status-green text-status-green-foreground" : "bg-muted text-muted-foreground",
      )}
    >
      {children}
    </span>
  );
}

/** On or Off in words, so the switch is never the only sign of the state. */
function StateChip({ on, saving }: { on: boolean; saving: boolean }) {
  return (
    <span
      aria-live="polite"
      className={cn(
        "inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-xs leading-none font-semibold whitespace-nowrap",
        on ? "bg-status-green text-status-green-foreground" : "bg-status-grey text-status-grey-foreground",
      )}
    >
      {on ? <span aria-hidden className="size-1.5 rounded-full bg-current" /> : null}
      {saving ? "Saving…" : on ? "On" : "Off"}
    </span>
  );
}

export function ReservationsPanel() {
  const t = useT();
  const { place, setPlace } = usePlaceContext();
  const [pending, setPending] = useState<"switch" | "phone" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const on = place.reservations_enabled === true;
  const own = (place.reservation_target ?? "").trim();
  const google = (place.phone ?? "").trim();
  const number = own || google;

  async function save(which: "switch" | "phone", patch: Parameters<typeof updatePlace>[0]) {
    setPending(which);
    setError(null);
    const r = await attempt(updatePlace(patch));
    setPending(null);
    if (!r.ok) return setError(r.error);
    setPlace((prev) => ({ ...prev, ...r.data.place }));
    if (which === "phone") setDraft("");
  }

  return (
    <>
      <Card className="flex flex-col p-0 sm:p-0">
        <ul className="divide-border divide-y">
          <li className={cn(ROW, "items-center")} data-place-state="reservations">
            <Mark on={on}>
              <CalendarCheckIcon size={22} weight={on ? "fill" : "regular"} aria-hidden />
            </Mark>
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="font-semibold">Reservations</h2>
                <StateChip on={on} saving={pending === "switch"} />
              </div>
              <p className="text-muted-foreground mt-0.5">{on ? t("general.reservationsAbout") : t("general.reservationsOffAbout")}</p>
            </div>
            <Switch on={on} pending={pending !== null} onClick={() => void save("switch", reservationsPatch(place))} label={`Reservations: ${on ? "on" : "off"}`} />
          </li>
          <li className={cn(ROW, "items-start")} data-place-state="reservation_target">
            <Mark on={!!number}>
              <PhoneIcon size={22} weight={number ? "fill" : "regular"} aria-hidden />
            </Mark>
            <div className="flex min-w-0 flex-1 flex-col gap-3">
              <div>
                <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
                  <p className="font-semibold">Reservations phone</p>
                  <p className={cn("font-semibold tabular-nums", !number && "text-muted-foreground")}>{number || "None"}</p>
                </div>
                <p className="text-muted-foreground mt-0.5">
                  {t("general.phoneAbout")} {own ? t("general.phoneOwn") : google ? t("general.phoneGoogle") : t("general.phoneNone")}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <input
                  value={draft}
                  onChange={(e) => setDraft(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && draft.trim() && pending === null) void save("phone", { id: place.id, reservation_target: draft });
                  }}
                  inputMode="tel"
                  autoComplete="off"
                  placeholder="+52 81 8378 2164"
                  aria-label="Reservations phone"
                  // 16 px on a phone, so iOS does not zoom into the field.
                  className={cn(INPUT_BASE, "h-10 min-w-0 flex-1 px-3 text-base tabular-nums sm:max-w-56 sm:text-sm")}
                />
                <button type="button" className={QUIET} disabled={!draft.trim() || pending !== null} onClick={() => void save("phone", { id: place.id, reservation_target: draft })}>
                  {pending === "phone" ? "Saving…" : "Save"}
                </button>
                {own ? (
                  <button type="button" className={QUIET} disabled={pending !== null} onClick={() => void save("phone", { id: place.id, reservation_target: null })}>
                    Use Google&apos;s number
                  </button>
                ) : null}
              </div>
            </div>
          </li>
        </ul>
      </Card>
      {error ? (
        <p role="alert" className={ERROR_BOX_CLASS}>
          {error}
        </p>
      ) : null}
    </>
  );
}
