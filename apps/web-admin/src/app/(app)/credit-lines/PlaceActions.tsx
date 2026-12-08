"use client";

// Credit lines › All places, one place's row (MESITA-5724, Pato 2026-12-04,
// Genesis M "Offers override"): Mesita's two switches, Vouchers and Pay Bill,
// above the owner's own. On = the place may sell; off = Mesita stopped it.
// Each change goes through admin-place-offers-set (MESITA-5557), one switch a
// call, after a confirm; off needs a note. The owner's switches are neither
// shown nor changed here.
//
// Close place and the statement (MESITA-5735, Pato 2026-12-04, Genesis A5
// point 25): Close place, behind a confirm that names the amount owed and
// needs a note, calls admin-place-close (MESITA-5579): the closed stamp and
// both switches off in one transaction. Statement reads admin-place-closure-statement-get
// for any place, closed or not: the total once, each guest's balance at the
// place, and a CSV of the same rows. No money moves.
//
// Reopen (MESITA-5906): a closed place stays closed. Its switches are off and
// cannot be turned on (the server refuses place_closed) until Reopen, behind a
// confirm with a required note, calls admin-place-reopen: the closure is
// cleared and both switches stay off; Admin turns each back on afterwards.
//
// Refund (MESITA-6355, step 5 of the closure checklist): on a closed place's
// statement, each guest row with a Refund button, behind a confirm. It calls
// admin-place-closure-refund: the guest's unspent paid money back to the card,
// the bonus cancelled. The statement reads again after it.

import { useEffect, useState } from "react";
import { Button, ConfirmDialog, EmptyState, Notice, Spinner, Switch, TBody, THead, Table, Td, TextAreaField, Th, Tr } from "@/components/admin-ui";
import { formatDateTime, formatShortDate, money } from "@/lib/format";
import {
  closePlace,
  readClosureStatement,
  refundClosureGuest,
  reopenPlace,
  setPlaceOffer,
  type ClosureStatement,
  type PlaceClosed,
  type PlaceOffers,
  type StatementGuest,
} from "./actions";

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

/** What closing does, as the confirm says it (the issue's words). */
export const CLOSE_DOES = "Voucher sales and Pay Bill stop at once. Guests keep their credits. Nothing is charged.";

/** The close confirm's first line: the place and what it owes today. */
export function closeOwesText(placeName: string, outstandingCents: number, currency: string): string {
  return `${placeName} owes Mesita ${money(outstandingCents, currency)} today: the credit its guests hold there, at face value.`;
}

/** Why the close cannot be sent yet, or null: the server refuses one without
 *  a note (note_required), and this says so before the click reaches it. */
export function closeNoteRefusal(note: string): string | null {
  return note.trim() ? null : "Write a note saying why the place is closed.";
}

/** What reopening does, as the confirm says it (MESITA-5906). */
export const REOPEN_DOES = "The place is no longer closed. Voucher sales and Pay Bill stay off: switch each back on afterwards.";

/** Why the reopen cannot be sent yet, or null: the server refuses one
 *  without a note (note_required). */
export function reopenNoteRefusal(note: string): string | null {
  return note.trim() ? null : "Write a note saying why the place reopens.";
}

/** Why a switch cannot be turned on, or null: a closed place's switches stay
 *  off until it is reopened (the server refuses place_closed). */
export function switchBlock(closed: boolean, off: boolean): string | null {
  return closed && off ? "Reopen the place to switch this back on." : null;
}

/** "Closed Dec 4, 2026 by pato@mesita.app": the closer only where stored. */
export function closedStampText(closed: PlaceClosed): string {
  return `Closed ${formatShortDate(closed.at)}${closed.by_email ? ` by ${closed.by_email}` : ""}`;
}

/** A guest as the admin console names a consumer (Admin › Consumers,
 *  personName): first and last name, else "No name yet"; never more. A
 *  guest whose account is gone reads "Deleted account". */
export function guestName(g: Pick<StatementGuest, "consumer_id" | "first_name" | "last_name">): string {
  if (!g.consumer_id) return "Deleted account";
  return [g.first_name?.trim(), g.last_name?.trim()].filter(Boolean).join(" ") || "No name yet";
}

/** Whole cents as a plain decimal for the CSV ("1150.50", "-20.00"). */
function csvAmount(cents: number): string {
  const sign = cents < 0 ? "-" : "";
  const abs = Math.abs(Math.round(cents));
  return `${sign}${Math.floor(abs / 100)}.${String(abs % 100).padStart(2, "0")}`;
}

/**
 * One CSV cell. Text a spreadsheet would run as a formula (a leading =, +, -,
 * @, tab or carriage return, e.g. a guest's typed name) gets a leading single
 * quote; plain amounts such as "-20.00" stay numbers.
 */
export function csvCell(s: string): string {
  const safe = /^[=+\-@\t\r]/.test(s) && !/^-?\d+(\.\d+)?$/.test(s) ? `'${s}` : s;
  return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

/**
 * The statement as CSV: the same guest rows as the screen, then the purchases
 * in flight when there are any, then the total, which is the outstanding the
 * row shows. Amounts are plain decimals of the place's currency, named in the
 * header.
 */
export function statementCsv(s: ClosureStatement): string {
  const rows: string[][] = [["Guest", `Balance (${s.currency})`, `Of which open gifts (${s.currency})`]];
  for (const g of s.guests) rows.push([guestName(g), csvAmount(g.balance_cents), csvAmount(g.open_gift_cents)]);
  if (s.in_flight_cents !== 0) rows.push(["Purchases still being paid (not owed yet)", csvAmount(s.in_flight_cents), ""]);
  rows.push(["Total outstanding", csvAmount(s.outstanding_cents), ""]);
  return rows.map((r) => r.map(csvCell).join(",")).join("\n") + "\n";
}

function downloadCsv(s: ClosureStatement) {
  const blob = new Blob([statementCsv(s)], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  const slug = (s.place_name || s.place_id).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  a.download = `statement-${slug || s.place_id}-${new Date().toISOString().slice(0, 10)}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

/**
 * What a place owes Mesita, guest by guest (MESITA-5735): read when it
 * opens. The total is printed once and is the row's outstanding; the guest
 * rows sum to it, less any purchase still being paid, shown apart.
 */
export function PlaceStatement({ placeId }: { placeId: string }) {
  const [state, setState] = useState<{ statement: ClosureStatement } | { error: string } | null>(null);
  const [reads, setReads] = useState(0);
  const [refunding, setRefunding] = useState<StatementGuest | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    readClosureStatement(placeId).then((r) => {
      if (live) setState(r.ok ? { statement: r.statement } : { error: r.error });
    });
    return () => { live = false; };
  }, [placeId, reads]);

  const refund = async () => {
    if (!refunding?.consumer_id || !state || "error" in state) return;
    setError(null);
    setBusy(true);
    try {
      const r = await refundClosureGuest(placeId, refunding.consumer_id);
      if (!r.ok) return setError(r.error);
      setDone(closureRefundDoneText(guestName(refunding), r.refunded_cents, r.cancelled_cents, state.statement.currency));
      setRefunding(null);
      setReads((n) => n + 1);
    } finally {
      setBusy(false);
    }
  };

  if (!state) return <Spinner label="Reading the statement" />;
  if ("error" in state) return <Notice>{`Couldn't read the statement: ${state.error}`}</Notice>;
  const s = state.statement;
  return (
    <div className="flex flex-col gap-3 text-sm">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="font-semibold">{`Statement: ${s.place_name || s.place_id}`}</div>
          <div className="text-muted-foreground">
            {s.closed_at ? `Closed ${formatShortDate(s.closed_at)}. ` : "Open. "}
            Face value: what its guests hold there. Nothing is collected here.
          </div>
        </div>
        <Button tone="secondary" size="sm" onClick={() => downloadCsv(s)}>Download CSV</Button>
      </div>
      {s.guests.length === 0 ? (
        <EmptyState>No guest holds credit here.</EmptyState>
      ) : (
        <Table>
          <THead>
            <Tr>
              <Th>Guest</Th>
              <Th numeric>Balance</Th>
              {s.closed_at ? <Th>Refund</Th> : null}
            </Tr>
          </THead>
          <TBody>
            {s.guests.map((g, i) => (
              <Tr key={g.consumer_id ?? `gone-${i}`}>
                <Td>{guestName(g)}</Td>
                <Td numeric>
                  <div>{money(g.balance_cents, s.currency)}</div>
                  {g.open_gift_cents ? <div className="text-muted-foreground text-xs">{`${money(g.open_gift_cents, s.currency)} in open gifts`}</div> : null}
                </Td>
                {s.closed_at ? (
                  <Td>
                    {g.consumer_id && g.ledger_cents > 0 ? (
                      <Button tone="secondary" size="sm" onClick={() => { setError(null); setDone(null); setRefunding(g); }}>Refund</Button>
                    ) : null}
                  </Td>
                ) : null}
              </Tr>
            ))}
          </TBody>
        </Table>
      )}
      {s.in_flight_cents !== 0 ? (
        <div className="text-muted-foreground flex justify-between gap-3">
          <span>Purchases still being paid (not owed yet)</span>
          <span className="tabular-nums">{money(s.in_flight_cents, s.currency)}</span>
        </div>
      ) : null}
      <div className="border-border flex justify-between gap-3 border-t pt-2 font-semibold">
        <span>Total outstanding</span>
        <span className="tabular-nums">{money(s.outstanding_cents, s.currency)}</span>
      </div>
      {done ? <Notice>{done}</Notice> : null}
      <ConfirmDialog
        open={refunding !== null}
        busy={busy}
        error={error}
        danger
        title={refunding ? `Refund ${guestName(refunding)}?` : ""}
        body={<p className="text-sm">{CLOSURE_REFUND_DOES}</p>}
        confirmLabel="Refund"
        onConfirm={refund}
        onCancel={() => setRefunding(null)}
      />
    </div>
  );
}

/** What the closure Refund does, as its confirm says it (MESITA-6355). */
export const CLOSURE_REFUND_DOES =
  "The money this guest paid and has not spent goes back to their card. The bonus is cancelled, not paid. Their credit from their own purchases here ends at zero.";

/** The line after a closure refund: what went to the card and what was cancelled. */
export function closureRefundDoneText(name: string, refundedCents: number, cancelledCents: number, currency: string): string {
  return `${name}: ${money(refundedCents, currency)} back to the card, ${money(cancelledCents, currency)} of bonus cancelled.`;
}

/**
 * Close place (MESITA-5735): one confirm naming the place, what it owes and
 * what closing does, with a required note. A closed place reads who closed it
 * and when, with the note, instead.
 */
export function ClosePlace({
  placeId,
  placeName,
  outstandingCents,
  currency,
  closed,
  onChanged,
}: {
  placeId: string;
  placeName: string;
  outstandingCents: number;
  currency: string;
  closed: PlaceClosed | null;
  onChanged: (message: string) => Promise<void>;
}) {
  const [asking, setAsking] = useState(false);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (closed) {
    const reopen = async () => {
      const refusal = reopenNoteRefusal(note);
      if (refusal) return setError(refusal);
      setError(null);
      setBusy(true);
      try {
        const r = await reopenPlace(placeId, note.trim());
        if (!r.ok) return setError(r.error);
        setAsking(false);
        setNote("");
        await onChanged(`${placeName} is reopened. Voucher sales and Pay Bill are still off: switch each back on when ready.`);
      } finally {
        setBusy(false);
      }
    };
    return (
      <div className="flex flex-col gap-2">
        <div className="text-muted-foreground max-w-[260px] text-xs break-words">
          <div className="text-foreground font-semibold">{closedStampText(closed)}</div>
          {closed.note ? <div>{closed.note}</div> : null}
        </div>
        <div>
          <Button tone="secondary" size="sm" onClick={() => { setError(null); setNote(""); setAsking(true); }}>Reopen</Button>
        </div>
        <ConfirmDialog
          open={asking}
          busy={busy}
          error={error}
          title={`Reopen ${placeName}?`}
          body={
            <div className="flex flex-col gap-2 text-sm">
              <p>{REOPEN_DOES}</p>
              <TextAreaField label="Note (why Mesita reopens the place)" rows={3} maxLength={500} value={note} onChange={setNote} />
            </div>
          }
          confirmLabel="Reopen"
          onConfirm={reopen}
          onCancel={() => setAsking(false)}
        />
      </div>
    );
  }

  const confirm = async () => {
    const refusal = closeNoteRefusal(note);
    if (refusal) return setError(refusal);
    setError(null);
    setBusy(true);
    try {
      const r = await closePlace(placeId, note.trim());
      if (!r.ok) return setError(r.error);
      setAsking(false);
      setNote("");
      await onChanged(`${placeName} is closed. Voucher sales and Pay Bill stopped.`);
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <Button tone="secondary" size="sm" onClick={() => { setError(null); setNote(""); setAsking(true); }}>Close place</Button>
      <ConfirmDialog
        open={asking}
        busy={busy}
        error={error}
        danger
        title={`Close ${placeName}?`}
        body={
          <div className="flex flex-col gap-2 text-sm">
            <p>{closeOwesText(placeName, outstandingCents, currency)}</p>
            <p>{CLOSE_DOES}</p>
            <TextAreaField label="Note (why Mesita closes the place)" rows={3} maxLength={500} value={note} onChange={setNote} />
          </div>
        }
        confirmLabel="Close place"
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
      <div className="flex min-w-0 flex-col gap-1">
        <div className="flex items-center gap-2">
          <Switch checked={!off} pending={busy} disabled={!!block} label={`${NAME[which]} at ${placeName}`} onCheckedChange={(on) => ask(which, on)} />
          <span className="text-sm">{NAME[which]}</span>
        </div>
        {off ? (
          <div className="text-muted-foreground max-w-[260px] text-xs break-words">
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
