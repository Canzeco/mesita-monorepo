"use client";

// Approvals › All places, one place's row (MESITA-5724, Pato 2026-12-04,
// Genesis M "Offers override"): Mesita's two switches, Vouchers and Pay Bill,
// above the owner's own. On = the place may sell; off = Mesita stopped it.
// Each change goes through admin-place-offers-set (MESITA-5557), one switch a
// call, after a confirm; off needs a note. The owner's switches are neither
// shown nor changed here.
//
// Close place and Reopen are ClosePlace.tsx; the statement is PlaceStatement.tsx.

import { useState } from "react";
import { Button, ConfirmDialog, Switch, TextAreaField } from "@/components/admin-ui";
import { formatDateTime } from "@/lib/format";
import { openCommerceAccount, type PlaceOffers, setPlaceOffer } from "./actions";

type OfferSwitch = "vouchers" | "pay";

const NAME: Record<OfferSwitch, string> = { vouchers: "Vouchers", pay: "Pay Bill" };

/** What switching one off stops, as the confirm says it. */
function offStops(which: OfferSwitch, placeName: string): string {
  return which === "vouchers"
    ? `New voucher purchases at ${placeName} are refused. Credit already sold stays honoured.`
    : `New bills at ${placeName} are refused: guests can't start paying there. A bill already open can still be paid.`;
}

/** What switching one back on reopens. */
function onReopens(which: OfferSwitch, placeName: string): string {
  return which === "vouchers"
    ? `${placeName} sells vouchers again, as its owner set them in Payments.`
    : `Guests can pay their bill at ${placeName} again, as its owner set it in Payments.`;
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
function offStampText(offers: PlaceOffers): string {
  const by = offers.by_email ? ` by ${offers.by_email}` : "";
  const at = offers.at ? `, ${formatDateTime(offers.at)}` : "";
  return by || at ? `Off. Last changed${by}${at}` : "Off";
}

/** Why a switch cannot be turned on, or null: a closed place's switches stay
 *  off until it is reopened (the server refuses place_closed). */
function switchBlock(closed: boolean, off: boolean): string | null {
  return closed && off ? "Reopen the place to switch this back on." : null;
}

/**
 * Open a new account (MESITA-7123): shown only when the place's last Commerce
 * account is settled. One confirm saying what the new one starts with, with a
 * required note; the server also checks that Google says the place is open.
 */
export function OpenCommerceAccount({
  placeId,
  placeName,
  last,
  onChanged,
}: {
  placeId: string;
  placeName: string;
  last: number;
  onChanged: (message: string) => Promise<void>;
}) {
  const [asking, setAsking] = useState(false);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const confirm = async () => {
    if (!note.trim()) return setError("Write a note saying why the place gets a new account.");
    setError(null);
    setBusy(true);
    try {
      const r = await openCommerceAccount(placeId, note.trim());
      if (!r.ok) return setError(r.error);
      setAsking(false);
      setNote("");
      await onChanged(`${placeName} has Commerce account ${r.number}. Its owner confirms Stripe and signs again before it sells.`);
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <Button tone="secondary" size="sm" onClick={() => { setError(null); setNote(""); setAsking(true); }}>Open a new account</Button>
      <ConfirmDialog
        open={asking}
        busy={busy}
        error={error}
        title={`Open a new Commerce account for ${placeName}?`}
        body={
          <div className="flex flex-col gap-ds-sm text-ds-subhead">
            <p>{`Commerce account ${last} is settled. The new one starts empty: no accepted terms, no Prepaid capacity and no debt. The owner confirms Stripe and signs again.`}</p>
            <TextAreaField label="Note (why the place gets a new account)" rows={3} maxLength={500} value={note} onChange={setNote} />
          </div>
        }
        confirmLabel="Open a new account"
        onConfirm={confirm}
        onCancel={() => setAsking(false)}
      />
    </>
  );
}

export function PlaceActions({
  placeId,
  placeName,
  offers,
  closed = false,
  onChanged,
}: {
  placeId: string;
  placeName: string;
  offers: PlaceOffers;
  /** MESITA-5906: the place is closed; its switches stay off until Reopen. */
  closed?: boolean;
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
    const block = switchBlock(closed, off);
    return (
      <div className="flex min-w-0 flex-col gap-ds-xs">
        <div className="flex items-center gap-ds-sm">
          <Switch checked={!off} pending={busy} disabled={!!block} label={`${NAME[which]} at ${placeName}`} onCheckedChange={(on) => ask(which, on)} />
          <span className="text-ds-subhead">{NAME[which]}</span>
        </div>
        {off ? (
          <div className="text-ds-muted max-w-[260px] text-ds-caption-1 break-words">
            <div>{offStampText(offers)}</div>
            {offers.note ? <div>{offers.note}</div> : null}
            {block ? <div>{block}</div> : null}
          </div>
        ) : null}
      </div>
    );
  };

  return (
    <>
      <div className="flex flex-col gap-ds-md sm:flex-row sm:gap-ds-2xl">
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
            <div className="flex flex-col gap-ds-sm text-ds-subhead">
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
