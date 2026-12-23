"use client";

// Approvals › Requests (Pato, 2026-12-18, MESITA-7449): every balance limit
// asked for, in one table, waiting ones first, with its state as a column and
// one button. Review opens a waiting request with its facts, Approve and
// Reject; Details opens any other, with who decided and when.
//
// MESITA-7725: while the Special door is on the tab holds two of these lists,
// Prepaid capacity and Future Sales capacity. Each list decides with its own kind
// and never shows a line of the other.

import { useMemo, useState } from "react";
import { HandCoinsIcon } from "@phosphor-icons/react";
import { Button, Chip, Notice, ReviewDialog, TextAreaField } from "@/components/admin-ui";
import { ObjectTable, type ObjectColumn } from "@/components/ObjectTable";
import { PlaceName } from "@/components/PlaceName";
import { formatShortDate, money } from "@/lib/format";
import { decideCreditLine, type AdminCreditLine, type CapacityKind, type SpecialRequests } from "./actions";
import { detailsBody } from "./CreditLineDetails";
import { approveBlock, asks, KIND_NAME, noteRefusal, pct, requestState, requestsInOrder, soldText } from "./credit-lines-model";

type Sold = Pick<SpecialRequests, "sold" | "sold_weeks" | "sold_capped">;

const COLUMNS: readonly ObjectColumn<AdminCreditLine>[] = [
  { label: "Place", cell: (l) => <PlaceName id={l.place_id}>{l.place_name || l.place_id}</PlaceName> },
  { label: "State", cell: (l) => <Chip tone={requestState(l).tone}>{requestState(l).word}</Chip> },
  { label: "Prepaid capacity", numeric: true, cell: asks },
  { label: "Adds", numeric: true, cell: (l) => money(l.local_cents, l.currency) },
  { label: "Current limit", numeric: true, cell: (l) => money(l.limit_cents, l.place_currency) },
  { label: "Used", numeric: true, cell: (l) => (l.limit_cents ? `${Math.round((l.outstanding_cents / l.limit_cents) * 100)}%` : null) },
  { label: "Stripe", cell: (l) => (l.stripe_charging ? "Ready" : "Not ready") },
  { label: "Requested", cell: (l) => formatShortDate(l.signed_at) },
];

/** The Special list: no Used (nothing draws on Future Sales capacity here), and
 *  what the place sold lately beside each request, read only. */
const specialColumns = (sold: Sold): readonly ObjectColumn<AdminCreditLine>[] => [
  COLUMNS[0],
  COLUMNS[1],
  { label: "Future Sales capacity", numeric: true, cell: asks },
  COLUMNS[3],
  COLUMNS[4],
  { label: `Credit sold, ${sold.sold_weeks} weeks`, numeric: true, cell: (l) => soldText(sold, l.place_id) },
  COLUMNS[6],
  COLUMNS[7],
];

const words = (l: AdminCreditLine) => [l.place_name, requestState(l).word, l.signed_by_email, l.decided_by_email];

export function RequestsTab({
  lines,
  changed,
  kind = "standard",
  title = "Requests",
  sold,
}: {
  lines: AdminCreditLine[];
  changed: (message: string) => Promise<void>;
  /** The list's kind: what every decision made on it sends. */
  kind?: CapacityKind;
  title?: string;
  /** The Special list's sales column. */
  sold?: Sold;
}) {
  const [open, setOpen] = useState<AdminCreditLine | null>(null);
  const columns = useMemo(() => (kind === "special" && sold ? specialColumns(sold) : COLUMNS), [kind, sold]);
  return (
    <>
      <ObjectTable
        icon={<HandCoinsIcon aria-hidden />}
        title={title}
        rows={requestsInOrder(lines)}
        rowKey={(l) => l.id}
        columns={columns}
        action={(l) => {
          const waiting = requestState(l).word === "Waiting";
          return (
            <Button tone={waiting ? "primary" : "secondary"} size="sm" onClick={() => setOpen(l)}>
              {waiting ? "Review" : "Details"}
            </Button>
          );
        }}
        words={words}
        placeholder="Place or state"
        empty={kind === "special" ? "No place has asked for Future Sales capacity yet." : "No place has asked for Prepaid capacity yet."}
        loadError={null}
      />
      {open ? <RequestDialog key={open.id} l={open} lines={lines} kind={kind} sold={sold} changed={changed} onClose={() => setOpen(null)} /> : null}
    </>
  );
}

function RequestDialog({ l, lines, kind, sold, changed, onClose }: { l: AdminCreditLine; lines: AdminCreditLine[]; kind: CapacityKind; sold?: Sold; changed: (message: string) => Promise<void>; onClose: () => void }) {
  const [note, setNote] = useState("");
  const waiting = requestState(l).word === "Waiting";
  const block = approveBlock(l);
  const special = kind === "special";

  const decide = async (action: "approve" | "reject") => {
    const refusal = noteRefusal(action, note);
    if (refusal) throw new Error(refusal);
    // Only a rejection carries the note: the place reads it as the reason.
    const r = await decideCreditLine(l.id, action, action === "reject" ? note.trim() : null, kind);
    if (!r.ok) throw new Error(r.code === "kind_mismatch" ? `This request is not of ${KIND_NAME[kind].title}. Nothing was decided: reload the page.` : r.error);
    onClose();
    await changed(
      action === "reject"
        ? `Rejected. ${l.place_name} sees your reason.`
        : `Approved. ${l.place_name}'s ${KIND_NAME[kind].noun} of ${asks(l)} ${r.live ? "is live" : "goes live once its Stripe account takes payments"}.`,
    );
  };

  // What approving does to the fee range the place has today. A Special
  // request carries none.
  const newest = special ? undefined : lines
    .filter((x) => x.place_id === l.place_id && x.status === "approved" && !x.ended_at && (x.fx_source === "ecb" || x.fx_source === "identity"))
    .sort((a, b) => b.signed_at.localeCompare(a.signed_at))[0];
  const moves = waiting && newest && (newest.fee_min_bps !== l.fee_min_bps || newest.fee_max_bps !== l.fee_max_bps);

  return (
    <ReviewDialog
      title={`${l.place_name}: ${asks(l)}${special ? " of Future Sales capacity" : ""}`}
      onClose={onClose}
      actions={
        waiting
          ? [
              { label: "Reject", tone: "danger", run: () => decide("reject") },
              { label: "Approve", disabled: !!block, run: () => decide("approve") },
            ]
          : []
      }
    >
      {waiting ? (
        <p>{`About ${money(l.local_cents, l.currency)} more than today. ${l.stripe_charging ? "Approved, it goes live now at today's rate." : "Approved, it goes live once the place's Stripe account takes payments, at that day's rate."} The owner is emailed. ${special ? "Future Sales capacity cannot be lowered later, and Prepaid capacity does not move." : "Prepaid capacity cannot be lowered later."}`}</p>
      ) : null}
      {block && waiting ? <Notice tone="warning">{`${block}, so it can't be approved.`}</Notice> : null}
      {moves ? <Notice tone="warning">{`This moves the place's fee range from ${pct(newest.fee_min_bps)}–${pct(newest.fee_max_bps)} to ${pct(l.fee_min_bps)}–${pct(l.fee_max_bps)}.`}</Notice> : null}
      <div>{detailsBody(l, lines, special && sold ? { label: `Credit sold, ${sold.sold_weeks} weeks`, value: soldText(sold, l.place_id) } : undefined)}</div>
      {waiting ? <TextAreaField label="Reason, if you reject (the place sees it)" rows={2} maxLength={500} value={note} onChange={setNote} /> : null}
    </ReviewDialog>
  );
}
