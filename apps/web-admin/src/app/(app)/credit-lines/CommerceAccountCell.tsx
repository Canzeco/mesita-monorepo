"use client";

// Credit lines › All places, a place's Commerce account (MESITA-7124): what it
// is, what it owes once it ended, and staff's Terminate, behind a confirm that
// reads the amount from the server, needs a note, and cannot be undone. The
// server refuses amount_changed when the amount moved since it was read.

import { useState } from "react";
import { Button, ConfirmDialog, Spinner, TextAreaField } from "@/components/admin-ui";
import { formatShortDate, money } from "@/lib/format";
import { previewCommerceEnd, terminateCommerce, type AdminCreditPlace, type CommerceAccountStatus, type CommerceEnd } from "./actions";
import { OpenCommerceAccount } from "./PlaceActions";

const STATUS: Record<Exclude<CommerceAccountStatus, "open">, string> = {
  payment_due: "Payment due",
  in_collection: "In collection",
  clearing: "Payment clearing",
  settled: "Settled",
};

/** What the server waits for before an account can end. */
const WAITS: Record<string, string> = {
  purchase_in_flight: "A guest is paying for a voucher right now. Try again in a few minutes.",
  bill_in_flight: "A guest is paying a bill right now. Try again in a few minutes.",
  bid_in_flight: "A bid's card is being charged right now. Try again in a few minutes.",
};

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

export function CommerceAccountCell({
  place,
  canTerminate,
  onChanged,
}: {
  place: AdminCreditPlace;
  canTerminate: boolean;
  onChanged: (message: string) => Promise<void>;
}) {
  const account = place.commerce_account;
  if (!account) return null;
  const placeName = place.place_name || place.place_id;
  if (account.status === "open") {
    return canTerminate ? <TerminateCommerce placeId={place.place_id} placeName={placeName} onChanged={onChanged} /> : null;
  }
  return (
    <div className="flex flex-col items-start gap-2">
      <div className="text-muted-foreground max-w-[260px] text-xs">
        <div className="text-foreground font-semibold">{`Commerce account ${account.number}: ${STATUS[account.status]}`}</div>
        {account.terminated_at ? <div>{`Ended ${formatShortDate(account.terminated_at)}`}</div> : null}
        {account.owed_cents != null ? (
          <div>{`${account.status === "settled" ? "Owed" : "Owes"} ${money(account.owed_cents, account.owed_currency ?? place.currency)}`}</div>
        ) : null}
      </div>
      {account.status === "settled" ? (
        <OpenCommerceAccount placeId={place.place_id} placeName={placeName} last={account.number} onChanged={onChanged} />
      ) : null}
    </div>
  );
}

function TerminateCommerce({ placeId, placeName, onChanged }: { placeId: string; placeName: string; onChanged: (message: string) => Promise<void> }) {
  const [asking, setAsking] = useState(false);
  const [end, setEnd] = useState<CommerceEnd | null>(null);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const read = async () => {
    const r = await previewCommerceEnd(placeId);
    if (!r.ok) return setError(r.error);
    setEnd(r.account);
    if (r.account.in_flight) setError(WAITS[r.account.in_flight] ?? "Money is moving at this place. Try again in a few minutes.");
  };
  const open = () => {
    setError(null);
    setNote("");
    setEnd(null);
    setAsking(true);
    void read();
  };
  const confirm = async () => {
    if (!end) return;
    if (!note.trim()) return setError("Write a note saying why Mesita ends the account.");
    setError(null);
    setBusy(true);
    try {
      const r = await terminateCommerce(placeId, end.commerce_account_id, end.owed_cents, note.trim());
      if (!r.ok) {
        if (r.code === "amount_changed") await read();
        return setError(r.code === "amount_changed" ? "The amount changed while you read it. Check the new one." : (r.code && WAITS[r.code]) || r.error);
      }
      setAsking(false);
      await onChanged(`${placeName}'s Commerce account ended. It owes ${money(end.owed_cents, end.currency)}.`);
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <Button tone="ghost" size="sm" className="md:-ml-3" onClick={open}>Terminate</Button>
      <ConfirmDialog
        open={asking}
        busy={busy}
        error={error}
        danger
        title={`End ${placeName}'s Commerce account?`}
        body={
          <div className="flex flex-col gap-2 text-sm">
            <p>The place stops selling and taking payments in Mesita at once, and its guests&apos; credit locks. Its owner and guests are told. This can&apos;t be undone.</p>
            {end ? (
              <>
                <p className="font-semibold">{`${placeName} will owe ${money(end.owed_cents, end.currency)}.`}</p>
                <p>
                  {[
                    `${plural(end.guests, "guest holds", "guests hold")} credit`,
                    end.gifts > 0 ? `${plural(end.gifts, "open gift goes", "open gifts go")} back to the sender` : null,
                    end.bids > 0 ? `${plural(end.bids, "live bid leaves", "live bids leave")} this place` : null,
                  ].filter(Boolean).join(", ")}.
                </p>
              </>
            ) : error ? null : <Spinner label="Reading what it owes" />}
            <TextAreaField label="Note (why Mesita ends the account)" rows={3} maxLength={500} value={note} onChange={setNote} />
          </div>
        }
        confirmLabel="End the account"
        onConfirm={confirm}
        onCancel={() => setAsking(false)}
      />
    </>
  );
}
