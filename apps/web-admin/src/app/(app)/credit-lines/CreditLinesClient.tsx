"use client";

// Revisions › Approvals (MESITA-5409, MESITA-7407: places ask for a balance
// limit once they accepted the terms; Mesita approves or rejects it here).
//
// Requests: Waiting first (Details · Approve · Reject, reason required), then
// Live (approved ones waiting for Stripe among them), then History (rejected,
// withdrawn, ended), then Grant balance limit, the escape hatch. A limit only
// grows: nothing here lowers or ends one. All places: every place with a Stripe
// account and its limit, Mesita's two switches per place (MESITA-5724,
// PlaceActions.tsx), Close place and the Statement of what it owes
// (MESITA-5735). Closures (MESITA-7097, ClosuresTab.tsx).
//
// The decision log (MESITA-5690): Live and History say who decided and when,
// with the note; a waiting request's details list the limits the place got
// before, so they add up to the place's outstanding (MESITA-5906).
//
// Stacked rows below md, tables from md (MESITA-5696); the page loads in bones
// (loading.tsx) and a failed read offers Reload.

import { Fragment, useState } from "react";
import { ClockIcon, HandCoinsIcon, ListChecksIcon, PlusCircleIcon } from "@phosphor-icons/react";
import {
  Button,
  Chip,
  ChoicePill,
  ConfirmDialog,
  EmptyState,
  Notice,
  SectionCard,
  SelectField,
  TBody,
  TextAreaField,
  TextField,
  THead,
  Table,
  Td,
  Th,
  Tr,
} from "@/components/admin-ui";
import { formatDateTime, money } from "@/lib/format";
import { decideCreditLine, grantCreditLine, listCreditLines, type AdminCreditLine, type CreditLinesData } from "./actions";
import { AllPlacesTab } from "./AllPlacesTab";
import { ClosuresTab } from "./ClosuresTab";
import { detailsBody as lineDetails, meta } from "./CreditLineDetails";
import { approveBlock, asks, awaitingStripe, decisionLog, logText, noteRefusal, pct, source } from "./credit-lines-model";

type Ask =
  | { action: "approve" | "reject"; line: AdminCreditLine }
  | { action: "grant"; placeId: string; placeName: string; currency: string; cents: number; limit: number | null };

export function CreditLinesClient({
  initial,
  loadError,
  initialTab,
}: {
  initial: CreditLinesData | null;
  loadError: string | null;
  initialTab: "requests" | "all" | "closures";
}) {
  const [data, setData] = useState(initial);
  const [tab, setTab] = useState(initialTab);
  const [open, setOpen] = useState<string | null>(null);
  const [asking, setAsking] = useState<Ask | null>(null);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [grantPlace, setGrantPlace] = useState("");
  const [grantAmount, setGrantAmount] = useState("");
  const [grantNote, setGrantNote] = useState("");
  const [statementOf, setStatementOf] = useState<string | null>(null);
  // The re-read after a change failed: the change saved, the list did not move.
  const [stale, setStale] = useState<string | null>(null);

  const reload = async () => {
    const next = await listCreditLines().catch((e) => ({
      ok: false as const,
      error: e instanceof Error ? e.message : String(e),
    }));
    if (next.ok) {
      setData(next);
      setStale(null);
    } else {
      setStale(`The change saved, but the list could not be read again (${next.error}). What you see may be out of date: reload the page.`);
    }
  };

  const lines = data?.lines ?? [];
  // MESITA-7123: every request of a Commerce account that is not open is history.
  const past = (l: AdminCreditLine) => (l.commerce_account_status ?? "open") !== "open";
  const pending = lines.filter((l) => l.status === "pending" && !past(l));
  const live = lines.filter((l) => l.status === "approved" && !l.ended_at && !past(l));
  const history = lines.filter((l) => l.status === "rejected" || l.status === "withdrawn" || l.ended_at || past(l));

  const confirm = async () => {
    if (!asking) return;
    setError(null);
    setDone(null);
    setBusy(true);
    try {
      if (asking.action === "grant") {
        const r = await grantCreditLine(asking.placeId, asking.cents, grantNote.trim());
        if (!r.ok) return setError(r.error);
        setDone(`Granted. ${asking.placeName}'s limit is ${money(r.limit_after_cents, asking.currency)}.`);
        setGrantAmount("");
        setGrantNote("");
      } else {
        const refusal = noteRefusal(asking.action, note);
        if (refusal) return setError(refusal);
        const r = await decideCreditLine(asking.line.id, asking.action, note.trim() || null);
        if (!r.ok) return setError(r.error);
        setDone(
          asking.action === "reject"
            ? `Rejected. ${asking.line.place_name} sees your reason.`
            : `Approved. ${asking.line.place_name}'s balance limit of ${asks(asking.line)} ${r.live ? "is live" : "goes live once its Stripe account takes payments"}.`,
        );
      }
      setAsking(null);
      setNote("");
      await reload();
    } finally {
      setBusy(false);
    }
  };

  // The design pass (MESITA-5696): below md each request, line and place is
  // one stacked row, so nothing scrolls sideways at 375 px; from md the wide
  // tables scroll inside their card. Both read the same parts below.

  const detailsBody = (l: AdminCreditLine) => lineDetails(l, lines);

  const toggle = (l: AdminCreditLine) => setOpen(open === l.id ? null : l.id);
  // A line's details render once per layout (stacked below md, the table from
  // md), so each toggle names its own panel.
  type Where = "row" | "table";
  const panelId = (l: AdminCreditLine, where: Where) => `credit-line-details-${where}-${l.id}`;
  const toggleProps = (l: AdminCreditLine, where: Where) => ({
    "aria-expanded": open === l.id,
    "aria-controls": open === l.id ? panelId(l, where) : undefined,
  });

  /** The request's state as a chip: waiting, live, or the last decision. */
  const stateChip = (l: AdminCreditLine, kind: "pending" | "live" | "history") => {
    if (kind === "pending") return <Chip tone="warning">Waiting</Chip>;
    if (kind === "live") return awaitingStripe(l) ? <Chip tone="warning">Waiting for Stripe</Chip> : <Chip tone="success">Live</Chip>;
    const word = decisionLog(l).at(-1)?.word ?? "—";
    return <Chip tone={word === "Rejected" ? "danger" : "neutral"}>{word}</Chip>;
  };

  const stripeChip = (l: AdminCreditLine) =>
    l.stripe_charging ? <Chip tone="success">Ready</Chip> : <Chip tone="warning">Not ready</Chip>;

  const usedOf = (l: AdminCreditLine) => (l.limit_cents ? `${Math.round((l.outstanding_cents / l.limit_cents) * 100)}%` : "—");

  /** Approve · Reject on a waiting request; on any other, its state and last decision. */
  const decide = (l: AdminCreditLine, kind: "pending" | "live" | "history", where: Where) => {
    if (kind === "pending") {
      const block = approveBlock(l);
      return (
        <div className="flex flex-col gap-1">
          <div className="flex flex-wrap gap-2 md:justify-end">
            <Button tone="ghost" size="sm" {...toggleProps(l, where)} onClick={() => toggle(l)}>
              {open === l.id ? "Hide details" : "Details"}
            </Button>
            <Button size="sm" disabled={!!block} title={block ?? undefined} onClick={() => { setError(null); setDone(null); setNote(""); setAsking({ action: "approve", line: l }); }}>Approve</Button>
            <Button tone="secondary" size="sm" onClick={() => { setError(null); setDone(null); setNote(""); setAsking({ action: "reject", line: l }); }}>Reject</Button>
          </div>
          {block ? <div className="text-muted-foreground text-xs">{block}</div> : null}
        </div>
      );
    }
    const last = decisionLog(l).at(-1);
    return (
      <div className="flex flex-col gap-1 md:items-end">
        <span className="hidden md:inline-flex">{stateChip(l, kind)}</span>
        {last ? (
          <div className="text-muted-foreground text-xs break-words">
            <div>{logText(last)}</div>
            {last.note ? <div>{last.note}</div> : null}
          </div>
        ) : null}
      </div>
    );
  };

  /** One line as a stacked row, below md. */
  const lineRow = (l: AdminCreditLine, kind: "pending" | "live" | "history") => (
    <li key={l.id} className="flex flex-col gap-3 py-4 first:pt-0 last:pb-0">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="font-semibold break-words">{l.place_name || l.place_id}</div>
          <div className="font-semibold tabular-nums">{asks(l)}</div>
        </div>
        {stateChip(l, kind)}
      </div>
      {meta([
        ["Adds", money(l.local_cents, l.currency)],
        ["Rate (date)", source(l)],
        ["Requested", formatDateTime(l.signed_at)],
        ["Current limit", money(l.limit_cents, l.place_currency)],
        ["Used", usedOf(l)],
        ["Stripe", stripeChip(l)],
      ])}
      {decide(l, kind, "row")}
      {kind === "pending" ? null : (
        <Button tone="ghost" size="sm" className="-ml-3 self-start" {...toggleProps(l, "row")} onClick={() => toggle(l)}>
          {open === l.id ? "Hide details" : "Details"}
        </Button>
      )}
      {open === l.id ? <div id={panelId(l, "row")} className="bg-muted/40 rounded-xl p-4">{detailsBody(l)}</div> : null}
    </li>
  );

  const table = (list: AdminCreditLine[], kind: "pending" | "live" | "history") =>
    list.length === 0 ? (
      <EmptyState>{kind === "pending" ? "No requests waiting." : kind === "live" ? "No live balance limits." : "Nothing yet."}</EmptyState>
    ) : (
      <>
        <ul className="divide-border flex flex-col divide-y md:hidden">{list.map((l) => lineRow(l, kind))}</ul>
        <div className="hidden md:block">
          <Table className="min-w-[1000px]">
            <THead>
              <Tr>
                <Th>Place</Th>
                <Th numeric>Balance limit</Th>
                <Th numeric>Adds</Th>
                <Th>Rate (date)</Th>
                <Th>Requested</Th>
                <Th>Stripe</Th>
                <Th numeric>Current limit</Th>
                <Th numeric>Used</Th>
                <Th numeric>{kind === "pending" ? "Decide" : "Status"}</Th>
              </Tr>
            </THead>
            <TBody>
              {list.map((l) => (
                <Fragment key={l.id}>
                  <Tr>
                    <Td className="align-top font-semibold">
                      <div className="break-words">{l.place_name || l.place_id}</div>
                      {kind === "pending" ? null : (
                        <Button tone="ghost" size="sm" className="-ml-3" {...toggleProps(l, "table")} onClick={() => toggle(l)}>
                          {open === l.id ? "Hide details" : "Details"}
                        </Button>
                      )}
                    </Td>
                    <Td numeric className="align-top font-semibold whitespace-nowrap">{asks(l)}</Td>
                    <Td numeric className="align-top whitespace-nowrap">{money(l.local_cents, l.currency)}</Td>
                    <Td className="align-top whitespace-nowrap">{source(l)}</Td>
                    <Td className="align-top whitespace-nowrap">{formatDateTime(l.signed_at)}</Td>
                    <Td className="align-top">{stripeChip(l)}</Td>
                    <Td numeric className="align-top">{money(l.limit_cents, l.place_currency)}</Td>
                    <Td numeric className="align-top whitespace-nowrap">{usedOf(l)}</Td>
                    <Td numeric className="align-top">{decide(l, kind, "table")}</Td>
                  </Tr>
                  {open === l.id ? (
                    <Tr id={panelId(l, "table")}>
                      <Td colSpan={9} className="bg-muted/40">{detailsBody(l)}</Td>
                    </Tr>
                  ) : null}
                </Fragment>
              ))}
            </TBody>
          </Table>
        </div>
      </>
    );

  const grantTarget = data?.places.find((p) => p.place_id === grantPlace) ?? null;
  const grantCents = Math.round(Number(grantAmount.replace(/,/g, "")) * 100);
  const grantValid = !!grantTarget && Number.isFinite(grantCents) && grantCents > 0 && grantNote.trim().length > 0;

  const askBody = () => {
    if (!asking) return null;
    if (asking.action === "grant") {
      return (
        <p className="text-sm">
          {`${asking.placeName}: ${money(asking.cents, asking.currency)} more, live at once. The limit goes from ${money(asking.limit, asking.currency)} to ${money((asking.limit ?? 0) + asking.cents, asking.currency)}. It never changes the place's fee.`}
        </p>
      );
    }
    const l = asking.line;
    if (asking.action === "approve") {
      const others = live.filter((x) => x.place_id === l.place_id && (x.fx_source === "ecb" || x.fx_source === "identity"));
      const newest = others.sort((a, b) => b.signed_at.localeCompare(a.signed_at))[0];
      const moves = newest && (newest.fee_min_bps !== l.fee_min_bps || newest.fee_max_bps !== l.fee_max_bps);
      return (
        <div className="flex flex-col gap-2 text-sm">
          <p>{`${l.place_name}: a balance limit of ${asks(l)}, about ${money(l.local_cents, l.currency)} more than today. ${l.stripe_charging ? "It goes live now, at today's rate." : "It goes live once the place's Stripe account takes payments, at that day's rate."} The owner is emailed. A limit cannot be lowered later.`}</p>
          {moves ? <Notice tone="warning">{`This moves the place's fee range from ${pct(newest.fee_min_bps)}–${pct(newest.fee_max_bps)} to ${pct(l.fee_min_bps)}–${pct(l.fee_max_bps)}.`}</Notice> : null}
        </div>
      );
    }
    return (
        <div className="flex flex-col gap-2 text-sm">
          <p>{`${l.place_name}'s request for ${asks(l)} is rejected. The place sees your reason${l.raises_from_usd_cents ? ` and keeps its limit of ${money(l.raises_from_usd_cents, "USD")}` : ""}.`}</p>
          <TextAreaField label="Reason (the place sees it)" rows={3} maxLength={500} value={note} onChange={setNote} />
        </div>
      );
  };

  const changed = async (message: string) => { setDone(message); await reload(); };

  if (!data) {
    return (
      <>
        <Notice>{`Couldn't load the requests: ${loadError ?? "unknown error"}`}</Notice>
        <EmptyState action={<Button tone="secondary" onClick={() => window.location.reload()}>Reload</Button>}>
          Nothing here can be decided until the list loads.
        </EmptyState>
      </>
    );
  }

  return (
    <>
      {done ? <Notice tone="success">{done}</Notice> : null}
      {stale ? <Notice tone="warning">{stale}</Notice> : null}
      <div className="flex flex-wrap items-center gap-2">
        <ChoicePill active={tab === "requests"} onClick={() => setTab("requests")}>Requests</ChoicePill>
        <ChoicePill active={tab === "all"} onClick={() => setTab("all")}>All places</ChoicePill>
        <ChoicePill active={tab === "closures"} onClick={() => setTab("closures")}>Closures</ChoicePill>
        {data.test_mode ? <Chip tone="warning">Test mode</Chip> : null}
      </div>

      {tab === "requests" ? (
        <>
          <SectionCard icon={<ClockIcon aria-hidden />} title="Waiting" subtitle="Places asking for a balance limit, or a higher one. Approving works before their Stripe is ready: the limit goes live once it is.">
            <div>{table(pending, "pending")}</div>
          </SectionCard>
          <SectionCard icon={<HandCoinsIcon aria-hidden />} title="Live" subtitle="What each place can have outstanding today. One waiting for Stripe adds nothing yet.">
            <div>{table(live, "live")}</div>
          </SectionCard>
          <SectionCard icon={<ListChecksIcon aria-hidden />} title="History" subtitle="Rejected, withdrawn and ended.">
            <div>{table(history, "history")}</div>
          </SectionCard>
          <SectionCard icon={<PlusCircleIcon aria-hidden />} title="Grant balance limit" subtitle="Adds any amount in the place's own currency, live at once. It never changes the place's fee. A note is required.">
            <div className="grid gap-4 sm:grid-cols-3">
              <SelectField label="Place" value={grantPlace} onChange={setGrantPlace}>
                <option value="">Choose a place</option>
                {data.places.map((p) => (
                  <option key={p.place_id} value={p.place_id}>{`${p.place_name || p.place_id} (${p.currency})`}</option>
                ))}
              </SelectField>
              <TextField label={`Amount${grantTarget ? ` (${grantTarget.currency})` : ""}`} inputMode="decimal" value={grantAmount} onChange={setGrantAmount} placeholder="10,000" />
              <TextField label="Note" value={grantNote} onChange={setGrantNote} maxLength={500} placeholder="Why" />
            </div>
            <div className="mt-4 flex justify-end">
              <Button
                disabled={!grantValid}
                onClick={() => {
                  if (!grantTarget) return;
                  setError(null);
                  setDone(null);
                  setAsking({ action: "grant", placeId: grantTarget.place_id, placeName: grantTarget.place_name, currency: grantTarget.currency, cents: grantCents, limit: grantTarget.limit_cents });
                }}
              >
                Grant
              </Button>
            </div>
          </SectionCard>
        </>
      ) : tab === "closures" ? (
        <ClosuresTab />
      ) : (
        <AllPlacesTab data={data} statementOf={statementOf} setStatementOf={setStatementOf} changed={changed} />
      )}

      <ConfirmDialog
        open={asking !== null}
        busy={busy}
        error={error}
        danger={asking?.action === "reject"}
        title={
          asking?.action === "approve" ? "Approve this balance limit?"
            : asking?.action === "reject" ? "Reject this request?"
            : "Grant this balance limit?"
        }
        body={askBody()}
        confirmLabel={asking?.action === "approve" ? "Approve" : asking?.action === "reject" ? "Reject" : "Grant"}
        onConfirm={confirm}
        onCancel={() => setAsking(null)}
      />
    </>
  );
}
