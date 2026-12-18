"use client";

// The Reservations switch (MESITA-2786/2787), General's Reservations card.
// It saves the moment it flips, as the operator's answer, so a later Enrich
// cannot reopen or close bookings (reservationsPatch). No "Mesita" prefix
// (MESITA-3588: the booking is between the guest and the place). Under it the
// Reservations phone (MESITA-3601, Pato: "You can add another phone number for
// Reservations, not necessarily the one in Google"): the number the
// Reservationist dials, reservation_target, else Google's phone; Use Google's
// number clears it. The server stores it as E.164 and repeats the rule.
//
// MESITA-6301 (Pato's design review, 2026-12-07): General's one card pattern
// (SettingsRows). The state is said once: the word On or Off with one grey
// line under it, beside the switch; no chip, no coloured tiles. The phone is
// a value with Change; its field opens only on that tap, with Save and Cancel.
//
// MESITA-6552 (Pato, 2026-12-09: "i don't like the place box"): the Place
// card is gone and its Visibility row closes this card, now "Reservations
// and visibility": a status box, green while guests see the place, amber when
// Mesita hid it.
//
// MESITA-6693 (Pato, 2026-12-11: "visibility on its own box"): the card is
// "Reservations" again and Visibility sits in a card of its own under it.

import { useState } from "react";
import { usePlaceContext } from "@/components/place-manage/PlaceContext";
import { StatusBox } from "@/components/place-manage/VoucherBadge";
import { updatePlace } from "@/components/place-manage/actions";
import { reservationsPatch } from "@/components/place-manage/sections/action-patches";
import { ROW_ACTION_CLASS, SettingsCard, SettingsRow } from "@/components/place-manage/SettingsRows";
import { Switch } from "@/components/ui/config";
import { INPUT_BASE } from "@/components/ui/manage";
import { useT } from "@/i18n/useT";
import { ERROR_BOX_CLASS } from "@/lib/ui-classes";
import { cn } from "@/lib/utils";
import { attempt } from "@/lib/attempt";

export function ReservationsPanel() {
  const t = useT();
  const { place, setPlace } = usePlaceContext();
  const [pending, setPending] = useState<"switch" | "phone" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState("");
  const on = place.reservations_enabled === true;
  const own = (place.reservation_target ?? "").trim();
  const google = (place.phone ?? "").trim();
  const number = own || google;
  const listed = place.listed !== false;

  async function save(which: "switch" | "phone", patch: Parameters<typeof updatePlace>[0]) {
    setPending(which);
    setError(null);
    const r = await attempt(updatePlace(patch));
    setPending(null);
    if (!r.ok) return setError(r.error);
    setPlace((prev) => ({ ...prev, ...r.data.place }));
    if (which === "phone") {
      setDraft("");
      setEditing(false);
    }
  }

  const savePhone = () => {
    if (draft.trim() && pending === null) void save("phone", { id: place.id, reservation_target: draft });
  };

  return (
    <>
      <SettingsCard title={t("general.label.reservations")}>
        <SettingsRow
          label={t("general.label.tableRequests")}
          data-place-state="reservations"
          action={<Switch on={on} pending={pending !== null} onClick={() => void save("switch", reservationsPatch(place))} label={t("general.label.reservations2", { state: on ? "on" : "off" })} />}
        >
          <p className="font-medium" aria-live="polite">
            {pending === "switch" ? t("general.label.saving") : on ? t("general.label.on") : t("general.label.off")}
          </p>
          <p className="text-muted-foreground mt-0.5">{on ? t("general.reservationsAbout") : t("general.reservationsOffAbout")}</p>
        </SettingsRow>
        <SettingsRow
          label={t("general.label.bookingPhone")}
          data-place-state="reservation_target"
          action={
            editing ? null : (
              <button type="button" className={ROW_ACTION_CLASS} disabled={pending !== null} onClick={() => setEditing(true)}>
                {number ? t("general.label.change") : t("general.label.add")}
              </button>
            )
          }
        >
          {editing ? (
            <div className="flex flex-col gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <input
                  value={draft}
                  onChange={(e) => setDraft(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") savePhone();
                    if (e.key === "Escape") setEditing(false);
                  }}
                  // The field opens on the owner's own tap: take the focus.
                  ref={(el) => el?.focus()}
                  inputMode="tel"
                  autoComplete="off"
                  placeholder={t("general.label.newNumberWithCountryCode")}
                  aria-label={t("general.label.bookingPhone")}
                  // 16 px on a phone, so iOS does not zoom into the field.
                  className={cn(INPUT_BASE, "h-10 min-w-0 flex-1 px-3 text-base tabular-nums sm:max-w-72 sm:text-sm")}
                />
                <button type="button" className={cn(ROW_ACTION_CLASS, "border-action-business bg-action-business text-action-business-foreground hover:bg-action-business/90")} disabled={!draft.trim() || pending !== null} onClick={savePhone}>
                  {pending === "phone" ? t("general.label.saving") : t("general.label.save")}
                </button>
                <button
                  type="button"
                  className={ROW_ACTION_CLASS}
                  disabled={pending !== null}
                  onClick={() => {
                    setEditing(false);
                    setDraft("");
                  }}
                >
                  {t("common.label.cancel")}
                </button>
              </div>
              {own ? (
                <button
                  type="button"
                  className="text-muted-foreground hover:text-foreground w-fit text-sm underline underline-offset-4 disabled:opacity-50"
                  disabled={pending !== null}
                  onClick={() => void save("phone", { id: place.id, reservation_target: null })}
                >
                  {t("general.label.useGooglesNumber")}{google ? ` (${google})` : ""}
                </button>
              ) : null}
            </div>
          ) : (
            <>
              <p className={cn("font-medium tabular-nums", !number && "text-muted-foreground")}>{number || t("general.label.none")}</p>
              <p className="text-muted-foreground mt-0.5">
                {t("general.phoneAbout")} {own ? t("general.phoneOwn") : google ? t("general.phoneGoogle") : t("general.phoneNone")}
              </p>
            </>
          )}
        </SettingsRow>
      </SettingsCard>
      <SettingsCard title={t("general.label.visibility")}>
        <SettingsRow label={t("general.label.onMesita")} data-place-state="listed">
          <StatusBox label={listed ? t("general.visible") : t("general.hidden")} color={listed ? "green" : "amber"} dot />
        </SettingsRow>
      </SettingsCard>
      {error ? (
        <p role="alert" className={ERROR_BOX_CLASS}>
          {error}
        </p>
      ) : null}
    </>
  );
}
