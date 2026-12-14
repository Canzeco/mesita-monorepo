"use client";

// MONEY ISSUES (MESITA-5413, Pato 2026-12-01: "a failed transaction fixable
// from the admin without touching the database"). Its own page left the rail
// for this card on Admin › Offers (MESITA-5706, Genesis M table point 24:
// "No refunds on vouchers; refund tooling stays admin-only for errors").
// `/money-issues` redirects to `#money-issues` (next.config.ts).
//
// Order: the nightly check first (a check that failed to run, then open
// findings), then stuck or failed purchases, then payments. Each row has the
// three fixes: Retry settle (asks Stripe again now), Refund (full; refused
// when the guest already spent part of the credit) and Mark resolved (a note,
// no money moves). Every amount reads in the one format (moneyLabel).
// MESITA-6016: Retry settle shows only where the server would run it
// (retryDecision); a refused refund names what the server said (the credit
// already spent, Stripe's code); a list that could not be read again after a
// fix says so and leaves the acted-on row unclickable.

import { useState } from "react";
import { CheckCircleIcon, CreditCardIcon, ReceiptIcon, WarningIcon, WarningOctagonIcon } from "@phosphor-icons/react";
import { moneyLabel } from "@mesita/place-profile/lib/money";
import { Button, Chip, ConfirmDialog, EmptyState, Notice, SectionCard, TBody, TextAreaField, THead, Table, Td, Th, Tr } from "@/components/admin-ui";
import { formatDateTime } from "@/lib/format";
import { listMoneyIssues, refundIssue, resolveIssue, retrySettle, type Finding, type IssueRow, type MoneyIssues } from "./money-issues-actions";

/** The card's anchor: `/money-issues` lands here (next.config.ts). */
const MONEY_ISSUES_ANCHOR = "money-issues";

const CHECK_NAMES: Record<string, string> = {
  negative_balance: "A guest's credit at a place is below zero",
  purchase_credit_sum: "A paid purchase's credit doesn't match its price + bonus",
  duplicate_intent: "One Stripe charge on two rows",
  refund_over_charge: "Refunded more than was charged",
  stripe_event_unfinished: "A Stripe event never finished",
  // MESITA-5935: Partners.
  partner_debt_other_currency: "A partner owes a take-back in a currency their later commissions aren't in",
  partner_commission_held: "A commission waits for a partner who left the program",
  // MESITA-5952: Stripe keeps rejecting the reversal; the sweep retries it.
  partner_take_back_stuck: "A partner's commission take-back hasn't settled for over a day",
  // MESITA-6205: credit on a purchase never paid; a cron call that failed.
  credit_on_unpaid_purchase: "A purchase that was never paid has credit on the ledger",
  cron_http_failed: "A scheduled job's call to its function failed",
  // MESITA-5839: written by the refund paths, not the nightly run.
  fee_currency_mismatch: "Mesita's fee at Stripe is in another currency than its purchase",
  fee_returned_failed: "Couldn't read from Stripe how much of Mesita's fee a refund returned",
};

/** A finding's detail as "key: value" lines. Every amount (a *_cents key, or
 *  Stripe's amount_refunded on a fee finding) reads through moneyLabel in the
 *  detail's own currency or else the subject's; an amount with no currency
 *  known says so instead of printing a bare number. */
function detailLines(f: Finding): string[] {
  const d = f.detail ?? {};
  const str = (v: unknown) => (typeof v === "string" && v ? v : null);
  return Object.entries(d)
    .filter(([k]) => k !== "currency" && k !== "row_currency" && k !== "fee_currency")
    .map(([k, v]) => {
      const currency = k === "amount_refunded" ? str(d.fee_currency) : str(d.currency) ?? str(d.row_currency) ?? f.currency ?? null;
      const isAmount = (k.endsWith("_cents") || k === "amount_refunded") && typeof v === "number";
      const label = k.replace(/_cents$/, "").replaceAll("_", " ");
      if (isAmount) return `${label}: ${currency ? moneyLabel(v, currency) : "amount in an unknown currency"}`;
      return `${label}: ${typeof v === "string" ? v : JSON.stringify(v)}`;
    });
}

/** The server's retryDecision (_shared/admin/money-issues.ts): opening/open
 *  as they are, and needs_review only when never paid and nothing uncovered.
 *  Every other row is refused, so the button is not shown. */
export function canRetrySettle(r: Pick<IssueRow, "status" | "paid_at" | "uncovered_cents">): boolean {
  if (r.status === "opening" || r.status === "open") return true;
  return r.status === "needs_review" && !r.paid_at && (r.uncovered_cents ?? 0) === 0;
}

/** A refused refund in the server's words, plus the facts it sent. */
function refundRefusal(r: { error: string; code?: string | null; spent_cents?: number; currency?: string; stripe_code?: string | null }, fallbackCurrency: string): string {
  const facts: string[] = [];
  if (typeof r.spent_cents === "number") facts.push(`Already spent: ${moneyLabel(r.spent_cents, r.currency ?? fallbackCurrency)}.`);
  if (r.stripe_code) facts.push(`Stripe's code: ${r.stripe_code}.`);
  if (r.code) facts.push(`Code: ${r.code}.`);
  return [r.error, ...facts].join(" ");
}

function why(r: IssueRow): string {
  if (r.status === "needs_review") return (r.uncovered_cents ?? 0) > 0 ? `Refund couldn't take back ${moneyLabel(r.uncovered_cents ?? 0, r.currency)}` : "The settle check gave up";
  if (r.status === "failed") return "Failed after Stripe started a charge";
  return "Stuck waiting for Stripe";
}

type Ask =
  | { action: "retry" | "refund"; kind: "purchase" | "payment"; row: IssueRow }
  | { action: "resolve"; kind: "purchase" | "payment" | "finding"; id: string; label: string };

function Part({ icon, title, subtitle, children }: { icon: React.ReactNode; title: string; subtitle: string; children: React.ReactNode }) {
  return (
    <section className="flex flex-col gap-3">
      <div>
        <p className="flex items-center gap-2 text-sm font-semibold">
          <span className="text-muted-foreground flex">{icon}</span>
          {title}
        </p>
        <p className="text-muted-foreground mt-1 text-sm">{subtitle}</p>
      </div>
      {children}
    </section>
  );
}

export function MoneyIssuesCard({ initial, loadError }: { initial: MoneyIssues | null; loadError: string | null }) {
  const [data, setData] = useState(initial);
  const [asking, setAsking] = useState<Ask | null>(null);
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  /** MESITA-6016: set when the list could not be read again after a fix. */
  const [stale, setStale] = useState<string | null>(null);
  /** Rows acted on while the list is out of date: shown, never clickable. */
  const [actedOn, setActedOn] = useState<ReadonlySet<string>>(new Set());

  /** Reads the list again after a fix; `id` is the row (or finding) acted on. */
  const reload = async (id: string) => {
    const next = await listMoneyIssues();
    if (next.ok) {
      setData(next);
      setStale(null);
      setActedOn(new Set());
      return;
    }
    setStale(`This list is out of date: it couldn't be read again after the fix (${next.error}). Reload the page before fixing anything else.`);
    setActedOn((prev) => new Set(prev).add(id));
  };

  const confirm = async () => {
    if (!asking) return;
    setError(null);
    if (asking.action === "resolve") {
      if (!note.trim()) return setError("Write a note saying how it was resolved.");
      const r = await resolveIssue(asking.kind, asking.id, note.trim());
      if (!r.ok) return setError(r.error);
      setDone("Marked resolved.");
    } else if (asking.action === "retry") {
      const r = await retrySettle(asking.kind, asking.row.id);
      if (!r.ok) return setError(r.error);
      setDone(r.outcome ? `Retried: ${r.outcome.replaceAll("_", " ")}.` : "Retried.");
    } else {
      const r = await refundIssue(asking.kind, asking.row.id);
      if (!r.ok) return setError(refundRefusal(r, asking.row.currency));
      setDone("Refunded.");
    }
    const id = asking.action === "resolve" ? asking.id : asking.row.id;
    setAsking(null);
    setNote("");
    await reload(id);
  };

  const failedChecks = data?.checks.filter((c) => !c.ok) ?? [];
  const openFindings = data?.findings.filter((f) => f.state === "open") ?? [];
  const cleared = data?.findings.filter((f) => f.state === "cleared") ?? [];

  const rows = (kind: "purchase" | "payment", list: IssueRow[]) =>
    list.length === 0 ? (
      <EmptyState>No money issues.</EmptyState>
    ) : (
      <Table className="min-w-[760px]" data-admin-money-issues={kind}>
        <THead>
          <Tr>
            <Th>Restaurant</Th>
            <Th numeric>Amount</Th>
            <Th>What happened</Th>
            <Th>Started</Th>
            <Th numeric>Fix</Th>
          </Tr>
        </THead>
        <TBody>
          {list.map((r) => (
            <Tr key={r.id}>
              <Td className="font-semibold">{r.place_name}</Td>
              <Td numeric className="whitespace-nowrap">{moneyLabel(r.amount_cents, r.currency)}</Td>
              <Td>
                <div>{why(r)}</div>
                {r.stripe_error ? <div className="text-muted-foreground text-xs">{r.stripe_error}</div> : null}
                {r.stripe_payment_intent_id ? <div className="text-muted-foreground font-mono text-xs">{r.stripe_payment_intent_id}</div> : null}
              </Td>
              <Td className="whitespace-nowrap">{formatDateTime(r.created_at)}</Td>
              <Td numeric>
                <div className="flex justify-end gap-2">
                  {canRetrySettle(r) ? (
                    <Button tone="secondary" size="sm" disabled={actedOn.has(r.id)} onClick={() => { setError(null); setAsking({ action: "retry", kind, row: r }); }}>Retry settle</Button>
                  ) : null}
                  {r.paid_at ? (
                    <Button tone="secondary" size="sm" disabled={actedOn.has(r.id)} onClick={() => { setError(null); setAsking({ action: "refund", kind, row: r }); }}>Refund</Button>
                  ) : null}
                  <Button tone="secondary" size="sm" disabled={actedOn.has(r.id)} onClick={() => { setError(null); setNote(""); setAsking({ action: "resolve", kind, id: r.id, label: `${r.place_name}, ${moneyLabel(r.amount_cents, r.currency)}` }); }}>Mark resolved</Button>
                </div>
              </Td>
            </Tr>
          ))}
        </TBody>
      </Table>
    );

  return (
    <SectionCard
      id={MONEY_ISSUES_ANCHOR}
      className="scroll-mt-6"
      icon={<WarningOctagonIcon aria-hidden />}
      title="Money issues"
      subtitle="Payments that got stuck or failed, and what the nightly money check found. Fix them here, never in the database. Only Mesita staff can refund."
      right={data && !data.livemode ? <Chip tone="neutral">Test mode</Chip> : null}
    >
      <div className="mt-4 flex flex-col gap-6" data-admin-money-issues-card>
        {loadError ? <Notice>{`Couldn't load money issues: ${loadError}`}</Notice> : null}
        {done ? <Notice tone="success">{done}</Notice> : null}
        {stale ? <Notice tone="warning">{stale}</Notice> : null}
        {data?.capped ? <Notice tone="warning">More open money issues exist than are listed here: fix these and reload to see the rest.</Notice> : null}

        <Part icon={<WarningIcon aria-hidden />} title="Nightly money check" subtitle="Runs every night at 3:00 Monterrey time. A finding stays here until a later check no longer sees it, or you mark it resolved.">
          {failedChecks.map((c) => (
            <Notice key={c.check_key}>{`Check "${CHECK_NAMES[c.check_key] ?? c.check_key}" failed to run at ${formatDateTime(c.ran_at)}: ${c.error ?? "unknown error"}`}</Notice>
          ))}
          {openFindings.length === 0 ? (
            <EmptyState>{data && data.checks.length === 0 ? "The check hasn't run yet." : "Nothing found."}</EmptyState>
          ) : (
            <Table className="min-w-[640px]" data-admin-money-issues="finding">
              <THead>
                <Tr>
                  <Th>Check</Th>
                  <Th>Details</Th>
                  <Th>First seen</Th>
                  <Th numeric>Fix</Th>
                </Tr>
              </THead>
              <TBody>
                {openFindings.map((f) => (
                  <Tr key={f.id}>
                    <Td className="font-semibold">{CHECK_NAMES[f.check_key] ?? f.check_key}</Td>
                    <Td className="text-xs">
                      {detailLines(f).map((line, i) => <div key={`${i}:${line}`}>{line}</div>)}
                    </Td>
                    <Td className="whitespace-nowrap">{formatDateTime(f.first_seen_at)}</Td>
                    <Td numeric>
                      <Button tone="secondary" size="sm" disabled={actedOn.has(f.id)} onClick={() => { setError(null); setNote(""); setAsking({ action: "resolve", kind: "finding", id: f.id, label: CHECK_NAMES[f.check_key] ?? f.check_key }); }}>Mark resolved</Button>
                    </Td>
                  </Tr>
                ))}
              </TBody>
            </Table>
          )}
          {cleared.length > 0 ? (
            <p className="text-muted-foreground text-sm">
              <CheckCircleIcon aria-hidden className="mr-1 inline" />
              {`Cleared in the last 7 days: ${cleared.map((f) => CHECK_NAMES[f.check_key] ?? f.check_key).join(" · ")}`}
            </p>
          ) : null}
        </Part>

        <Part icon={<ReceiptIcon aria-hidden />} title="Credit purchases" subtitle="Stuck for more than 30 minutes, given up on, or failed after a charge started.">
          {data ? rows("purchase", data.purchases) : <EmptyState>{"Couldn't load the list. Reload the page."}</EmptyState>}
        </Part>

        <Part icon={<CreditCardIcon aria-hidden />} title="Bill payments" subtitle="Stuck for more than 30 minutes, given up on, or failed after a charge started.">
          {data ? rows("payment", data.payments) : <EmptyState>{"Couldn't load the list. Reload the page."}</EmptyState>}
        </Part>
      </div>

      <ConfirmDialog
        open={asking !== null}
        error={error}
        title={asking?.action === "retry" ? "Retry settle?" : asking?.action === "refund" ? "Refund in full?" : "Mark resolved?"}
        body={
          asking?.action === "retry" ? (
            <p className="text-sm">Mesita asks Stripe about this {asking.kind} now and settles it the way the 5-minute check would. Safe to repeat.</p>
          ) : asking?.action === "refund" ? (
            <p className="text-sm">
              {asking.kind === "purchase"
                ? `Refunds ${moneyLabel(asking.row.amount_cents - asking.row.refunded_cents, asking.row.currency)} to the guest's card at ${asking.row.place_name} and takes back the credit and any bonus. If the guest already spent part of it, the refund is refused. This can't be undone.`
                : `Refunds ${moneyLabel(asking.row.amount_cents - asking.row.refunded_cents, asking.row.currency)} of this bill payment to the guest's card at ${asking.row.place_name}. This can't be undone.`}
            </p>
          ) : asking?.action === "resolve" ? (
            <div className="flex flex-col gap-2 text-sm">
              <p>{`${asking.label}: no money moves. Say how it was resolved.`}</p>
              <TextAreaField label="Note" rows={3} maxLength={500} value={note} onChange={setNote} />
            </div>
          ) : null
        }
        confirmLabel={asking?.action === "retry" ? "Retry settle" : asking?.action === "refund" ? "Refund" : "Mark resolved"}
        onConfirm={confirm}
        onCancel={() => setAsking(null)}
      />
    </SectionCard>
  );
}
