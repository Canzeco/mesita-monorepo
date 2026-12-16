"use client";

// Places › Credit lines (MESITA-5409, Pato 2026-12-01: places request a
// credit line once Stripe charges; Mesita approves or rejects it here, with
// no second signature).
//
// Lines tab: Pending first (Details · Approve · Reject, a row expands to the
// risk signals and the request's questionnaire answers, read only,
// MESITA-5648; Reject, reason required), then Live lines (End, note required), then History (rejected,
// withdrawn, ended), then Grant credit line, the escape hatch. All places tab:
// every place with a Stripe account and its limit (it replaces Credits Limit).
//
// The decision log (MESITA-5690): Live and History say who decided each line
// and when, with the note; a pending request's details list the place's
// earlier lines with what each one holds, and what no live line holds, so
// they add up to the place's outstanding (MESITA-5906). Read only.
//
// All places carries Mesita's two switches per place, Vouchers and Pay Bill
// (MESITA-5724, PlaceActions.tsx), Close place and the Statement of what
// it owes, guest by guest, with a CSV (MESITA-5735).
//
// Closures (MESITA-7097, ClosuresTab.tsx): reported places and closed
// places.
//
// The design pass (MESITA-5696): stacked rows below md, tables from md; each
// line's state as a chip; the confirmation of a decision reads as success;
// the page loads in bones (loading.tsx) and a failed read offers Reload.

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
import { approveBlock, awaitingOwner, decisionLog, logText, noteRefusal, pct, source } from "./credit-lines-model";

type Ask =
  | { action: "approve" | "reject" | "end"; line: AdminCreditLine }
  | { action: "grant"; placeId: string; placeName: string; currency: string; cents: number; limit: number | null };

export function CreditLinesClient({
  initial,
  loadError,
  initialTab,
}: {
  initial: CreditLinesData | null;
  loadError: string | null;
  initialTab: "lines" | "all" | "closures";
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
  // MESITA-7123: every line of a Commerce account that is not open is history.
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
        const word = asking.action === "approve" ? "Approved" : asking.action === "reject" ? "Rejected" : "Ended";
        // The limit is the place's, in the place's currency, not the line's.
        setDone(`${word}. ${asking.line.place_name}'s limit: ${money(r.limit_before_cents, asking.line.place_currency)} → ${money(r.limit_after_cents, asking.line.place_currency)}.`);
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

  /** The line's state as a chip: a request, a live line, or the last decision. */
  const stateChip = (l: AdminCreditLine, kind: "pending" | "live" | "history") => {
    if (kind === "pending") return <Chip tone="warning">Pending</Chip>;
    // MESITA-6751: approved, waiting for the owner's acceptance: not live yet.
    if (kind === "live") return awaitingOwner(l) ? <Chip tone="warning">Waiting for owner</Chip> : <Chip tone="success">Live</Chip>;
    const word = decisionLog(l).at(-1)?.word ?? "—";
    return <Chip tone={word === "Rejected" ? "danger" : "neutral"}>{word}</Chip>;
  };

  const stripeChip = (l: AdminCreditLine) =>
    l.stripe_charging ? <Chip tone="success">Charging</Chip> : <Chip tone="warning">Not charging</Chip>;

  const usedOf = (l: AdminCreditLine) => (l.limit_cents ? `${Math.round((l.outstanding_cents / l.limit_cents) * 100)}%` : "—");

  /** Approve · Reject (a request), End (a live line); with the answers beside them. */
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
        {kind === "live" ? (
          <Button tone="secondary" size="sm" onClick={() => { setError(null); setDone(null); setNote(""); setAsking({ action: "end", line: l }); }}>End</Button>
        ) : (
          <span className="hidden md:inline-flex">{stateChip(l, kind)}</span>
        )}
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
          <div className="tabular-nums">
            {l.usd_cents === null ? null : <span className="font-semibold">{`${money(l.usd_cents, "USD")} · `}</span>}
            <span className={l.usd_cents === null ? "font-semibold" : "text-muted-foreground"}>{money(l.local_cents, l.currency)}</span>
          </div>
        </div>
        {stateChip(l, kind)}
      </div>
      {meta([
        ["Rate (date)", source(l)],
        ["Signed", formatDateTime(l.signed_at)],
        ["Current limit", money(l.limit_cents, l.place_currency)],
        ["Used", usedOf(l)],
        ["Stripe", stripeChip(l)],
      ])}
      {decide(l, kind, "row")}
      {kind === "pending" ? null : (
        <Button tone="ghost" size="sm" className="-ml-3 self-start" {...toggleProps(l, "row")} onClick={() => toggle(l)}>
          {open === l.id ? "Hide details" : "Risk, answers and details"}
        </Button>
      )}
      {open === l.id ? <div id={panelId(l, "row")} className="bg-muted/40 rounded-xl p-4">{detailsBody(l)}</div> : null}
    </li>
  );

  const table = (list: AdminCreditLine[], kind: "pending" | "live" | "history") =>
    list.length === 0 ? (
      <EmptyState>{kind === "pending" ? "No requests waiting." : kind === "live" ? "No live credit lines." : "Nothing yet."}</EmptyState>
    ) : (
      <>
        <ul className="divide-border flex flex-col divide-y md:hidden">{list.map((l) => lineRow(l, kind))}</ul>
        <div className="hidden md:block">
          <Table className="min-w-[900px]">
            <THead>
              <Tr>
                <Th>Place</Th>
                <Th numeric>US$ / local</Th>
                <Th>Rate (date)</Th>
                <Th>Signed</Th>
                <Th>Stripe</Th>
                <Th numeric>Current limit</Th>
                <Th numeric>Used</Th>
                <Th numeric>{kind === "history" ? "Status" : "Decide"}</Th>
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
                          {open === l.id ? "Hide details" : "Risk, answers and details"}
                        </Button>
                      )}
                    </Td>
                    <Td numeric className="align-top">
                      <div>{l.usd_cents === null ? "—" : money(l.usd_cents, "USD")}</div>
                      <div className="text-muted-foreground text-xs">{money(l.local_cents, l.currency)}</div>
                    </Td>
                    <Td className="align-top whitespace-nowrap">{source(l)}</Td>
                    <Td className="align-top whitespace-nowrap">{formatDateTime(l.signed_at)}</Td>
                    <Td className="align-top">{stripeChip(l)}</Td>
                    <Td numeric className="align-top">{money(l.limit_cents, l.place_currency)}</Td>
                    <Td numeric className="align-top whitespace-nowrap">{usedOf(l)}</Td>
                    <Td numeric className="align-top">{decide(l, kind, "table")}</Td>
                  </Tr>
                  {open === l.id ? (
                    <Tr id={panelId(l, "table")}>
                      <Td colSpan={8} className="bg-muted/40">{detailsBody(l)}</Td>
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
          {`${asking.placeName}: a granted line of ${money(asking.cents, asking.currency)}, live at once. The limit goes from ${money(asking.limit, asking.currency)} to ${money((asking.limit ?? 0) + asking.cents, asking.currency)}. It never changes the place's fee.`}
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
          <p>{`${l.place_name}: ${l.usd_cents === null ? money(l.local_cents, l.currency) : `${money(l.usd_cents, "USD")} (about ${money(l.local_cents, l.currency)} at the request's rate, ${l.fx_rate})`}. It goes live when the owner accepts it, at that day's rate; the owner is emailed.`}</p>
          {moves ? <Notice tone="warning">{`This line moves the place's fee range from ${pct(newest.fee_min_bps)}–${pct(newest.fee_max_bps)} to ${pct(l.fee_min_bps)}–${pct(l.fee_max_bps)}.`}</Notice> : null}
        </div>
      );
    }
    if (asking.action === "reject") {
      return (
        <div className="flex flex-col gap-2 text-sm">
          <p>{`${l.place_name}'s request for ${money(l.local_cents, l.currency)} is rejected. The place sees your reason.`}</p>
          <TextAreaField label="Reason (the place sees it)" rows={3} maxLength={500} value={note} onChange={setNote} />
        </div>
      );
    }
    // The limit is in the place's currency. A line signed in another currency
    // does not count toward it, so ending one subtracts nothing.
    const sameCurrency = l.currency === l.place_currency;
    const after = (l.limit_cents ?? 0) - l.local_cents;
    return (
      <div className="flex flex-col gap-2 text-sm">
        <p>
          {sameCurrency
            ? `Limit drops from ${money(l.limit_cents, l.place_currency)} to ${money(after, l.place_currency)}; new sales above ${money(after, l.place_currency)} are refused. Credit already sold stays honoured.`
            : `This line is in ${l.currency} and the place now sells in ${l.place_currency}, so the line no longer counts toward the place's limit of ${money(l.limit_cents, l.place_currency)}. Ending it leaves that limit as it is. Credit already sold stays honoured.`}
        </p>
        <TextAreaField label="Note (the place sees it)" rows={3} maxLength={500} value={note} onChange={setNote} />
      </div>
    );
  };

  const changed = async (message: string) => { setDone(message); await reload(); };

  if (!data) {
    return (
      <>
        <Notice>{`Couldn't load credit lines: ${loadError ?? "unknown error"}`}</Notice>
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
        <ChoicePill active={tab === "lines"} onClick={() => setTab("lines")}>Credit Lines</ChoicePill>
        <ChoicePill active={tab === "all"} onClick={() => setTab("all")}>All places</ChoicePill>
        <ChoicePill active={tab === "closures"} onClick={() => setTab("closures")}>Closures</ChoicePill>
        {data.test_mode ? <Chip tone="warning">Test mode</Chip> : null}
      </div>

      {tab === "lines" ? (
        <>
          <SectionCard icon={<ClockIcon aria-hidden />} title="Pending" subtitle="An approved line goes live once the owner accepts it, its amount fixed at that day's rate. Approve re-checks that the place's Stripe account charges and its currency is the line's.">
            <div className="mt-4">{table(pending, "pending")}</div>
          </SectionCard>
          <SectionCard icon={<HandCoinsIcon aria-hidden />} title="Live" subtitle="Each place's lines fill oldest first. Ending one drops the limit at once. A line waiting for the owner adds nothing until accepted; End withdraws the approval.">
            <div className="mt-4">{table(live, "live")}</div>
          </SectionCard>
          <SectionCard icon={<ListChecksIcon aria-hidden />} title="History" subtitle="Rejected, withdrawn and ended lines.">
            <div className="mt-4">{table(history, "history")}</div>
          </SectionCard>
          <SectionCard icon={<PlusCircleIcon aria-hidden />} title="Grant credit line" subtitle="Any amount in the place's own currency, live at once. It never changes the place's fee. A note is required.">
            <div className="mt-4 grid gap-4 sm:grid-cols-3">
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
                Grant credit line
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
        danger={asking?.action === "end" || asking?.action === "reject"}
        title={
          asking?.action === "approve" ? "Approve this credit line?"
            : asking?.action === "reject" ? "Reject this request?"
            : asking?.action === "end" ? "End this credit line?"
            : "Grant a credit line?"
        }
        body={askBody()}
        confirmLabel={asking?.action === "approve" ? "Approve" : asking?.action === "reject" ? "Reject" : asking?.action === "end" ? "End line" : "Grant"}
        onConfirm={confirm}
        onCancel={() => setAsking(null)}
      />
    </>
  );
}
