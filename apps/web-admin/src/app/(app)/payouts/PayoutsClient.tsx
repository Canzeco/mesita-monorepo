"use client";

// Payouts › Referrals and Payouts › Refunds (MESITA-7133): one page for both.
// What is ready comes first, with Pay on a row and on several; then every
// other row in the section it stands in. The server says who can be paid, how
// much and what each row allows; nothing here decides it.

import { Fragment, useRef, useState, useTransition } from "react";
import { BankIcon } from "@phosphor-icons/react";
import {
  Button,
  Chip,
  Checkbox,
  ConfirmDialog,
  EmptyState,
  Notice,
  SectionCard,
  Stat,
  Table,
  TBody,
  Td,
  Th,
  THead,
  Tr,
} from "@/components/admin-ui";
import { formatCountOf, formatShortDate, money } from "@/lib/format";
import { cancelPayout, getPayouts, payRows, type PayoutItem, type PayoutsData, type PayoutSection, type PayoutsPage } from "./actions";
import { pressPay, type RowOutcome } from "./press";
import { CLOSED, outcomeWords, pickedTotals, rowNote, SECTION, shortWords } from "./words";

const ORDER: Exclude<PayoutSection, "ready">[] = ["problem", "needs_bank", "clearing", "on_hold", "waiting", "not_recovered", "on_its_way", "paid"];

type Act = {
  /** Why Pay is off, or null. */
  closed: string | null;
  pay: (rows: PayoutItem[]) => void;
  cancel: (row: PayoutItem) => void;
};

const Who = ({ r }: { r: PayoutItem }) => (
  <>
    <span className="font-medium break-words">{r.name}</span>
    {r.code ? <span className="text-muted-foreground type-label ml-2 whitespace-nowrap">#{r.code}</span> : null}
  </>
);

function Actions({ r, act }: { r: PayoutItem; act: Act }) {
  if (r.can.length === 0) return null;
  return (
    <span className="flex flex-wrap gap-2 sm:flex-nowrap sm:justify-end">
      {r.can.includes("cancel") ? (
        <Button tone="danger-ghost" size="sm" disabled={!!act.closed} title={act.closed ?? undefined} onClick={() => act.cancel(r)} aria-label={`Cancel the payment to ${r.name}`}>
          Cancel
        </Button>
      ) : null}
      {r.can.includes("pay") ? (
        <Button
          tone={r.stands === "ready" ? "primary" : "secondary"}
          size="sm"
          disabled={!!act.closed}
          title={act.closed ?? undefined}
          onClick={() => act.pay([r])}
          aria-label={`${r.stands === "ready" ? "Pay" : "Try again to pay"} ${r.name}`}
        >
          {r.stands === "ready" ? "Pay" : "Try again"}
        </Button>
      ) : null}
    </span>
  );
}

/** The rows under each ended Commerce account; a referral list is one group. */
function groupsOf(rows: PayoutItem[]): { key: string; title: string | null; rows: PayoutItem[] }[] {
  const groups = new Map<string, { key: string; title: string | null; rows: PayoutItem[] }>();
  for (const r of rows) {
    const key = r.account?.id ?? "";
    const title = r.account ? `${r.account.place_name} · account ${r.account.number} · ended ${formatShortDate(r.account.ended_at)}` : null;
    const group = groups.get(key) ?? { key, title, rows: [] };
    group.rows.push(r);
    groups.set(key, group);
  }
  return [...groups.values()];
}

function Rows({ rows, act, picked, onPick }: { rows: PayoutItem[]; act: Act; picked?: Set<string>; onPick?: (keys: string[], on: boolean) => void }) {
  const groups = groupsOf(rows);
  const note = rows.some((r) => rowNote(r) !== "");
  const pick = picked && onPick;
  const off = !!act.closed;
  const all = !!pick && rows.every((r) => picked.has(r.key));
  const check = (r: PayoutItem) =>
    pick ? <Checkbox label={`Select ${r.name}, ${money(r.amount_cents, r.currency)}`} checked={picked.has(r.key)} disabled={off} onCheckedChange={(on) => onPick([r.key], on)} /> : null;
  return (
    <>
      {/* Below sm: one stacked row each, so nothing scrolls sideways. */}
      <div className="flex flex-col gap-4 sm:hidden">
        {groups.map((g) => (
          <div key={g.key}>
            {g.title ? <p className="text-muted-foreground type-label mb-1">{g.title}</p> : null}
            <ul className="flex flex-col">
              {g.rows.map((r) => (
                <li key={r.key} className="border-border flex items-start gap-3 border-t py-3 first:border-t-0">
                  {check(r)}
                  <div className="flex min-w-0 flex-1 flex-col gap-1.5">
                    <div className="flex items-start justify-between gap-3 text-sm">
                      <span className="min-w-0">
                        <Who r={r} />
                      </span>
                      <span className="shrink-0 font-semibold tabular-nums">{money(r.amount_cents, r.currency)}</span>
                    </div>
                    {rowNote(r) ? <p className="text-muted-foreground text-sm">{rowNote(r)}</p> : null}
                    <Actions r={r} act={act} />
                  </div>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
      <div className="hidden sm:block">
        <Table>
          <THead>
            <Tr>
              {pick ? (
                <Th className="w-10">
                  <Checkbox label="Select everyone" checked={all} disabled={off} onCheckedChange={(on) => onPick(rows.map((r) => r.key), on)} />
                </Th>
              ) : null}
              <Th className="w-1/3">Person</Th>
              <Th numeric className="w-40">
                Amount
              </Th>
              <Th>{note ? "Details" : null}</Th>
              <Th className="w-48">
                <span className="sr-only">Actions</span>
              </Th>
            </Tr>
          </THead>
          <TBody>
            {groups.map((g) => (
              <Fragment key={g.key}>
                {g.title ? (
                  <Tr>
                    <Td colSpan={5} className="text-muted-foreground type-label">
                      {g.title}
                    </Td>
                  </Tr>
                ) : null}
                {g.rows.map((r) => (
                  <Tr key={r.key}>
                    {pick ? <Td>{check(r)}</Td> : null}
                    <Td className="whitespace-normal">
                      <Who r={r} />
                    </Td>
                    <Td numeric className="font-semibold">
                      {money(r.amount_cents, r.currency)}
                    </Td>
                    <Td className="text-muted-foreground whitespace-normal">{rowNote(r)}</Td>
                    <Td>
                      <Actions r={r} act={act} />
                    </Td>
                  </Tr>
                ))}
              </Fragment>
            ))}
          </TBody>
        </Table>
      </div>
    </>
  );
}

/** What the last press came to, row by row. */
function LastPress({ outcomes, onClose }: { outcomes: RowOutcome[]; onClose: () => void }) {
  const sent = outcomes.filter((o) => o.result.ok).length;
  const not = outcomes.length - sent;
  return (
    <SectionCard
      title="Your last payment"
      subtitle={[sent ? `${sent} sent` : null, not ? `${not} not confirmed or not sent` : null].filter(Boolean).join(" · ")}
      right={
        <Button tone="secondary" size="sm" onClick={onClose}>
          Close
        </Button>
      }
    >
      <ul className="mt-3 flex flex-col" aria-live="polite">
        {outcomes.map((o) => (
          <li key={o.row.key} className="border-border flex flex-wrap items-center gap-x-3 gap-y-1 border-t py-2.5 text-sm first:border-t-0">
            <span className="min-w-0">
              <Who r={o.row} />
            </span>
            <span className="font-semibold tabular-nums">{money(o.result.ok ? (o.result.amount_cents ?? o.row.amount_cents) : o.row.amount_cents, o.row.currency)}</span>
            {o.result.ok ? <Chip tone="success">Sent</Chip> : <span className="text-destructive basis-full sm:basis-auto">{outcomeWords(o)}</span>}
          </li>
        ))}
      </ul>
    </SectionCard>
  );
}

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
        <div className="mt-4 mb-4 flex flex-wrap gap-x-10 gap-y-4">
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
          <SectionCard key={section} title={SECTION[section]} subtitle={more}>
            <div className="mt-4">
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
