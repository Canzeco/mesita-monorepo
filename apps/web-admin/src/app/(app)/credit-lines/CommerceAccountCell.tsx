"use client";

// Approvals › All places, a place's Commerce account (MESITA-7124): what it
// is, what it owes once it ended, and staff's Terminate, behind a confirm that
// reads the amount from the server, needs a note, and cannot be undone. The
// server refuses amount_changed when the amount moved since it was read.
// Once it ended, the payment of its debt (MESITA-7128): how it stands at
// Stripe, and Record a transfer for one that came by bank.

import { useState } from "react";
import { Button, ConfirmDialog, Spinner, TextAreaField, TextField } from "@/components/admin-ui";
import { formatShortDate, formatUtcDay, money } from "@/lib/format";
import { toCents } from "../payments/pricing-rules";
import { previewCommerceEnd, recordDebtTransfer, terminateCommerce, type AdminCreditPlace, type CommerceAccountStatus, type CommerceEnd, type DebtPayment } from "./actions";
import { OpenCommerceAccount } from "./PlaceActions";

const STATUS: Record<Exclude<CommerceAccountStatus, "open">, string> = {
  payment_due: "Payment due",
  in_collection: "In collection",
  clearing: "Payment clearing",
  settled: "Settled",
};

const PAID_BY: Record<DebtPayment["paid_by"], string> = { owner: "the owner", guarantor: "the guarantor", transfer: "bank transfer" };

const REVIEW: Record<NonNullable<DebtPayment["review_reason"]>, string> = {
  amount_mismatch: "Stripe charged another amount than this debt. Refund it in Stripe.",
  debt_rose: "The debt grew while it was being paid, so it doesn't cover it. Refund it in Stripe.",
  not_owed: "The debt was already paid. Refund this one in Stripe.",
  part_refunded: "Part of it was refunded, so the debt isn't covered. Refund the rest in Stripe.",
};

/** A payment as lines: what it is, then what staff must know. */
function paymentLines(p: DebtPayment, currency: string): string[] {
  const total = money(p.total_cents, currency);
  const by = PAID_BY[p.paid_by];
  const day = p.available_on ? formatUtcDay(p.available_on) : null;
  const first: Record<DebtPayment["status"], string> = {
    open: `A card payment of ${total} is open at Stripe`,
    clearing: `${total} paid by ${by}${day ? `, arrives ${day}` : ""}`,
    settled: `${total} paid by ${by}${p.reference ? `, ${p.reference}` : ""}`,
    needs_review: `${total} paid by ${by}, to review`,
    refunded: `${total} paid by ${by} was refunded`,
    disputed: `${total} paid by ${by} is disputed${p.dispute_status === "lost" ? ", and lost" : ""}`,
  };
  return [
    first[p.status],
    p.review_reason ? REVIEW[p.review_reason] : null,
    p.fee_cents > 0 && p.status !== "open" ? `${money(p.fee_cents, currency)} of it for Stripe's fee` : null,
    p.settled_cents != null && p.settled_currency
      ? `Stripe paid ${money(p.settled_cents - (p.stripe_fee_cents ?? 0), p.settled_currency)} after ${money(p.stripe_fee_cents ?? 0, p.settled_currency)} of fee`
      : null,
    p.short_cents && p.settled_currency ? `${money(p.short_cents, p.settled_currency)} short of the debt` : null,
    p.dispute_status === "watch" ? "The bank asked about it" : null,
    p.note,
  ].filter((l): l is string => l !== null);
}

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
    <div className="order-last flex w-full flex-col items-start gap-ds-sm md:order-none md:w-auto">
      <div className="text-ds-muted text-ds-caption-1 md:max-w-[260px]">
        <div className="text-ds-ink font-semibold">{`Commerce account ${account.number}: ${account.not_recovered_at ? "Not recovered" : STATUS[account.status]}`}</div>
        {account.terminated_at ? <div>{`Ended ${formatShortDate(account.terminated_at)}`}</div> : null}
        {account.owed_cents != null ? (
          <div>{`${account.status === "settled" ? "Owed" : "Owes"} ${money(account.owed_cents, account.owed_currency ?? place.currency)}`}</div>
        ) : null}
        {account.debt_payment ? paymentLines(account.debt_payment, account.owed_currency ?? place.currency).map((line) => <div key={line}>{line}</div>) : null}
      </div>
      {canTerminate && account.id && (account.status === "payment_due" || account.status === "in_collection") && account.debt_payment?.status !== "needs_review" ? (
        <RecordTransfer placeId={place.place_id} placeName={placeName} accountId={account.id} owedCents={account.owed_cents ?? 0} currency={account.owed_currency ?? place.currency} onChanged={onChanged} />
      ) : null}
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
      <Button tone="ghost" size="sm" className="md:-ml-ds-md" onClick={open}>Terminate</Button>
      <ConfirmDialog
        open={asking}
        busy={busy}
        error={error}
        danger
        title={`End ${placeName}'s Commerce account?`}
        body={
          <div className="flex flex-col gap-ds-sm text-ds-subhead">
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

/** The place paid by bank transfer, and staff saw it arrive. */
function RecordTransfer({
  placeId,
  placeName,
  accountId,
  owedCents,
  currency,
  onChanged,
}: {
  placeId: string;
  placeName: string;
  accountId: string;
  owedCents: number;
  currency: string;
  onChanged: (message: string) => Promise<void>;
}) {
  const [asking, setAsking] = useState(false);
  const [amount, setAmount] = useState("");
  const [reference, setReference] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const owed = money(owedCents, currency);

  const open = () => {
    setAmount("");
    setReference("");
    setNote("");
    setError(null);
    setAsking(true);
  };
  const confirm = async () => {
    const cents = toCents(amount);
    if (cents === null) return setError("Write the amount that arrived.");
    if (!reference.trim()) return setError("Write the transfer's reference.");
    if (!note.trim()) return setError("Write a note saying where you saw the money.");
    setError(null);
    setBusy(true);
    try {
      const r = await recordDebtTransfer(placeId, accountId, cents, reference.trim(), note.trim());
      if (!r.ok) return setError(r.code === "amount_mismatch" ? "That is not what the place owes now. Only the whole debt can be recorded." : r.error);
      setAsking(false);
      await onChanged(`${placeName}'s transfer is recorded. Its Commerce account is settled.`);
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <Button tone="ghost" size="sm" className="-ml-ds-md" onClick={open}>Record a transfer</Button>
      <ConfirmDialog
        open={asking}
        busy={busy}
        error={error}
        title={`Record ${placeName}'s transfer?`}
        body={
          <div className="flex flex-col gap-ds-md text-ds-subhead">
            <p>{`Only when you saw ${owed} in Mesita's bank account. The debt is settled at once. This can't be undone.`}</p>
            <TextField label="Amount that arrived" inputMode="decimal" autoComplete="off" value={amount} onChange={setAmount} />
            <TextField label="Transfer reference" autoComplete="off" maxLength={200} value={reference} onChange={setReference} />
            <TextAreaField label="Note (where you saw it)" rows={2} maxLength={500} value={note} onChange={setNote} />
          </div>
        }
        confirmLabel="Record it"
        onConfirm={confirm}
        onCancel={() => setAsking(false)}
      />
    </>
  );
}
