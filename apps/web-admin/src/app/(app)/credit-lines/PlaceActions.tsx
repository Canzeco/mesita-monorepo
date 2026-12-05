"use client";

// Credit lines › All places, one place's row (MESITA-5724, Pato 2026-12-04,
// Genesis M "Offers override"): Mesita's two switches, Vouchers and Pay Bill,
// above the owner's own. On = the place may sell; off = Mesita stopped it.
// Each change goes through admin-place-offers-set (MESITA-5557), one switch a
// call, after a confirm; off needs a note. The owner's switches are neither
// shown nor changed here.

import { useState } from "react";
import { ConfirmDialog, Switch, TextAreaField } from "@/components/admin-ui";
import { formatDateTime } from "@/lib/format";
import { setPlaceOffer, type PlaceOffers } from "./actions";

export type OfferSwitch = "vouchers" | "pay";

const NAME: Record<OfferSwitch, string> = { vouchers: "Vouchers", pay: "Pay Bill" };

/** What switching one off stops, as the confirm says it. */
export function offStops(which: OfferSwitch, placeName: string): string {
  return which === "vouchers"
    ? `New voucher purchases at ${placeName} are refused. Credit already sold stays honoured.`
    : `New bills at ${placeName} are refused: guests can't start paying there. A bill already open can still be paid.`;
}

/** What switching one back on reopens. */
export function onReopens(which: OfferSwitch, placeName: string): string {
  return which === "vouchers"
    ? `${placeName} sells vouchers again, as its owner set them in Offers.`
    : `Guests can pay their bill at ${placeName} again, as its owner set it in Offers.`;
}

/**
 * Why this change cannot be sent yet, or null. Switching off needs a note
 * saying why: the server refuses one without (note_required), and this says
 * so before the click reaches it. Switching back on needs none.
 */
export function offerNoteRefusal(off: boolean, note: string): string | null {
  if (!off || note.trim()) return null;
  return "Write a note saying why this is switched off.";
}

/**
 * The note one call sends. Off: the note written. On: the note in force when
 * the other switch stays off, so its reason survives (the server keeps one
 * stamp, who, when and note, for the place's last write to either switch).
 */
export function offerNote(which: OfferSwitch, off: boolean, written: string, offers: PlaceOffers): string | null {
  if (off) return written.trim() || null;
  const otherOff = which === "vouchers" ? offers.pay_off : offers.vouchers_off;
  return otherOff ? offers.note : null;
}

/**
 * "Off. Last changed by pato@mesita.app, Dec 4, 2026, 3:10 PM". The place keeps one
 * stamp for both switches, so it names the last change to either, not who turned this one off.
 */
export function offStampText(offers: PlaceOffers): string {
  const by = offers.by_email ? ` by ${offers.by_email}` : "";
  const at = offers.at ? `, ${formatDateTime(offers.at)}` : "";
  return by || at ? `Off. Last changed${by}${at}` : "Off";
}

export function PlaceActions({
  placeId,
  placeName,
  offers,
  onChanged,
}: {
  placeId: string;
  placeName: string;
  offers: PlaceOffers;
  onChanged: (message: string) => Promise<void>;
}) {
  const [asking, setAsking] = useState<{ which: OfferSwitch; off: boolean } | null>(null);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const ask = (which: OfferSwitch, on: boolean) => {
    setError(null);
    setNote("");
    setAsking({ which, off: !on });
  };

  const confirm = async () => {
    if (!asking) return;
    const refusal = offerNoteRefusal(asking.off, note);
    if (refusal) return setError(refusal);
    setError(null);
    setBusy(true);
    try {
      const r = await setPlaceOffer(placeId, asking.which, asking.off, offerNote(asking.which, asking.off, note, offers));
      if (!r.ok) return setError(r.error);
      const word = `${NAME[asking.which]} ${asking.off ? "switched off" : "back on"} at ${placeName}.`;
      setAsking(null);
      setNote("");
      await onChanged(word);
    } finally {
      setBusy(false);
    }
  };

  const one = (which: OfferSwitch) => {
    const off = which === "vouchers" ? offers.vouchers_off : offers.pay_off;
    return (
      <div className="flex min-w-0 flex-col gap-1">
        <div className="flex items-center gap-2">
          <Switch checked={!off} pending={busy} label={`${NAME[which]} at ${placeName}`} onCheckedChange={(on) => ask(which, on)} />
          <span className="text-sm">{NAME[which]}</span>
        </div>
        {off ? (
          <div className="text-muted-foreground max-w-[260px] text-xs break-words">
            <div>{offStampText(offers)}</div>
            {offers.note ? <div>{offers.note}</div> : null}
          </div>
        ) : null}
      </div>
    );
  };

  return (
    <>
      <div className="flex flex-col gap-3 sm:flex-row sm:gap-6">
        {one("vouchers")}
        {one("pay")}
      </div>
      <ConfirmDialog
        open={asking !== null}
        busy={busy}
        error={error}
        danger={asking?.off ?? false}
        title={asking ? `${asking.off ? "Switch off" : "Switch back on"} ${NAME[asking.which]} at ${placeName}?` : ""}
        body={
          asking ? (
            <div className="flex flex-col gap-2 text-sm">
              <p>{asking.off ? offStops(asking.which, placeName) : onReopens(asking.which, placeName)}</p>
              {asking.off ? (
                <TextAreaField label="Note (why Mesita switches it off)" rows={3} maxLength={500} value={note} onChange={setNote} />
              ) : null}
            </div>
          ) : null
        }
        confirmLabel={asking?.off ? "Switch off" : "Switch on"}
        onConfirm={confirm}
        onCancel={() => setAsking(null)}
      />
    </>
  );
}
