"use client";

// Manage › Credit lines (MESITA-5409, Pato 2026-12-01: places request a
// credit line once Stripe charges; Mesita approves or rejects it here, with
// no second signature).
//
// Lines tab: Pending first (Answers · Approve · Reject, a row expands to the
// risk signals and the request's questionnaire answers, read only,
// MESITA-5648; Reject, reason required), then Live lines (End, note required), then History (rejected,
// withdrawn, ended), then Grant credit line, the escape hatch. All places tab:
// every place with a Stripe account and its limit (it replaces Credits Limit).
//
// The decision log (MESITA-5690): Live and History say who decided each line
// and when, with the note; a pending request's details list the place's
// earlier lines with what each one holds. Read only.
//
// All places carries Mesita's two switches per place, Vouchers and Pay Bill
// (MESITA-5724, PlaceActions.tsx), Close place and the Statement of what
// it owes, guest by guest, with a CSV (MESITA-5735).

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
import { decideCreditLine, grantCreditLine, listCreditLines, type AdminCreditLine, type CreditLinesData } from "./actions";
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
export function decisionLog(l: Pick<AdminCreditLine, "status" | "fx_source" | "decided_at" | "decision_note" | "ended_at" | "end_note" | "decided_by_email" | "ended_by_email">): LogEntry[] {
  if (l.status === "pending") return [];
  const word = l.status === "rejected" ? "Rejected"
    : l.status === "withdrawn" ? "Withdrawn"
    : l.fx_source === "manual" ? "Granted"
    : l.fx_source === "legacy" ? "Carried over"
    : "Approved";
  const log: LogEntry[] = [{ word, by: l.decided_by_email ?? null, at: l.decided_at, note: l.decision_note }];
  if (l.ended_at) log.push({ word: "Ended", by: l.ended_by_email ?? null, at: l.ended_at, note: l.end_note });
  return log;
}

/** "Approved by pato@mesita.app, Dec 4, 2026, 3:10 PM": the name and the time only where stored. */
export function logText(e: LogEntry): string {
  return `${e.word}${e.by ? ` by ${e.by}` : ""}${e.at ? `, ${formatDateTime(e.at)}` : ""}`;
}

/**
 * The lines the place was approved for before this request, oldest first
 * (MESITA-5690): live and ended ones. A rejected or withdrawn request was
 * never a line. Empty = this is the place's first request.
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

  const reload = async () => {
    const next = await listCreditLines();
    if (next.ok) setData(next);
  };

  const lines = data?.lines ?? [];
  const pending = lines.filter((l) => l.status === "pending");
  const live = lines.filter((l) => l.status === "approved" && !l.ended_at);
  const history = lines.filter((l) => l.status === "rejected" || l.status === "withdrawn" || l.ended_at);

  const confirm = async () => {
    if (!asking) return;
    setError(null);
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
        setDone(`${word}. ${asking.line.place_name}'s limit: ${money(r.limit_before_cents, asking.line.currency)} → ${money(r.limit_after_cents, asking.line.currency)}.`);
      }
      setAsking(null);
      setNote("");
      await reload();
    } finally {
      setBusy(false);
    }
  };

  // Read only: nothing here edits an answer, and the table refuses an edit
  // anyway (trigger place_credit_lines_guard).
  const answers = (l: AdminCreditLine) => {
    const list = answersOf(l.questionnaire, l.currency);
    return (
      <div className="border-border mt-4 border-t pt-3 text-sm">
        <div className="font-semibold">Questionnaire answers</div>
        {list ? (
          <dl className="mt-2 grid grid-cols-1 gap-x-6 gap-y-3 sm:grid-cols-2">
            {list.map((a) => (
              <div key={a.key}>
                <dt className="text-muted-foreground">{a.label}</dt>
                <dd className="break-words">{a.answer}</dd>
              </div>
            ))}
          </dl>
        ) : (
          <p className="text-muted-foreground mt-1">No answers</p>
        )}
      </div>
    );
  };

  const decisions = (l: AdminCreditLine) => {
    const log = decisionLog(l);
    if (log.length === 0) return null;
    return (
      <div className="border-border mt-4 border-t pt-3 text-sm">
        <div className="font-semibold">Decisions</div>
        <ul className="mt-2 flex flex-col gap-2">
          {log.map((e) => (
            <li key={e.word}>
              <div>{logText(e)}</div>
              {e.note ? <div className="text-muted-foreground break-words">{e.note}</div> : null}
            </li>
          ))}
        </ul>
      </div>
    );
  };

  // What Pato decides a new request with: each line the place already had,
  // and what it holds now (place_credit_line_chain, per live line).
  const earlier = (l: AdminCreditLine) => {
    const list = earlierLines(lines, l);
    return (
      <div className="border-border mt-4 border-t pt-3 text-sm">
        <div className="font-semibold">Earlier lines</div>
        {list.length === 0 ? (
          <p className="text-muted-foreground mt-1">First request</p>
        ) : (
          <Table className="mt-2 min-w-[640px]">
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
                  <Td numeric>{x.usd_cents === null ? source(x) : money(x.usd_cents, "USD")}</Td>
                  <Td numeric>{money(x.local_cents, x.currency)}</Td>
                  <Td className="whitespace-nowrap">{x.decided_at ? formatDateTime(x.decided_at) : "—"}</Td>
                  <Td numeric>{money(x.used_cents ?? null, x.currency)}</Td>
                  <Td numeric>{money(x.remaining_cents ?? null, x.currency)}</Td>
                  <Td className="whitespace-nowrap">{x.ended_at ? `Ended ${formatShortDate(x.ended_at)}` : "Live"}</Td>
                </Tr>
              ))}
            </TBody>
          </Table>
        )}
      </div>
    );
  };

  const details = (l: AdminCreditLine) => (
    <Tr>
      <Td colSpan={8} className="bg-muted/40">
        <dl className="grid grid-cols-2 gap-x-6 gap-y-1 text-sm sm:grid-cols-4">
          <dt className="text-muted-foreground">Account age</dt>
          <dd>{ageDays(l.place_created_at)}</dd>
          <dt className="text-muted-foreground">Voucher sales, 30 days</dt>
          <dd>{money(l.sales_30d_cents, l.place_currency)}</dd>
          <dt className="text-muted-foreground">Outstanding / limit</dt>
          <dd>{`${money(l.outstanding_cents, l.place_currency)} / ${money(l.limit_cents, l.place_currency)}`}</dd>
          <dt className="text-muted-foreground">Refunds · disputes, 90 days</dt>
          <dd>{`${l.refunds_90d} · ${l.disputes_90d}`}</dd>
          <dt className="text-muted-foreground">Fee disclosed</dt>
          <dd>{`${pct(l.fee_min_bps)}–${pct(l.fee_max_bps)}, ${pct(l.fee_bps)} at signing`}</dd>
          <dt className="text-muted-foreground">Terms</dt>
          <dd>{l.terms_version}</dd>
          <dt className="text-muted-foreground">Signed by</dt>
          <dd>{l.signed_by_email ?? "—"}</dd>
        </dl>
        {l.status === "pending" ? earlier(l) : decisions(l)}
        {answers(l)}
      </Td>
    </Tr>
  );

  const table = (list: AdminCreditLine[], kind: "pending" | "live" | "history") =>
    list.length === 0 ? (
      <EmptyState>{kind === "pending" ? "No requests waiting." : kind === "live" ? "No live credit lines." : "Nothing yet."}</EmptyState>
    ) : (
      <Table className="min-w-[900px]">
        <THead>
          <Tr>
            <Th>Place</Th>
            <Th numeric>US$ / local</Th>
            <Th>Rate (date)</Th>
            <Th>Signed</Th>
            <Th>Stripe</Th>
            <Th numeric>Current limit</Th>
            <Th numeric>Outstanding / limit</Th>
            <Th numeric>{kind === "history" ? "Status" : "Decide"}</Th>
          </Tr>
        </THead>
        <TBody>
          {list.map((l) => {
            const block = approveBlock(l);
            const last = decisionLog(l).at(-1);
            return (
              <Fragment key={l.id}>
                <Tr>
                  <Td className="font-semibold">
                    <div>{l.place_name || l.place_id}</div>
                    <Button tone="ghost" size="sm" className="-ml-3" onClick={() => setOpen(open === l.id ? null : l.id)}>
                      {open === l.id ? "Hide details" : "Risk, answers and details"}
                    </Button>
                  </Td>
                  <Td numeric>
                    <div>{l.usd_cents === null ? "—" : money(l.usd_cents, "USD")}</div>
                    <div className="text-muted-foreground text-xs">{money(l.local_cents, l.currency)}</div>
                  </Td>
                  <Td className="whitespace-nowrap">{source(l)}</Td>
                  <Td className="whitespace-nowrap">{formatDateTime(l.signed_at)}</Td>
                  <Td>{l.stripe_charging ? <Chip tone="success">Charging</Chip> : <Chip tone="warning">Not charging</Chip>}</Td>
                  <Td numeric>{money(l.limit_cents, l.place_currency)}</Td>
                  <Td numeric className="whitespace-nowrap">
                    {l.limit_cents ? `${Math.round((l.outstanding_cents / l.limit_cents) * 100)}%` : "—"}
                  </Td>
                  <Td numeric>
                    {kind === "pending" ? (
                      <div className="flex justify-end gap-2">
                        <Button tone="ghost" size="sm" onClick={() => setOpen(open === l.id ? null : l.id)}>
                          {open === l.id ? "Hide answers" : "Answers"}
                        </Button>
                        <Button size="sm" disabled={!!block} title={block ?? undefined} onClick={() => { setError(null); setNote(""); setAsking({ action: "approve", line: l }); }}>Approve</Button>
                        <Button tone="secondary" size="sm" onClick={() => { setError(null); setNote(""); setAsking({ action: "reject", line: l }); }}>Reject</Button>
                      </div>
                    ) : kind === "live" ? (
                      <Button tone="secondary" size="sm" onClick={() => { setError(null); setNote(""); setAsking({ action: "end", line: l }); }}>End</Button>
                    ) : (
                      <Chip tone="neutral">{last?.word ?? "—"}</Chip>
                    )}
                    {kind !== "pending" && last ? (
                      <div className="text-muted-foreground mt-1 text-xs">
                        <div>{logText(last)}</div>
                        {last.note ? <div className="break-words">{last.note}</div> : null}
                      </div>
                    ) : null}
                    {kind === "pending" && block ? <div className="text-muted-foreground mt-1 text-xs">{block}</div> : null}
                  </Td>
                </Tr>
                {open === l.id ? details(l) : null}
              </Fragment>
            );
          })}
        </TBody>
      </Table>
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
          <p>{`${l.place_name}: ${money(l.local_cents, l.currency)} (${l.usd_cents === null ? "" : `${money(l.usd_cents, "USD")} at ${l.fx_rate}`}), live at once. New total limit: ${money((l.limit_cents ?? 0) + l.local_cents, l.currency)}. Fee range ${pct(l.fee_min_bps)}–${pct(l.fee_max_bps)}.`}</p>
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
    const after = (l.limit_cents ?? 0) - l.local_cents;
    return (
      <div className="flex flex-col gap-2 text-sm">
        <p>{`Limit drops from ${money(l.limit_cents, l.currency)} to ${money(after, l.currency)}; new sales above ${money(after, l.currency)} are refused. Credit already sold stays honoured.`}</p>
        <TextAreaField label="Note (the place sees it)" rows={3} maxLength={500} value={note} onChange={setNote} />
      </div>
    );
  };

  return (
    <>
      {loadError ? <Notice>{`Couldn't load credit lines: ${loadError}`}</Notice> : null}
      {done ? <Notice>{done}</Notice> : null}
      <div className="flex flex-wrap items-center gap-2">
        <ChoicePill active={tab === "lines"} onClick={() => setTab("lines")}>Credit lines</ChoicePill>
        <ChoicePill active={tab === "all"} onClick={() => setTab("all")}>All places</ChoicePill>
        {data?.test_mode ? <Chip tone="neutral">Test mode</Chip> : null}
      </div>

      {tab === "lines" ? (
        <>
          <SectionCard icon={<ClockIcon aria-hidden />} title="Pending" subtitle="Approve is live at once. Approve re-checks that the place's Stripe account charges and its currency is the line's.">
            <div className="mt-4">{data ? table(pending, "pending") : <EmptyState>{"Couldn't load the list. Reload the page."}</EmptyState>}</div>
          </SectionCard>
          <SectionCard icon={<HandCoinsIcon aria-hidden />} title="Live" subtitle="Each place's lines fill oldest first. Ending one drops the limit at once.">
            <div className="mt-4">{data ? table(live, "live") : null}</div>
          </SectionCard>
          <SectionCard icon={<ListChecksIcon aria-hidden />} title="History" subtitle="Rejected, withdrawn and ended lines.">
            <div className="mt-4">{data ? table(history, "history") : null}</div>
          </SectionCard>
          <SectionCard icon={<PlusCircleIcon aria-hidden />} title="Grant credit line" subtitle="Any amount in the place's own currency, live at once. It never changes the place's fee. A note is required.">
            <div className="mt-4 grid gap-4 sm:grid-cols-3">
              <SelectField label="Place" value={grantPlace} onChange={setGrantPlace}>
                <option value="">Choose a place</option>
                {(data?.places ?? []).map((p) => (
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
            {(data?.places ?? []).length === 0 ? (
              <EmptyState>No place has a Stripe account in this mode.</EmptyState>
            ) : (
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
                  {[...(data?.places ?? [])]
                    .sort((a, b) => b.outstanding_cents - a.outstanding_cents)
                    .map((p) => {
                      const used = p.limit_cents ? Math.round((p.outstanding_cents / p.limit_cents) * 100) : null;
                      const name = p.place_name || p.place_id;
                      return (
                        <Fragment key={p.place_id}>
                        <Tr>
                          <Td className="font-semibold">{p.place_name || p.place_id}</Td>
                          <Td>{p.currency}</Td>
                          <Td numeric>{money(p.limit_cents, p.currency)}</Td>
                          <Td numeric>{money(p.outstanding_cents, p.currency)}</Td>
                          <Td numeric>{used === null ? (p.outstanding_cents > 0 ? <Chip tone="danger">Over</Chip> : "—") : used >= 80 ? <Chip tone={used > 100 ? "danger" : "warning"}>{`${used}%`}</Chip> : `${used}%`}</Td>
                          <Td>
                            {p.offers ? (
                              <PlaceActions
                                placeId={p.place_id}
                                placeName={p.place_name || p.place_id}
                                offers={p.offers}
                                onChanged={async (message) => { setDone(message); await reload(); }}
                              />
                            ) : (
                              <span className="text-muted-foreground text-sm">Not read</span>
                            )}
                          </Td>
                          <Td>
                            <div className="flex flex-col items-start gap-2">
                              {p.closed === undefined ? null : (
                                <ClosePlace
                                  placeId={p.place_id}
                                  placeName={name}
                                  outstandingCents={p.outstanding_cents}
                                  currency={p.currency}
                                  closed={p.closed}
                                  onChanged={async (message) => { setDone(message); await reload(); }}
                                />
                              )}
                              <Button tone="ghost" size="sm" className="-ml-3" onClick={() => setStatementOf(statementOf === p.place_id ? null : p.place_id)}>
                                {statementOf === p.place_id ? "Hide statement" : "Statement"}
                              </Button>
                            </div>
                          </Td>
                        </Tr>
                        {statementOf === p.place_id ? (
                          <Tr>
                            <Td colSpan={7} className="bg-muted/40">
                              <div className="max-w-[560px]">
                                <PlaceStatement key={`${p.place_id}:${p.closed?.at ?? "open"}:${p.outstanding_cents}`} placeId={p.place_id} />
                              </div>
                            </Td>
                          </Tr>
                        ) : null}
                        </Fragment>
                      );
                    })}
                </TBody>
              </Table>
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
