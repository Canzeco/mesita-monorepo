"use client";

// Approvals › Requests (Pato, 2026-12-18, MESITA-7449): every balance limit
// asked for, in one table, waiting ones first, with its state as a column and
// one button. Review opens a waiting request with its facts, Approve and
// Reject; Details opens any other, with who decided and when.

import { useState } from "react";
import { HandCoinsIcon } from "@phosphor-icons/react";
import { Button, Chip, Notice, ReviewDialog, TextAreaField } from "@/components/admin-ui";
import { ObjectTable, type ObjectColumn } from "@/components/ObjectTable";
import { PlaceName } from "@/components/PlaceName";
import { formatDateTime, money } from "@/lib/format";
import { decideCreditLine, type AdminCreditLine } from "./actions";
import { detailsBody } from "./CreditLineDetails";
import { approveBlock, asks, noteRefusal, pct, requestState, requestsInOrder } from "./credit-lines-model";

const COLUMNS: readonly ObjectColumn<AdminCreditLine>[] = [
  { label: "Place", cell: (l) => <PlaceName id={l.place_id}>{l.place_name || l.place_id}</PlaceName> },
  { label: "State", cell: (l) => <Chip tone={requestState(l).tone}>{requestState(l).word}</Chip> },
  { label: "Balance limit", numeric: true, cell: asks },
  { label: "Adds", numeric: true, cell: (l) => money(l.local_cents, l.currency) },
  { label: "Current limit", numeric: true, cell: (l) => money(l.limit_cents, l.place_currency) },
  { label: "Used", numeric: true, cell: (l) => (l.limit_cents ? `${Math.round((l.outstanding_cents / l.limit_cents) * 100)}%` : null) },
  { label: "Stripe", cell: (l) => (l.stripe_charging ? "Ready" : "Not ready") },
  { label: "Requested", cell: (l) => formatDateTime(l.signed_at) },
  { label: "Decided", cell: (l) => (l.decided_at ? formatDateTime(l.decided_at) : null) },
  { label: "Decided by", cell: (l) => l.decided_by_email },
];

const words = (l: AdminCreditLine) => [l.place_name, requestState(l).word, l.signed_by_email, l.decided_by_email];

export function RequestsTab({ lines, changed }: { lines: AdminCreditLine[]; changed: (message: string) => Promise<void> }) {
  const [open, setOpen] = useState<AdminCreditLine | null>(null);
  return (
    <>
      <ObjectTable
        icon={<HandCoinsIcon aria-hidden />}
        title="Requests"
        rows={requestsInOrder(lines)}
        rowKey={(l) => l.id}
        columns={COLUMNS}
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
        empty="No place has asked for a balance limit yet."
        loadError={null}
      />
      {open ? <RequestDialog key={open.id} l={open} lines={lines} changed={changed} onClose={() => setOpen(null)} /> : null}
    </>
  );
}

function RequestDialog({ l, lines, changed, onClose }: { l: AdminCreditLine; lines: AdminCreditLine[]; changed: (message: string) => Promise<void>; onClose: () => void }) {
  const [note, setNote] = useState("");
  const waiting = requestState(l).word === "Waiting";
  const block = approveBlock(l);

  const decide = async (action: "approve" | "reject") => {
    const refusal = noteRefusal(action, note);
    if (refusal) throw new Error(refusal);
    // Only a rejection carries the note: the place reads it as the reason.
    const r = await decideCreditLine(l.id, action, action === "reject" ? note.trim() : null);
    if (!r.ok) throw new Error(r.error);
    onClose();
    await changed(
      action === "reject"
        ? `Rejected. ${l.place_name} sees your reason.`
        : `Approved. ${l.place_name}'s balance limit of ${asks(l)} ${r.live ? "is live" : "goes live once its Stripe account takes payments"}.`,
    );
  };

  // What approving does to the fee range the place has today.
  const newest = lines
    .filter((x) => x.place_id === l.place_id && x.status === "approved" && !x.ended_at && (x.fx_source === "ecb" || x.fx_source === "identity"))
    .sort((a, b) => b.signed_at.localeCompare(a.signed_at))[0];
  const moves = waiting && newest && (newest.fee_min_bps !== l.fee_min_bps || newest.fee_max_bps !== l.fee_max_bps);

  return (
    <ReviewDialog
      title={`${l.place_name}: ${asks(l)}`}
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
        <p>{`About ${money(l.local_cents, l.currency)} more than today. ${l.stripe_charging ? "Approved, it goes live now at today's rate." : "Approved, it goes live once the place's Stripe account takes payments, at that day's rate."} The owner is emailed. A limit cannot be lowered later.`}</p>
      ) : null}
      {block && waiting ? <Notice tone="warning">{`${block}, so it can't be approved.`}</Notice> : null}
      {moves ? <Notice tone="warning">{`This moves the place's fee range from ${pct(newest.fee_min_bps)}–${pct(newest.fee_max_bps)} to ${pct(l.fee_min_bps)}–${pct(l.fee_max_bps)}.`}</Notice> : null}
      <div>{detailsBody(l, lines)}</div>
      {waiting ? <TextAreaField label="Reason, if you reject (the place sees it)" rows={2} maxLength={500} value={note} onChange={setNote} /> : null}
    </ReviewDialog>
  );
}
