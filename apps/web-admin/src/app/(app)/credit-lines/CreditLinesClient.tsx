"use client";

// Manage › Credit lines (MESITA-5409, Pato 2026-12-01: places request a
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
// The design pass (MESITA-5696): stacked rows below md, tables from md; each
// line's state as a chip; the confirmation of a decision reads as success;
// the page loads in bones (loading.tsx) and a failed read offers Reload.

import { Fragment, useState } from "react";
import { ClockIcon, HandCoinsIcon, ListChecksIcon, PlusCircleIcon, StorefrontIcon } from "@phosphor-icons/react";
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
import { formatDateTime, formatShortDate, money } from "@/lib/format";
import { decideCreditLine, grantCreditLine, listCreditLines, type AdminCreditLine, type AdminCreditPlace, type CreditLinesData } from "./actions";
import { ClosePlace, PlaceActions, PlaceStatement } from "./PlaceActions";

/**
 * A request's questionnaire answers as the row reads them (MESITA-5648): each
 * question's label as it was asked, stored with the answer by the server
 * (MESITA-5598), and the answer as a person reads it. Null when the line
 * carries none: a request sent before the questionnaire, a carried-over or a
 * granted line. The average bill is stored as a bare whole number of the
 * line's currency and reads with it (MX$350).
 */
export function answersOf(raw: unknown, currency: string): { key: string; label: string; answer: string }[] | null {
  if (!Array.isArray(raw)) return null;
  const out: { key: string; label: string; answer: string }[] = [];
  for (const item of raw) {
    const a = (item ?? {}) as { key?: unknown; label?: unknown; value?: unknown; display?: unknown };
    if (typeof a.key !== "string" || !["string", "number", "boolean"].includes(typeof a.value)) continue;
    const answer = a.key === "average_bill" && typeof a.value === "number"
      ? money(a.value * 100, currency)
      : typeof a.display === "string" && a.display ? a.display : typeof a.value === "boolean" ? (a.value ? "Yes" : "No") : String(a.value);
    out.push({ key: a.key, label: typeof a.label === "string" && a.label ? a.label : a.key, answer });
  }
  return out.length ? out : null;
}

const pct = (bps: number) => `${(bps / 100).toFixed(bps % 100 === 0 ? 0 : 2)}%`;

function ageDays(iso: string): string {
  const d = Math.floor((Date.now() - Date.parse(iso)) / 86_400_000);
  return d < 1 ? "today" : d === 1 ? "1 day" : `${d} days`;
}

function source(l: AdminCreditLine): string {
  if (l.fx_source === "legacy") return "Carried over";
  if (l.fx_source === "manual") return "Granted";
  if (l.fx_source === "identity") return "USD";
  return `${l.fx_rate} (ECB, ${l.fx_date ? formatShortDate(l.fx_date) : "?"})`;
}

export type LogEntry = { word: string; by: string | null; at: string | null; note: string | null };

/**
 * What was decided about a line, in order (MESITA-5690): the decision
 * (approved, rejected, withdrawn, granted or carried over) and, for an ended
 * line, the end. Each entry holds what the line stores: a line decided before
 * the decider was kept, or by an account that is gone, has no name. A pending
 * request has none.
 */
/** MESITA-6751: an approved line the owner has not accepted yet (an older
 *  server sends no accepted_at: read as accepted). */
export const awaitingOwner = (l: Pick<AdminCreditLine, "status" | "ended_at" | "accepted_at">): boolean =>
  l.status === "approved" && !l.ended_at && l.accepted_at === null;

export function decisionLog(l: Pick<AdminCreditLine, "status" | "fx_source" | "decided_at" | "decision_note" | "ended_at" | "end_note" | "decided_by_email" | "ended_by_email" | "accepted_at" | "accepted_by_email">): LogEntry[] {
  if (l.status === "pending") return [];
  const word = l.status === "rejected" ? "Rejected"
    : l.status === "withdrawn" ? "Withdrawn"
    : l.fx_source === "manual" ? "Granted"
    : l.fx_source === "legacy" ? "Carried over"
    : "Approved";
  const log: LogEntry[] = [{ word, by: l.decided_by_email ?? null, at: l.decided_at, note: l.decision_note }];
  // MESITA-6751: a requested line is live from the owner's acceptance.
  if (l.status === "approved" && l.accepted_at && (l.fx_source === "ecb" || l.fx_source === "identity")) {
    log.push({ word: "Accepted", by: l.accepted_by_email ?? null, at: l.accepted_at, note: null });
  }
  if (l.ended_at) log.push({ word: "Ended", by: l.ended_by_email ?? null, at: l.ended_at, note: l.end_note });
  return log;
}

/** "Approved by pato@mesita.app, Dec 4, 2026, 3:10 PM": the name and the time only where stored. */
export function logText(e: LogEntry): string {
  return `${e.word}${e.by ? ` by ${e.by}` : ""}${e.at ? `, ${formatDateTime(e.at)}` : ""}`;
}

/**
 * Every line the place holds or held, oldest first (MESITA-5690): each
 * approved line, live or ended, other than the request itself. A rejected or
 * withdrawn request was never a line. Empty = this is the place's first
 * request.
 */
export function earlierLines<T extends Pick<AdminCreditLine, "id" | "place_id" | "status" | "signed_at">>(lines: T[], request: Pick<AdminCreditLine, "id" | "place_id">): T[] {
  return lines
    .filter((x) => x.place_id === request.place_id && x.id !== request.id && x.status === "approved")
    .sort((a, b) => a.signed_at.localeCompare(b.signed_at) || a.id.localeCompare(b.id));
}

/** Why Approve is off, or null. */
function approveBlock(l: AdminCreditLine): string | null {
  if (!l.stripe_charging) return "Stripe doesn't charge in this mode";
  if (l.place_currency !== l.currency) return `The place's currency is ${l.place_currency} now`;
  return null;
}

/**
 * Why this decision cannot be sent yet, or null. Reject and End each need a
 * note the place reads: the server refuses a reject without one with
 * `note_required` (MESITA-5550), and this says so before the click reaches it
 * (MESITA-5591).
 */
export function noteRefusal(action: "approve" | "reject" | "end", note: string): string | null {
  if (note.trim()) return null;
  if (action === "reject") return "Write the reason for the rejection. The place sees it.";
  if (action === "end") return "Write a note saying why the line ends.";
  return null;
}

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
  initialTab: "lines" | "all";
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
  const pending = lines.filter((l) => l.status === "pending");
  const live = lines.filter((l) => l.status === "approved" && !l.ended_at);
  const history = lines.filter((l) => l.status === "rejected" || l.status === "withdrawn" || l.ended_at);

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

  const group = (title: string, children: React.ReactNode) => (
    <div className="border-border mt-4 border-t pt-3 text-sm">
      <div className="type-eyebrow text-muted-foreground">{title}</div>
      {children}
    </div>
  );

  // Read only: nothing here edits an answer, and the table refuses an edit
  // anyway (trigger place_credit_lines_guard).
  const answers = (l: AdminCreditLine) => {
    const list = answersOf(l.questionnaire, l.currency);
    return group(
      "Questionnaire answers",
      list ? (
        <dl className="mt-2 grid grid-cols-1 gap-x-6 gap-y-3 sm:grid-cols-2">
          {list.map((a) => (
            <div key={a.key} className="min-w-0">
              <dt className="text-muted-foreground">{a.label}</dt>
              <dd className="break-words">{a.answer}</dd>
            </div>
          ))}
        </dl>
      ) : (
        <p className="text-muted-foreground mt-1">No answers</p>
      ),
    );
  };

  const decisions = (l: AdminCreditLine) => {
    const log = decisionLog(l);
    if (log.length === 0) return null;
    return group(
      "Decisions",
      <ul className="mt-2 flex flex-col gap-2">
        {log.map((e) => (
          <li key={e.word} className="min-w-0">
            <div className="break-words">{logText(e)}</div>
            {e.note ? <div className="text-muted-foreground break-words">{e.note}</div> : null}
          </li>
        ))}
      </ul>,
    );
  };

  // What Pato decides a new request with: each line the place already had,
  // and what it holds now (place_credit_line_chain, per live line), then
  // what no live line holds (MESITA-5906): the Used column plus that row is
  // the place's outstanding. A granted or carried-over line has no US$ size.
  const earlier = (l: AdminCreditLine) => {
    const list = earlierLines(lines, l);
    const size = (x: AdminCreditLine) => (x.usd_cents === null ? "—" : money(x.usd_cents, "USD"));
    const unlined = l.unlined_cents ?? 0;
    const unlinedText = "Held by no live line (an ended line's balance)";
    const state = (x: AdminCreditLine) =>
      x.ended_at ? <Chip>{`Ended ${formatShortDate(x.ended_at)}`}</Chip> : <Chip tone="success">Live</Chip>;
    return group(
      "Earlier lines",
      list.length === 0 ? (
        <p className="text-muted-foreground mt-1">First request</p>
      ) : (
        <>
          <ul className="divide-border mt-2 flex flex-col divide-y md:hidden">
            {list.map((x) => (
              <li key={x.id} className="flex flex-col gap-1 py-2">
                <div className="flex items-center justify-between gap-3">
                  <span className="font-semibold tabular-nums">{x.usd_cents === null ? money(x.local_cents, x.currency) : `${size(x)} · ${money(x.local_cents, x.currency)}`}</span>
                  {state(x)}
                </div>
                <div className="text-muted-foreground">{x.decided_at ? `Approved ${formatDateTime(x.decided_at)}` : "Approved"}</div>
                <div className="text-muted-foreground tabular-nums">{`Used ${money(x.used_cents ?? null, x.currency)} · Remaining ${money(x.remaining_cents ?? null, x.currency)}`}</div>
              </li>
            ))}
            {unlined > 0 ? (
              <li className="flex justify-between gap-3 py-2">
                <span className="text-muted-foreground">{unlinedText}</span>
                <span className="tabular-nums">{money(unlined, l.place_currency)}</span>
              </li>
            ) : null}
          </ul>
          <div className="mt-2 hidden md:block">
            <Table className="min-w-[640px]">
              <THead>
                <Tr>
                  <Th numeric>Size</Th>
                  <Th numeric>Local limit</Th>
                  <Th>Approved on</Th>
                  <Th numeric>Used</Th>
                  <Th numeric>Remaining</Th>
                  <Th>State</Th>
                </Tr>
              </THead>
              <TBody>
                {list.map((x) => (
                  <Tr key={x.id}>
                    <Td numeric>{size(x)}</Td>
                    <Td numeric>{money(x.local_cents, x.currency)}</Td>
                    <Td className="whitespace-nowrap">{x.decided_at ? formatDateTime(x.decided_at) : "—"}</Td>
                    <Td numeric>{money(x.used_cents ?? null, x.currency)}</Td>
                    <Td numeric>{money(x.remaining_cents ?? null, x.currency)}</Td>
                    <Td className="whitespace-nowrap">{state(x)}</Td>
                  </Tr>
                ))}
                {unlined > 0 ? (
                  <Tr>
                    <Td className="text-muted-foreground" colSpan={3}>{unlinedText}</Td>
                    <Td numeric>{money(unlined, l.place_currency)}</Td>
                    <Td numeric>—</Td>
                    <Td>{null}</Td>
                  </Tr>
                ) : null}
              </TBody>
            </Table>
          </div>
        </>
      ),
    );
  };

  // The risk signals, then the earlier lines (a request) or the decisions (a
  // decided line), then the answers.
  const detailsBody = (l: AdminCreditLine) => {
    const signals: [string, string][] = [
      ["Account age", ageDays(l.place_created_at)],
      ["Voucher sales, 30 days", money(l.sales_30d_cents, l.place_currency)],
      ["Outstanding / limit", `${money(l.outstanding_cents, l.place_currency)} / ${money(l.limit_cents, l.place_currency)}`],
      ["Refunds · disputes, 90 days", `${l.refunds_90d} · ${l.disputes_90d}`],
      ["Fee disclosed", `${pct(l.fee_min_bps)}–${pct(l.fee_max_bps)}, ${pct(l.fee_bps)} at signing`],
      ["Terms", l.terms_version],
      ["Signed by", l.signed_by_email ?? "—"],
    ];
    return (
      <>
        <div className="type-eyebrow text-muted-foreground">Risk</div>
        <dl className="mt-2 grid grid-cols-1 gap-x-6 gap-y-3 text-sm sm:grid-cols-2 xl:grid-cols-4">
          {signals.map(([k, v]) => (
            <div key={k} className="min-w-0">
              <dt className="text-muted-foreground">{k}</dt>
              <dd className="break-words tabular-nums">{v}</dd>
            </div>
          ))}
        </dl>
        {l.status === "pending" ? earlier(l) : decisions(l)}
        {answers(l)}
      </>
    );
  };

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

  const meta = (pairs: [string, React.ReactNode][]) => (
    <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-sm">
      {pairs.map(([k, v]) => (
        <div key={k} className="min-w-0">
          <dt className="type-label text-muted-foreground">{k}</dt>
          <dd className="break-words tabular-nums">{v}</dd>
        </div>
      ))}
    </dl>
  );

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
    // no longer counts toward it, so ending one subtracts nothing.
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

  const places = [...(data?.places ?? [])].sort((a, b) => b.outstanding_cents - a.outstanding_cents);
  const usedChip = (p: AdminCreditPlace) => {
    const used = p.limit_cents ? Math.round((p.outstanding_cents / p.limit_cents) * 100) : null;
    return used === null
      ? (p.outstanding_cents > 0 ? <Chip tone="danger">Over</Chip> : "—")
      : used >= 80 ? <Chip tone={used > 100 ? "danger" : "warning"}>{`${used}%`}</Chip> : `${used}%`;
  };
  const changed = async (message: string) => { setDone(message); await reload(); };
  const allows = (p: AdminCreditPlace) =>
    p.offers ? (
      <PlaceActions placeId={p.place_id} placeName={p.place_name || p.place_id} offers={p.offers} closed={!!p.closed} onChanged={changed} />
    ) : (
      <span className="text-muted-foreground text-sm">Not read</span>
    );
  const closure = (p: AdminCreditPlace) => (
    <div className="flex flex-wrap items-start gap-2 md:flex-col">
      {p.closed === undefined ? null : (
        <ClosePlace
          placeId={p.place_id}
          placeName={p.place_name || p.place_id}
          outstandingCents={p.outstanding_cents}
          currency={p.currency}
          closed={p.closed}
          onChanged={changed}
        />
      )}
      <Button tone="ghost" size="sm" className="md:-ml-3" onClick={() => setStatementOf(statementOf === p.place_id ? null : p.place_id)}>
        {statementOf === p.place_id ? "Hide statement" : "Statement"}
      </Button>
    </div>
  );
  const statement = (p: AdminCreditPlace) => (
    <PlaceStatement key={`${p.place_id}:${p.closed?.at ?? "open"}:${p.outstanding_cents}`} placeId={p.place_id} />
  );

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
      ) : (
        <SectionCard icon={<StorefrontIcon aria-hidden />} title="All places" subtitle="Every place with a Stripe account in this mode: its limit (the sum of its live lines), the credit its guests hold (what it owes Mesita if it closes), Mesita's switches over its vouchers and Pay Bill (off stops new sales whatever the owner set; credit already sold stays honoured), Close place and its statement.">
          <div className="mt-4">
            {places.length === 0 ? (
              <EmptyState>No place has a Stripe account in this mode.</EmptyState>
            ) : (
              <>
                <ul className="divide-border flex flex-col divide-y md:hidden">
                  {places.map((p) => (
                    <li key={p.place_id} className="flex flex-col gap-3 py-4 first:pt-0 last:pb-0">
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0 font-semibold break-words">{p.place_name || p.place_id}</div>
                        <span className="text-sm tabular-nums">{usedChip(p)}</span>
                      </div>
                      {meta([
                        ["Limit", money(p.limit_cents, p.currency)],
                        ["Outstanding", money(p.outstanding_cents, p.currency)],
                      ])}
                      <div>
                        <div className="type-label text-muted-foreground mb-1">Mesita allows</div>
                        {allows(p)}
                      </div>
                      {closure(p)}
                      {statementOf === p.place_id ? <div className="bg-muted/40 rounded-xl p-4">{statement(p)}</div> : null}
                    </li>
                  ))}
                </ul>
                <div className="hidden md:block">
                  <Table className="min-w-[900px]">
                    <THead>
                      <Tr>
                        <Th>Place</Th>
                        <Th>Currency</Th>
                        <Th numeric>Limit</Th>
                        <Th numeric>Outstanding</Th>
                        <Th numeric>Used</Th>
                        <Th>Mesita allows</Th>
                        <Th>Closure</Th>
                      </Tr>
                    </THead>
                    <TBody>
                      {places.map((p) => (
                        <Fragment key={p.place_id}>
                          <Tr>
                            <Td className="align-top font-semibold break-words">{p.place_name || p.place_id}</Td>
                            <Td className="align-top">{p.currency}</Td>
                            <Td numeric className="align-top">{money(p.limit_cents, p.currency)}</Td>
                            <Td numeric className="align-top">{money(p.outstanding_cents, p.currency)}</Td>
                            <Td numeric className="align-top">{usedChip(p)}</Td>
                            <Td className="align-top">{allows(p)}</Td>
                            <Td className="align-top">{closure(p)}</Td>
                          </Tr>
                          {statementOf === p.place_id ? (
                            <Tr>
                              <Td colSpan={7} className="bg-muted/40">
                                <div className="max-w-[560px]">{statement(p)}</div>
                              </Td>
                            </Tr>
                          ) : null}
                        </Fragment>
                      ))}
                    </TBody>
                  </Table>
                </div>
              </>
            )}
          </div>
        </SectionCard>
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
