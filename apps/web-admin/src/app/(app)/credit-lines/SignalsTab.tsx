"use client";

// Revisions › Approvals › Signals (MESITA-7658), one table: the places with a
// Commerce account that may have shut without telling Mesita, or that refuse
// their guests' credit. Three signals: guests reported it closed, guests
// reported it refused their credit, Google calls it closed. A signal changes
// nothing by itself. Review offers what Mesita can already do: stop its
// voucher sales (Mesita's switch) or dismiss the reports with a note. Ending
// its Commerce account is Terminate under All places, off for now.

import { useEffect, useState } from "react";
import { WarningIcon } from "@phosphor-icons/react";
import { Button, Chip, EmptyState, Notice, ReviewDialog, Spinner, TextAreaField } from "@/components/admin-ui";
import { ObjectTable, type ObjectColumn } from "@/components/ObjectTable";
import { PlaceName } from "@/components/PlaceName";
import { formatShortDate, money } from "@/lib/format";
import { dismissSignal, listPlaceSignals, setPlaceOffer, type PlaceSignal, type PlaceSignals } from "./actions";

const GOOGLE: Record<string, string> = { CLOSED_PERMANENTLY: "Google: closed for good", CLOSED_TEMPORARILY: "Google: closed for now" };

const COMMERCE: Record<string, string> = {
  open: "Open",
  payment_due: "Payment due",
  in_collection: "In collection",
  clearing: "Clearing",
  settled: "Settled",
};

/** "Reported closed · Refusing credits · Google: closed for good". */
function signalText(p: PlaceSignal): string {
  return [p.closed_guests > 0 ? "Reported closed" : null, p.credit_guests > 0 ? "Refusing credits" : null, p.google ? GOOGLE[p.google] ?? null : null]
    .filter(Boolean)
    .join(" · ");
}

const guests = (n: number, since: string | null) => `${n} ${n === 1 ? "guest" : "guests"}${since ? ` since ${formatShortDate(since)}` : ""}`;

/** "3 guests since Dec 4, 2026 · 1 guest since Dec 9, 2026", closed first. */
function reportsText(p: PlaceSignal): string {
  return [p.closed_guests > 0 ? guests(p.closed_guests, p.closed_since) : null, p.credit_guests > 0 ? guests(p.credit_guests, p.credit_since) : null]
    .filter(Boolean)
    .join(" · ");
}

function commerceText(p: PlaceSignal): string {
  const state = p.commerce ? COMMERCE[p.commerce] ?? p.commerce : "None";
  return [state, p.commerce === "open" && !p.signed ? "not signed" : null, p.vouchers_off ? "vouchers stopped by Mesita" : null].filter(Boolean).join(", ");
}

const COLUMNS: readonly ObjectColumn<PlaceSignal>[] = [
  { label: "Place", cell: (p) => <PlaceName id={p.place_id}>{p.place_name || p.place_id}</PlaceName> },
  { label: "Signal", wrap: true, cell: (p) => signalText(p) },
  { label: "Reports", wrap: true, cell: (p) => (p.over ? <Chip tone="warning">{reportsText(p)}</Chip> : reportsText(p)) },
  { label: "Guests hold", numeric: true, cell: (p) => (p.currency ? money(p.owed_cents, p.currency) : null) },
  { label: "Commerce", wrap: true, cell: (p) => commerceText(p) },
];

export function SignalsTab() {
  const [state, setState] = useState<{ data: PlaceSignals } | { error: string } | null>(null);
  const [reads, setReads] = useState(0);
  const [open, setOpen] = useState<PlaceSignal | null>(null);
  const [done, setDone] = useState<string | null>(null);

  useEffect(() => {
    let on = true;
    listPlaceSignals().then(
      (r) => { if (on) setState(r.ok ? { data: r } : { error: r.error }); },
      (e) => { if (on) setState({ error: e instanceof Error ? e.message : String(e) }); },
    );
    return () => { on = false; };
  }, [reads]);

  if (!state) return <Spinner label="Reading signals" />;
  if ("error" in state) {
    return (
      <>
        <Notice>{`Couldn't load signals: ${state.error}`}</Notice>
        <EmptyState action={<Button tone="secondary" onClick={() => { setState(null); setReads((n) => n + 1); }}>Try again</Button>}>
          Nothing here can be decided until the list loads.
        </EmptyState>
      </>
    );
  }
  const { threshold } = state.data;

  return (
    <>
      {done ? <Notice tone="success">{done}</Notice> : null}
      <ObjectTable
        icon={<WarningIcon aria-hidden />}
        title="Signals"
        rows={state.data.places}
        rowKey={(p) => p.place_id}
        columns={COLUMNS}
        action={(p) => (
          <Button size="sm" onClick={() => { setDone(null); setOpen(p); }}>
            Review
          </Button>
        )}
        words={(p) => [p.place_name, signalText(p), commerceText(p)]}
        placeholder="Place or signal"
        empty="No place with a Commerce account has a signal."
        loadError={null}
      />
      {open ? (
        <SignalDialog
          key={open.place_id}
          p={open}
          threshold={threshold}
          onClose={() => setOpen(null)}
          onDone={(message) => {
            setOpen(null);
            setDone(message);
            setReads((n) => n + 1);
          }}
        />
      ) : null}
    </>
  );
}

function SignalDialog({
  p,
  threshold,
  onClose,
  onDone,
}: {
  p: PlaceSignal;
  threshold: PlaceSignals["threshold"];
  onClose: () => void;
  onDone: (message: string) => void;
}) {
  const [note, setNote] = useState("");
  const name = p.place_name || p.place_id;
  const noted = () => {
    if (!note.trim()) throw new Error("Write a note first.");
    return note.trim();
  };
  const pause = async () => {
    const r = await setPlaceOffer(p.place_id, "vouchers", true, noted());
    if (!r.ok) throw new Error(r.error);
    onDone(`${name} sells no vouchers until Mesita switches them back on. Its guests still spend their credit.`);
  };
  const dismiss = async () => {
    const text = noted();
    for (const signal of [p.closed_guests > 0 ? "closed" : null, p.credit_guests > 0 ? "credits" : null] as const) {
      if (!signal) continue;
      const r = await dismissSignal(p.place_id, signal, text);
      if (!r.ok) throw new Error(r.error);
    }
    onDone(`${name}: its reports are answered with your note.`);
  };
  const reported = p.closed_guests + p.credit_guests > 0;
  return (
    <ReviewDialog
      title={name}
      onClose={onClose}
      actions={[
        ...(reported ? [{ label: "Dismiss reports", tone: "secondary" as const, run: dismiss }] : []),
        ...(p.commerce === "open" && !p.vouchers_off ? [{ label: "Stop voucher sales", tone: "danger" as const, run: pause }] : []),
      ]}
    >
      <p>{`${signalText(p)}.${reported ? ` ${reportsText(p)}.` : ""} Call the place first: a signal changes nothing by itself.`}</p>
      <p>{`The threshold is ${threshold.guests} ${threshold.guests === 1 ? "guest" : "guests"} in ${threshold.days} days${p.over ? ", and this place is over it" : ""}.`}</p>
      <p>
        {p.currency
          ? `Its guests hold ${money(p.owed_cents, p.currency)}${p.guests_holding > 0 ? `, ${p.guests_holding} of them` : ""}. Commerce account ${p.commerce_number ?? ""}: ${commerceText(p)}.`
          : `Commerce account: ${commerceText(p)}.`}
      </p>
      {p.notice ? (
        <p>
          {`Its owner was told on ${formatShortDate(p.notice.sent_at)}${p.notice.answered_open_at ? ` and answered that it is open on ${formatShortDate(p.notice.answered_open_at)}` : " and has not answered"}.`}
        </p>
      ) : null}
      {p.google && GOOGLE[p.google] ? <p>Google&apos;s word stays on this list until Google changes it. Dismissing answers the guests&apos; reports only.</p> : null}
      <p>Ending its Commerce account is Terminate, under All places. It is not open yet, so nothing here ends an account.</p>
      <TextAreaField label="Note (why you stop its sales, or why the reports are dismissed)" rows={2} maxLength={500} value={note} onChange={setNote} />
    </ReviewDialog>
  );
}
