"use client";

// Logs › Refunds (MESITA-7133; its own Payouts page until MESITA-7316). Payouts › Referrals left with the program (MESITA-7269).
// What is ready comes first, with Pay on a row and on several; then every
// other row in the section it stands in. The server says who can be paid, how
// much and what each row allows; nothing here decides it.

import { Landmark } from "lucide-react";
import { useRef, useState, useTransition } from "react";
import { BankIcon } from "@phosphor-icons/react";
import { Button, ConfirmDialog, EmptyState, Notice, SectionCard, Stat } from "@/components/admin-ui";
import { formatCountOf, money } from "@/lib/format";
import { cancelPayout, getPayouts, payRows, type PayoutItem, type PayoutsData, type PayoutSection, type PayoutsPage } from "./actions";
import { LastPress, Rows, type Act } from "./PayoutRows";
import { pressPay, type RowOutcome } from "./press";
import { CLOSED, pickedTotals, SECTION, shortWords } from "./words";

const ORDER: Exclude<PayoutSection, "ready">[] = ["problem", "needs_bank", "clearing", "on_hold", "waiting", "not_recovered", "on_its_way", "paid"];

export function PayoutsClient({ page, initial, loadError }: { page: PayoutsPage; initial: PayoutsData | null; loadError: string | null }) {
  const [data, setData] = useState(initial);
  const [error, setError] = useState(loadError);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [toPay, setToPay] = useState<PayoutItem[] | null>(null);
  const [toCancel, setToCancel] = useState<PayoutItem | null>(null);
  const [outcomes, setOutcomes] = useState<RowOutcome[] | null>(null);
  const [loading, startLoad] = useTransition();
  // One id per row while its answer is unknown (press.ts).
  const ids = useRef(new Map<string, string>());

  const load = async () => {
    const res = await getPayouts(page).catch(() => ({ ok: false as const, error: "no answer" }));
    setPicked(new Set());
    if (res.ok) setData(res.data);
    setError(res.ok ? null : res.error);
  };

  const confirmPay = async () => {
    if (!toPay) return;
    setOutcomes(await pressPay(page, toPay, ids.current, payRows));
    await load();
    setToPay(null);
  };

  const confirmCancel = async () => {
    if (!toCancel?.payout_id) return;
    const res = await cancelPayout(toCancel.payout_id);
    if (!res.ok) throw new Error(res.error);
    await load();
    setToCancel(null);
  };

  const reload = (
    <Button tone="secondary" size="sm" pending={loading} onClick={() => startLoad(load)}>
      Reload
    </Button>
  );
  const last = outcomes ? <LastPress outcomes={outcomes} onClose={() => setOutcomes(null)} /> : null;
  if (error || !data)
    return (
      <>
        {last}
        <Notice>
          <span className="flex flex-col items-start gap-3">
            <span>Couldn&apos;t load the list: {error ?? "no answer"}</span>
            {reload}
          </span>
        </Notice>
      </>
    );

  const closed = data.money.open ? null : CLOSED[data.money.why];
  const balance = data.money.open ? data.money.available_usd_cents : null;
  const short = shortWords(data);
  const act: Act = { closed, pay: setToPay, cancel: setToCancel };
  const ready = data.rows.filter((r) => r.stands === "ready");
  const chosen = ready.filter((r) => picked.has(r.key));
  const onPick = (keys: string[], on: boolean) =>
    setPicked((was) => {
      const next = new Set(was);
      for (const k of keys) if (on) next.add(k);
      else next.delete(k);
      return next;
    });
  const totals = pickedTotals(toPay ?? []);
  const one = toPay?.length === 1 ? toPay[0] : null;

  return (
    <>
      {data.test_mode ? <Notice tone="info">These payments are in Stripe test mode: no real money.</Notice> : null}
      {closed ? <Notice tone="warning">{closed}</Notice> : null}
      {short ? <Notice tone="warning">{short}</Notice> : null}
      {last}
      <SectionCard
        icon={<BankIcon aria-hidden />}
        title="Ready to pay"
        right={
          <>
            {reload}
            {ready.length > 0 ? (
              <Button size="sm" disabled={!!closed || chosen.length === 0} title={closed ?? undefined} onClick={() => setToPay(chosen)}>
                {chosen.length > 0 ? `Pay ${chosen.length} selected` : "Pay selected"}
              </Button>
            ) : null}
          </>
        }
      >
        <div className="mb-4 flex flex-wrap gap-x-10 gap-y-4">
          {data.ready.map((t) => (
            <Stat key={t.currency} label={`Ready in ${t.currency.toUpperCase()}`} value={money(t.cents, t.currency)} hint={formatCountOf(t.people, "person", "people")} />
          ))}
          {data.money.open ? (
            <Stat label="In the Stripe account" value={balance === null ? "Unknown" : money(balance, "usd")} hint={balance === null ? "Stripe did not answer. Reload." : undefined} />
          ) : null}
        </div>
        {ready.length === 0 ? <EmptyState>Nobody is ready to be paid.</EmptyState> : <Rows rows={ready} act={act} picked={picked} onPick={onPick} />}
      </SectionCard>
      {ORDER.map((section) => {
        const rows = data.rows.filter((r) => r.stands === section);
        if (rows.length === 0) return null;
        const more = section === "paid" && data.paid_count > rows.length ? `The last ${rows.length} of ${data.paid_count}` : undefined;
        return (
          <SectionCard icon={<Landmark />} key={section} title={SECTION[section]} subtitle={more}>
            <div>
              <Rows rows={rows} act={act} />
            </div>
          </SectionCard>
        );
      })}
      <ConfirmDialog
        open={toPay !== null}
        title={one ? `Pay ${one.name}?` : `Pay ${formatCountOf(totals.people, "person", "people")}?`}
        body={
          <span className="flex flex-col gap-2">
            {(one ? [money(one.amount_cents, one.currency)] : totals.lines).map((l) => (
              <span key={l} className="text-foreground font-semibold tabular-nums">
                {l}
              </span>
            ))}
            <span>Stripe sends it to their bank account. Once sent, it can&apos;t be taken back.</span>
          </span>
        }
        confirmLabel="Pay"
        onConfirm={confirmPay}
        onCancel={() => setToPay(null)}
      />
      <ConfirmDialog
        open={toCancel !== null}
        danger
        title={toCancel ? `Cancel the payment to ${toCancel.name}?` : ""}
        body="It never arrived. What they are owed stays, and can be paid again."
        confirmLabel="Cancel payment"
        cancelLabel="Keep it"
        onConfirm={confirmCancel}
        onCancel={() => setToCancel(null)}
      />
    </>
  );
}
