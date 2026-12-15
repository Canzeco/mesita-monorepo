"use client";

// Places › Credit Lines › Closures (MESITA-7097): what happens when a place
// closes, in order.
//
//   Places to check  guests reported them closed, or Google calls them
//                    closed. Staff look, then Close place or Still open.
//   Closed places    what each one still owes its guests, at face value.
//                    Open refund ticket takes the guests' credit off the
//                    ledger and fixes the amounts.
//   Refund tickets   the place pays Mesita, then Mesita pays each guest. Both
//                    transfers are made by hand at the bank; this records the
//                    reference of each. Nothing here moves money.

import { useEffect, useState } from "react";
import { ArrowUUpLeftIcon, DoorIcon, MagnifyingGlassIcon } from "@phosphor-icons/react";
import {
  Button,
  Chip,
  ConfirmDialog,
  EmptyState,
  Notice,
  SectionCard,
  Spinner,
  StatusChip,
  TextAreaField,
  TextField,
} from "@/components/admin-ui";
import { refundTicketStatus } from "@mesita/place-profile/lib/ticket-catalog";
import { formatDateTime, formatShortDate, money } from "@/lib/format";
import {
  dismissClosedReports,
  listClosures,
  openPlaceRefund,
  updatePlaceRefund,
  type ClosedPlace,
  type Closures,
  type PlaceRefund,
  type PlaceRefundGuest,
  type PlaceToCheck,
} from "./actions";
import { ClosePlace, guestName } from "./PlaceActions";

type Ask =
  | { action: "dismiss"; place: PlaceToCheck }
  | { action: "open"; place: ClosedPlace }
  | { action: "place_paid"; refund: PlaceRefund }
  | { action: "cancel"; refund: PlaceRefund }
  | { action: "guest_paid"; refund: PlaceRefund; guest: PlaceRefundGuest };

const CONFIRM: Record<Ask["action"], string> = {
  dismiss: "Still open",
  open: "Open refund ticket",
  place_paid: "Place paid",
  guest_paid: "Guest paid",
  cancel: "Cancel ticket",
};

/** Why a place is on the list: "2 guest reports since Dec 4, 2026 · Google: closed for good". */
function whyText(p: PlaceToCheck): string {
  const reports = p.reports > 0
    ? `${p.reports} guest ${p.reports === 1 ? "report" : "reports"}${p.first_report_at ? ` since ${formatShortDate(p.first_report_at)}` : ""}`
    : null;
  const google = p.google === "CLOSED_PERMANENTLY" ? "Google: closed for good" : p.google === "CLOSED_TEMPORARILY" ? "Google: closed for now" : null;
  return [reports, google].filter(Boolean).join(" · ");
}

export function ClosuresTab() {
  const [state, setState] = useState<{ data: Closures } | { error: string } | null>(null);
  const [reads, setReads] = useState(0);
  const [asking, setAsking] = useState<Ask | null>(null);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);

  useEffect(() => {
    let on = true;
    listClosures().then(
      (r) => { if (on) setState(r.ok ? { data: r } : { error: r.error }); },
      (e) => { if (on) setState({ error: e instanceof Error ? e.message : String(e) }); },
    );
    return () => { on = false; };
  }, [reads]);

  const ask = (next: Ask) => {
    setError(null);
    setDone(null);
    setText("");
    setAsking(next);
  };
  const changed = async (message: string) => {
    setDone(message);
    setReads((n) => n + 1);
  };

  const confirm = async () => {
    if (!asking) return;
    const written = text.trim();
    if ((asking.action === "place_paid" || asking.action === "guest_paid") && !written) return setError("Write the transfer's reference.");
    if (asking.action === "cancel" && !written) return setError("Write why the ticket is cancelled.");
    setError(null);
    setBusy(true);
    try {
      let word: string;
      if (asking.action === "dismiss") {
        const r = await dismissClosedReports(asking.place.place_id);
        if (!r.ok) return setError(r.error);
        word = `${asking.place.place_name} stays open. Its reports are answered.`;
      } else if (asking.action === "open") {
        const r = await openPlaceRefund(asking.place.place_id, written || null);
        if (!r.ok) return setError(r.error);
        word = `Refund ticket open: ${asking.place.place_name} owes Mesita ${money(r.owed_cents, r.currency)} for ${r.guests} ${r.guests === 1 ? "guest" : "guests"}.`;
      } else {
        const r = await updatePlaceRefund(asking.refund.id, asking.action, written, asking.action === "guest_paid" ? asking.guest.id : null);
        if (!r.ok) return setError(r.error);
        word = asking.action === "place_paid"
          ? `${asking.refund.place_name} paid Mesita. Now pay each guest.`
          : asking.action === "cancel"
          ? `Ticket cancelled. The guests of ${asking.refund.place_name} have their credit back.`
          : r.status === "completed"
          ? `${guestName(asking.guest)} is paid. Every guest is paid: the ticket is completed.`
          : `${guestName(asking.guest)} is paid.`;
      }
      setAsking(null);
      await changed(word);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  if (!state) return <Spinner label="Reading closures" />;
  if ("error" in state) {
    return (
      <>
        <Notice>{`Couldn't load closures: ${state.error}`}</Notice>
        <EmptyState action={<Button tone="secondary" onClick={() => { setState(null); setReads((n) => n + 1); }}>Try again</Button>}>
          Nothing here can be decided until the list loads.
        </EmptyState>
      </>
    );
  }
  const { check, closed, refunds } = state.data;

  const body = () => {
    if (!asking) return null;
    if (asking.action === "dismiss") {
      return <p className="text-sm">{`Guests reported ${asking.place.place_name} closed. You checked and it is open: the reports leave this list and nothing changes for the place.`}</p>;
    }
    if (asking.action === "open") {
      return (
        <div className="flex flex-col gap-2 text-sm">
          <p>{`${asking.place.place_name} owes ${money(asking.place.owed_cents, asking.place.currency)}: the credit its guests hold there, bonus included. The place pays Mesita that amount, then Mesita pays each guest.`}</p>
          <p>Each guest&apos;s credit leaves their wallet now and shows as a refund instead. A gift nobody took goes back to its sender first.</p>
          <TextAreaField label="Note (optional)" rows={2} maxLength={500} value={text} onChange={setText} />
        </div>
      );
    }
    if (asking.action === "cancel") {
      return (
        <div className="flex flex-col gap-2 text-sm">
          <p>{`Every guest gets their credit at ${asking.refund.place_name} back. No money has moved.`}</p>
          <TextAreaField label="Note (why the ticket is cancelled)" rows={2} maxLength={500} value={text} onChange={setText} />
        </div>
      );
    }
    const cents = asking.action === "place_paid" ? asking.refund.owed_cents : asking.guest.amount_cents;
    return (
      <div className="flex flex-col gap-2 text-sm">
        <p>
          {asking.action === "place_paid"
            ? `Confirm only once ${money(cents, asking.refund.currency)} from ${asking.refund.place_name} is in Mesita's account. The ticket cannot be cancelled afterwards.`
            : `Confirm only once you sent ${money(cents, asking.refund.currency)} to ${guestName(asking.guest)}. This cannot be undone.`}
        </p>
        <TextField label="Transfer reference" value={text} onChange={setText} maxLength={200} placeholder="The bank's reference, never an account number" />
      </div>
    );
  };

  return (
    <>
      {done ? <Notice tone="success">{done}</Notice> : null}

      <SectionCard icon={<MagnifyingGlassIcon aria-hidden />} title="Places to check" subtitle="Guests reported them closed, or Google says so. Call the place before you close it: a report alone changes nothing.">
        <div className="mt-4">
          {check.length === 0 ? <EmptyState>No place to check.</EmptyState> : (
            <ul className="divide-border flex flex-col divide-y">
              {check.map((p) => (
                <li key={p.place_id} className="flex flex-col gap-3 py-4 first:pt-0 last:pb-0 sm:flex-row sm:items-center sm:justify-between">
                  <div className="min-w-0 text-sm">
                    <div className="font-semibold break-words">{p.place_name || p.place_id}</div>
                    <div className="text-muted-foreground">{whyText(p)}</div>
                    <div className="text-muted-foreground">{`Guests hold ${money(p.owed_cents, p.currency)} there.`}</div>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {p.reports > 0 ? <Button tone="ghost" size="sm" onClick={() => ask({ action: "dismiss", place: p })}>Still open</Button> : null}
                    <ClosePlace placeId={p.place_id} placeName={p.place_name || p.place_id} outstandingCents={p.owed_cents} currency={p.currency} closed={null} onChanged={changed} />
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      </SectionCard>

      <SectionCard icon={<DoorIcon aria-hidden />} title="Closed places" subtitle="Hidden from guests, selling nothing. One that owes its guests needs a refund ticket before it can be deleted.">
        <div className="mt-4">
          {closed.length === 0 ? <EmptyState>No closed places.</EmptyState> : (
            <ul className="divide-border flex flex-col divide-y">
              {closed.map((p) => (
                <li key={p.place_id} className="flex flex-col gap-3 py-4 first:pt-0 last:pb-0 sm:flex-row sm:items-center sm:justify-between">
                  <div className="min-w-0 text-sm">
                    <div className="font-semibold break-words">{p.place_name || p.place_id}</div>
                    <div className="text-muted-foreground break-words">{[`Closed ${formatShortDate(p.closed_at)}`, p.closed_note].filter(Boolean).join(" · ")}</div>
                  </div>
                  {p.refund_live ? <Chip tone="warning">Refund ticket in progress</Chip>
                    : p.owed_cents > 0 ? (
                      <div className="flex flex-wrap items-center gap-3">
                        <span className="text-sm font-semibold tabular-nums">{`Owes ${money(p.owed_cents, p.currency)}`}</span>
                        <Button size="sm" onClick={() => ask({ action: "open", place: p })}>Open refund ticket</Button>
                      </div>
                    ) : <Chip tone="success">Owes nothing</Chip>}
                </li>
              ))}
            </ul>
          )}
        </div>
      </SectionCard>

      <SectionCard icon={<ArrowUUpLeftIcon aria-hidden />} title="Refund tickets" subtitle="One per closed place. The place transfers the whole amount to Mesita, then Mesita transfers each guest's part. Both by hand at the bank, never through Stripe.">
        <div className="mt-4">
          {refunds.length === 0 ? <EmptyState>No refund tickets.</EmptyState> : (
            <ul className="divide-border flex flex-col divide-y">
              {refunds.map((r) => (
                <li key={r.id} className="flex flex-col gap-3 py-4 text-sm first:pt-0 last:pb-0">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="font-semibold break-words">{r.place_name || r.place_id}</div>
                      <div className="font-semibold tabular-nums">{money(r.owed_cents, r.currency)}</div>
                      <div className="text-muted-foreground break-words">
                        <div>{[`Opened ${formatDateTime(r.opened_at)}`, r.note].filter(Boolean).join(" · ")}</div>
                        {r.funded_at ? <div>{`Place paid ${formatDateTime(r.funded_at)} · ${r.funded_reference ?? ""}`}</div> : null}
                        {r.completed_at ? <div>{`Completed ${formatDateTime(r.completed_at)}`}</div> : null}
                        {r.cancelled_at ? <div>{`Cancelled ${formatDateTime(r.cancelled_at)} · ${r.cancelled_note ?? ""}`}</div> : null}
                      </div>
                    </div>
                    <StatusChip type="refund" status={refundTicketStatus({ status: r.status })} />
                  </div>
                  {r.status === "open" ? (
                    <div className="flex flex-wrap gap-2">
                      <Button size="sm" onClick={() => ask({ action: "place_paid", refund: r })}>Place paid</Button>
                      <Button tone="secondary" size="sm" onClick={() => ask({ action: "cancel", refund: r })}>Cancel ticket</Button>
                    </div>
                  ) : null}
                  <ul className="divide-border border-border divide-y rounded-xl border">
                    {r.guests.map((g) => (
                      <li key={g.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
                        <div className="min-w-0">
                          <div className="font-semibold break-words">{guestName(g)}</div>
                          <div className="text-muted-foreground break-words">{[g.phone, g.code].filter(Boolean).join(" · ")}</div>
                        </div>
                        <div className="flex flex-wrap items-center gap-3">
                          <span className="tabular-nums">{money(g.amount_cents, r.currency)}</span>
                          {g.paid_at ? <span className="text-muted-foreground">{`Paid ${formatShortDate(g.paid_at)} · ${g.paid_reference ?? ""}`}</span>
                            : r.status === "funded" ? <Button size="sm" onClick={() => ask({ action: "guest_paid", refund: r, guest: g })}>Guest paid</Button>
                            : null}
                        </div>
                      </li>
                    ))}
                  </ul>
                </li>
              ))}
            </ul>
          )}
        </div>
      </SectionCard>

      <ConfirmDialog
        open={asking !== null}
        busy={busy}
        error={error}
        danger={asking?.action === "cancel"}
        title={asking ? `${CONFIRM[asking.action]}?` : ""}
        body={body()}
        confirmLabel={asking ? CONFIRM[asking.action] : ""}
        onConfirm={confirm}
        onCancel={() => setAsking(null)}
      />
    </>
  );
}
