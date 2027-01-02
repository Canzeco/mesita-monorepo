"use client";

// Approvals › All places › Manage › Advances (MESITA-7725): what Mesita paid a
// place up front and the credit it bought. Read when it opens. Record an
// advance, pause, resume or close one. Nothing here moves money: recording
// stores what was already paid by bank. Drawn only while the
// `mesita_capital` flag is on.

import { useEffect, useState } from "react";
import { Button, Chip, ConfirmDialog, EmptyState, Notice, Spinner, TBody, THead, Table, Td, TextAreaField, TextField, Th, Tr } from "@/components/admin-ui";
import { formatShortDate, money } from "@/lib/format";
import { toCents } from "../payments/pricing-rules";
import { readAdvances, recordAdvance, setAdvanceStatus } from "./advances-actions";
import {
  defaultFaceCents,
  limitRefusalText,
  payeeOf,
  REASON_MAX,
  recordRequest,
  REFERENCE_MAX,
  STATUS_CHIP,
  statusRequest,
  type Advance,
  type AdvancePlace,
  type AdvancesData,
  type StatusBody,
} from "./advances-model";

type Changed = (message: string) => Promise<void>;

export function AdvancesPanel({ placeId, placeName, currency, onChanged }: { placeId: string; placeName: string; currency: string; onChanged: Changed }) {
  const [data, setData] = useState<AdvancesData | null>(null);
  const [failed, setFailed] = useState<{ error: string; off: boolean } | null>(null);
  const [turn, setTurn] = useState(0);

  useEffect(() => {
    let live = true;
    // The call itself rejects on a lost connection or a page older than the
    // deployment. A failed re-read keeps the rows on screen, and an open
    // dialog with what was typed in it, under a notice.
    readAdvances(placeId)
      .catch((e) => ({ ok: false as const, error: e instanceof Error ? e.message : String(e), code: null }))
      .then((r) => {
        if (!live) return;
        if (r.ok) setData(r.data);
        setFailed(r.ok ? null : { error: r.error, off: r.code === "capital_off" });
      });
    return () => { live = false; };
  }, [placeId, turn]);

  const reread = () => setTurn((n) => n + 1);
  // A write re-reads this place's advances, then the page.
  const changed: Changed = async (message) => {
    reread();
    await onChanged(message);
  };

  if (failed?.off) return null;
  const notice = failed ? <Notice>{`Couldn't read the advances: ${failed.error}${data ? ". What you see may be out of date." : ""}`}</Notice> : null;
  if (!data) return notice ?? <Spinner label="Reading the advances" />;
  const d = data;
  const cur = currency.toUpperCase();
  const place = d.places.find((p) => p.place_id === placeId) ?? null;
  const advances = d.advances.filter((a) => a.place_id === placeId);

  return (
    <div className="flex flex-col gap-ds-md text-ds-subhead">
      {notice}
      <div className="flex flex-wrap items-start justify-between gap-ds-md">
        <div>
          {place ? (
            <div className="text-ds-muted tabular-nums">
              {`Growth capacity limit ${money(place.limit_cents, cur)} · Open face ${money(place.open_face_cents, cur)} · Room for a new advance ${money(place.max_face_cents, cur)}`}
            </div>
          ) : null}
        </div>
        <RecordAdvance placeId={placeId} placeName={placeName} currency={cur} place={place} onChanged={changed} reread={reread} />
      </div>
      {advances.length === 0 ? (
        <EmptyState>No advance is recorded for this place.</EmptyState>
      ) : (
        <Table className="min-w-[640px]">
          <THead>
            <Tr>
              <Th>Recorded</Th>
              <Th numeric>Paid</Th>
              <Th numeric>Face</Th>
              <Th numeric>Sold</Th>
              <Th numeric>Left</Th>
              <Th>Status</Th>
              <Th numeric>
                <span className="sr-only">Action</span>
              </Th>
            </Tr>
          </THead>
          <TBody>
            {advances.map((a) => (
              <Tr key={a.id}>
                <Td>
                  <div className="whitespace-nowrap">{formatShortDate(a.created_at)}</div>
                  <div className="text-ds-muted [overflow-wrap:anywhere]">{a.paid_reference}</div>
                  <div className="text-ds-muted [overflow-wrap:anywhere]">{`Paid to ${a.payee_stripe_account_id}`}</div>
                </Td>
                <Td numeric className="whitespace-nowrap">{money(a.paid_cents, cur)}</Td>
                <Td numeric className="whitespace-nowrap">{money(a.face_cents, cur)}</Td>
                <Td numeric className="whitespace-nowrap">{money(a.sold_cents, cur)}</Td>
                <Td numeric className="whitespace-nowrap">{money(a.remaining_face_cents, cur)}</Td>
                <Td>
                  <Chip tone={STATUS_CHIP[a.status]?.tone ?? "neutral"}>{STATUS_CHIP[a.status]?.word ?? a.status}</Chip>
                  {a.closed_reason ? <div className="text-ds-muted [overflow-wrap:anywhere]">{a.closed_reason}</div> : null}
                </Td>
                <Td numeric>
                  <AdvanceActions a={a} placeName={placeName} currency={cur} onChanged={changed} />
                </Td>
              </Tr>
            ))}
          </TBody>
        </Table>
      )}
    </div>
  );
}

/** Mesita paid the place; this stores it and opens the face. The one payee
 *  is the place's own Stripe account, shown here and sent as shown: without
 *  one nothing is recorded (MESITA-7767). What was typed stays until it is
 *  recorded, so a retry sends the same reference and the server can refuse it
 *  as a duplicate. */
function RecordAdvance({ placeId, placeName, currency, place, onChanged, reread }: { placeId: string; placeName: string; currency: string; place: AdvancePlace | null; onChanged: Changed; reread: () => void }) {
  const [asking, setAsking] = useState(false);
  const [paid, setPaid] = useState("");
  const [face, setFace] = useState("");
  const [reference, setReference] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const paidCents = toCents(paid);
  const payee = payeeOf(place);

  const open = () => {
    setError(null);
    setAsking(true);
  };
  const confirm = async () => {
    const built = recordRequest(placeId, paid, face, reference, payee.ok ? payee.account : null);
    if (!built.ok) return setError(built.error);
    setError(null);
    setBusy(true);
    try {
      const r = await recordAdvance(built.body).catch(() => null);
      // No answer, or the server failed: it may have been stored.
      if (!r || (!r.ok && r.unknown)) {
        reread();
        return setError("It is not known whether this was recorded. Check the list before you try again.");
      }
      if (!r.ok) {
        // The place's Stripe account changed under the dialog: read it again.
        if (r.code === "payee_mismatch" || r.code === "payee_not_confirmed" || r.code === "no_payee_account") reread();
        return setError(r.limit ? limitRefusalText(r.limit, currency) : r.error);
      }
      setAsking(false);
      setPaid("");
      setFace("");
      setReference("");
      await onChanged(`Recorded. ${placeName} has ${money(built.body.face_cents, currency)} of credit recorded for the ${money(built.body.paid_cents, currency)} Mesita paid.`);
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <Button tone="secondary" size="sm" onClick={open}>Record an advance</Button>
      <ConfirmDialog
        open={asking}
        busy={busy}
        error={error}
        title={`Record an advance to ${placeName}?`}
        body={
          <div className="flex flex-col gap-ds-md text-ds-subhead">
            <p>{`Only when Mesita already paid ${placeName} by bank. This stores the payment and opens the face. No money moves here, and the amounts and the reference can't be changed later.`}</p>
            {payee.ok ? (
              <p className="[overflow-wrap:anywhere]">{`Paid to: ${placeName}'s own Stripe account, ${payee.account}. An advance has this one payee, and it can't be changed later.`}</p>
            ) : (
              <Notice>{payee.error}</Notice>
            )}
            {place ? <p className="text-ds-muted">{`The most a new face can be: ${money(place.max_face_cents, currency)}.`}</p> : null}
            <TextField label={`Amount paid (${currency})`} inputMode="decimal" autoComplete="off" value={paid} onChange={setPaid} />
            <TextField
              label={`Face (${currency})`}
              inputMode="decimal"
              autoComplete="off"
              value={face}
              onChange={setFace}
              placeholder={paidCents ? `${money(defaultFaceCents(paidCents), currency)}, twice what was paid` : "Twice what was paid"}
            />
            <TextField label="Bank reference" autoComplete="off" maxLength={REFERENCE_MAX} value={reference} onChange={setReference} />
          </div>
        }
        confirmLabel="Record it"
        onConfirm={confirm}
        onCancel={() => setAsking(false)}
      />
    </>
  );
}

const ACTION_COPY: Record<StatusBody["action"], { button: string; title: string; label: string; done: string }> = {
  pause: { button: "Pause", title: "Pause this advance?", label: "Reason (optional)", done: "is paused until you resume it" },
  resume: { button: "Resume", title: "Resume this advance?", label: "Reason (optional)", done: "is open again" },
  close: { button: "Close", title: "Close this advance for good?", label: "Reason (why Mesita closes it)", done: "is closed" },
};

/** Pause, resume and close, each behind a confirm. */
function AdvanceActions({ a, placeName, currency, onChanged }: { a: Advance; placeName: string; currency: string; onChanged: Changed }) {
  const [asking, setAsking] = useState<StatusBody["action"] | null>(null);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (a.status === "closed") return null;
  const left = money(a.remaining_face_cents, currency);

  const open = (action: StatusBody["action"]) => {
    setReason("");
    setError(null);
    setAsking(action);
  };
  // Only the confirm's own button reaches here, so a close is always confirmed.
  const confirm = async () => {
    if (!asking) return;
    const built = statusRequest(a.id, asking, reason, true);
    if (!built.ok) return setError(built.error);
    setError(null);
    setBusy(true);
    try {
      const r = await setAdvanceStatus(built.body);
      if (!r.ok) return setError(r.error);
      setAsking(null);
      await onChanged(`${placeName}'s advance of ${money(a.paid_cents, currency)} ${ACTION_COPY[built.body.action].done}.`);
    } finally {
      setBusy(false);
    }
  };
  const says =
    asking === "close"
      ? `Mesita gives up ${left} of face value: credit it paid for that will never be sold. The place owes nothing for it. Credit already sold stays the guests'. This can't be undone.`
      : asking === "pause"
      ? `Nothing is resold from it until you resume it. Credit already sold stays good, and ${left} of face stays.`
      : `It is open again, with ${left} of face left.`;

  return (
    <div className="flex flex-wrap justify-end gap-ds-sm">
      {a.status === "paused" ? (
        <Button tone="secondary" size="sm" onClick={() => open("resume")}>Resume</Button>
      ) : (
        <Button tone="secondary" size="sm" onClick={() => open("pause")}>Pause</Button>
      )}
      <Button tone="danger" size="sm" onClick={() => open("close")}>Close</Button>
      <ConfirmDialog
        open={asking !== null}
        busy={busy}
        error={error}
        danger={asking === "close"}
        title={asking ? ACTION_COPY[asking].title : ""}
        body={
          <div className="flex flex-col gap-ds-sm text-ds-subhead">
            <p>{says}</p>
            <TextAreaField label={asking ? ACTION_COPY[asking].label : ""} rows={2} maxLength={REASON_MAX} value={reason} onChange={setReason} />
          </div>
        }
        confirmLabel={asking ? ACTION_COPY[asking].button : ""}
        onConfirm={confirm}
        onCancel={() => setAsking(null)}
      />
    </div>
  );
}
