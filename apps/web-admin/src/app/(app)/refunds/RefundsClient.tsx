"use client";

// Revisions › Refunds (MESITA-7133, MESITA-7449): a list of items to pay
// (Pato, 2026-12-18: "just make a list of items to pay that appear"), in one
// table with its state as a column and one button. What can be paid comes
// first, then what failed, then what was sent. A refund that still waits for
// its place or its consumer is not listed. The server says who can be paid, how
// much and what each row allows.

import { useRef, useState } from "react";
import { ArrowUUpLeftIcon } from "@phosphor-icons/react";
import { Button, Chip, Notice, ReviewDialog } from "@/components/admin-ui";
import { ObjectTable, type ObjectColumn } from "@/components/ObjectTable";
import { PlaceName } from "@/components/PlaceName";
import { formatShortDate, money } from "@/lib/format";
import { cancelPayout, getPayouts, payRows, type PayoutItem, type PayoutsData } from "./actions";
import { pressPay } from "./press";
import { CLOSED, outcomeWords, rowNote, shortWords } from "./words";

const STATE: Partial<Record<PayoutItem["stands"], { word: string; tone: "warning" | "danger" | "neutral" | "success" }>> = {
  ready: { word: "To pay", tone: "warning" },
  problem: { word: "Problem", tone: "danger" },
  on_its_way: { word: "Sent", tone: "neutral" },
  paid: { word: "Paid", tone: "success" },
};
const ORDER = Object.keys(STATE);

const who = (r: PayoutItem) => `${r.name}${r.code ? ` #${r.code}` : ""}`;

const COLUMNS: readonly ObjectColumn<PayoutItem>[] = [
  { label: "Consumer", cell: who },
  { label: "State", cell: (r) => <Chip tone={STATE[r.stands]?.tone}>{STATE[r.stands]?.word}</Chip> },
  { label: "Amount", numeric: true, cell: (r) => money(r.amount_cents, r.currency) },
  { label: "Place", cell: (r) => (r.account ? <PlaceName id={r.account.place_id}>{r.account.place_name}</PlaceName> : null) },
  { label: "Place's account ended", cell: (r) => (r.account ? formatShortDate(r.account.ended_at) : null) },
  { label: "Details", wrap: true, cell: (r) => rowNote(r) || null },
];

const words = (r: PayoutItem) => [r.name, r.code, STATE[r.stands]?.word, r.account?.place_name];

export function RefundsClient({ initial, loadError }: { initial: PayoutsData | null; loadError: string | null }) {
  const [data, setData] = useState(initial);
  const [error, setError] = useState(loadError);
  const [open, setOpen] = useState<PayoutItem | null>(null);
  const [last, setLast] = useState<{ ok: boolean; text: string } | null>(null);
  // One id per row while its answer is unknown (press.ts).
  const ids = useRef(new Map<string, string>());

  const finish = async (ok: boolean, text: string) => {
    setLast({ ok, text });
    const res = await getPayouts("refunds").catch(() => ({ ok: false as const, error: "no answer" }));
    if (res.ok) setData(res.data);
    setError(res.ok ? null : res.error);
    setOpen(null);
  };

  const pay = async (row: PayoutItem) => {
    const [outcome] = await pressPay("refunds", [row], ids.current, payRows);
    await finish(outcome.result.ok, `${who(row)}, ${money(row.amount_cents, row.currency)}: ${outcomeWords(outcome)}`);
  };

  const cancel = async (row: PayoutItem) => {
    const res = await cancelPayout(row.payout_id!);
    if (!res.ok) throw new Error(res.error);
    await finish(true, `The payment to ${who(row)} is canceled. What they are owed stays, and can be paid again.`);
  };

  const closed = data && !data.money.open ? CLOSED[data.money.why] : null;
  const short = data ? shortWords(data) : null;
  const rows = (data?.rows ?? []).filter((r) => r.stands in STATE).sort((a, b) => ORDER.indexOf(a.stands) - ORDER.indexOf(b.stands));

  return (
    <>
      {data?.test_mode ? <Notice tone="info">These payments are in Stripe test mode: no real money.</Notice> : null}
      {closed ? <Notice tone="warning">{closed}</Notice> : null}
      {short ? <Notice tone="warning">{short}</Notice> : null}
      {last ? <Notice tone={last.ok ? "success" : "error"}>{last.text}</Notice> : null}
      <ObjectTable
        icon={<ArrowUUpLeftIcon aria-hidden />}
        title="Refunds"
        rows={rows}
        rowKey={(r) => r.key}
        columns={COLUMNS}
        action={(r) =>
          r.can.length > 0 ? (
            <Button tone={r.stands === "ready" ? "primary" : "secondary"} size="sm" disabled={!!closed} title={closed ?? undefined} onClick={() => setOpen(r)}>
              {r.stands === "ready" ? "Pay" : "Review"}
            </Button>
          ) : null
        }
        words={words}
        placeholder="Consumer, place or state"
        empty="Nothing to pay."
        loadError={error || !data ? `Couldn't load the refunds: ${error ?? "no answer"}` : null}
      />
      {open ? (
        <ReviewDialog
          key={open.key}
          title={`Pay ${who(open)} ${money(open.amount_cents, open.currency)}?`}
          onClose={() => setOpen(null)}
          actions={[
            ...(open.can.includes("cancel") && open.payout_id ? [{ label: "Cancel payment", tone: "danger" as const, run: () => cancel(open) }] : []),
            ...(open.can.includes("pay") ? [{ label: open.stands === "ready" ? "Pay" : "Try again", run: () => pay(open) }] : []),
          ]}
        >
          {rowNote(open) ? <p>{rowNote(open)}</p> : null}
          <p>Stripe sends it to their bank account. Once sent, it can&apos;t be taken back.</p>
        </ReviewDialog>
      ) : null}
    </>
  );
}
