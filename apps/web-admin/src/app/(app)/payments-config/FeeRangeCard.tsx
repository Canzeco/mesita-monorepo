"use client";

// Admin › Offers › Mesita's fee (MESITA-5409). Three percents on the
// cashback_defaults row: the lowest and highest fee a new credit line
// discloses, and the fee today. A place pays today's fee clamped to the range
// of its newest signed credit line; a place with only a carried-over line
// pays 5 %. The fee is on each voucher's price, never on the bonus. Changes
// inside a signed range need 30 days' notice to the places (the terms say so).
// MESITA-6016: a save carries the `fee_stamp` this page read; when another
// admin saved the fee since, the server answers 409 and nothing is written.

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { PercentIcon } from "@phosphor-icons/react";
import { Button, ConfirmDialog, Notice, SectionCard, TextField } from "@/components/admin-ui";
import { saveFeeRange, type FeeRange } from "./actions";

const toPct = (bps: number) => (bps / 100).toFixed(2);

/** A percent as typed ("2", "2.5", "2.50", "2.5 %") in basis points, or null.
 *  Only plain digits with at most two decimals are a fee: a blank field is
 *  not 0 %, and "1e1" is not 10 % (MESITA-6005). */
export const toBps = (s: string): number | null => {
  const t = s.replace("%", "").trim();
  if (!/^\d+(\.\d{1,2})?$/.test(t)) return null;
  return Math.round(Number(t) * 100);
};

/** The same rule as the server's: 0 ≤ min ≤ current ≤ max ≤ 20 %. */
export function feeRangeError(min: number | null, fee: number | null, max: number | null): string | null {
  if (min === null || fee === null || max === null) return "Write each as a percent, like 2.00";
  if (min < 0 || max > 2000 || min > fee || fee > max) return "Current must be between min and max; max ≤ 20%";
  return null;
}

export function FeeRangeCard({ initial, stamp: initialStamp }: { initial: FeeRange | null; stamp: string | null }) {
  const [saved, setSaved] = useState(initial);
  const [stamp, setStamp] = useState<string | null>(initialStamp);
  const [min, setMin] = useState(initial ? toPct(initial.min_bps) : "");
  const [fee, setFee] = useState(initial ? toPct(initial.fee_bps) : "");
  const [max, setMax] = useState(initial ? toPct(initial.max_bps) : "");
  const [asking, setAsking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const [pending, start] = useTransition();
  const router = useRouter();

  const next = { min_bps: toBps(min), fee_bps: toBps(fee), max_bps: toBps(max) };
  const invalid = feeRangeError(next.min_bps, next.fee_bps, next.max_bps);
  const dirty = !!saved && (next.min_bps !== saved.min_bps || next.fee_bps !== saved.fee_bps || next.max_bps !== saved.max_bps);

  const save = () =>
    start(async () => {
      if (invalid || next.min_bps === null || next.fee_bps === null || next.max_bps === null) return;
      setError(null);
      const r = await saveFeeRange({ min_bps: next.min_bps, fee_bps: next.fee_bps, max_bps: next.max_bps }, stamp);
      if (!r.ok) return setError(r.error);
      setSaved(r.fee_range);
      setStamp(r.fee_stamp);
      setAsking(false);
      setDone(true);
      // The Vouchers card prints the fee too: re-read the page so it shows the new one.
      router.refresh();
    });

  return (
    <SectionCard
      icon={<PercentIcon aria-hidden />}
      title="Mesita's fee"
      subtitle="A percent of each voucher's price, never the bonus. A new credit line states the range; a place pays today's fee kept inside its newest signed line's range (5% with only a carried-over line)."
    >
      {!saved ? (
        <Notice tone="warning" className="mt-4">{"The server didn't send the fee range yet. It reads 5%."}</Notice>
      ) : (
        <>
          <div className="mt-4 grid gap-4 sm:grid-cols-3">
            <TextField label="Lowest (%)" inputMode="decimal" value={min} onChange={(v) => { setMin(v); setDone(false); }} />
            <TextField label="Today (%)" inputMode="decimal" value={fee} onChange={(v) => { setFee(v); setDone(false); }} />
            <TextField label="Highest (%)" inputMode="decimal" value={max} onChange={(v) => { setMax(v); setDone(false); }} />
          </div>
          {dirty && invalid ? <p className="text-destructive mt-2 text-sm">{invalid}</p> : null}
          {done ? <p className="text-muted-foreground mt-2 text-sm">Saved.</p> : null}
          <div className="mt-4 flex justify-end">
            <Button disabled={!dirty || !!invalid} pending={pending} onClick={() => { setError(null); setAsking(true); }}>
              Save fee
            </Button>
          </div>
        </>
      )}
      <ConfirmDialog
        open={asking}
        busy={pending}
        error={error}
        title="Change Mesita's fee?"
        body={
          <p className="text-sm">
            {next.min_bps !== null && next.fee_bps !== null && next.max_bps !== null
              ? `Range ${toPct(next.min_bps)}%–${toPct(next.max_bps)}%, ${toPct(next.fee_bps)}% today. New credit lines state this range. Places with a signed line pay ${toPct(next.fee_bps)}% kept inside their own line's range; the terms promise 30 days' notice for a change inside it.`
              : "Write each as a percent, like 2.00"}
          </p>
        }
        confirmLabel="Save fee"
        onConfirm={save}
        onCancel={() => setAsking(false)}
      />
    </SectionCard>
  );
}
