"use client";

// MONEY ISSUES (MESITA-5413, Pato 2026-12-01: "a failed transaction fixable
// from the admin without touching the database"), a card on /issues.
// `/money-issues` redirects to `/issues#money-issues` (next.config.ts).
//
// Order: the nightly check first (a check that failed to run, then open
// findings), then stuck or failed purchases, then payments. Each row has two
// fixes: Retry settle (asks Stripe again now) and Mark resolved (a note, no
// money moves). Mesita makes no refunds (MESITA-7114). Every amount reads in
// the one format (moneyLabel). MESITA-6016: Retry settle shows only where the
// server would run it (retryDecision); a list that could not be read again
// after a fix says so and leaves the acted-on row unclickable.

import { useState } from "react";
import { CheckCircleIcon, CreditCardIcon, ReceiptIcon, WarningIcon, WarningOctagonIcon } from "@phosphor-icons/react";
import { moneyLabel } from "@mesita/place-profile/lib/money";
import { Button, Chip, ConfirmDialog, EmptyState, Notice, SectionCard, TBody, TextAreaField, THead, Table, Td, Th, Tr } from "@/components/admin-ui";
import { formatDateTime } from "@/lib/format";
import { listMoneyIssues, resolveIssue, retrySettle, type Finding, type IssueRow, type MoneyIssues } from "./money-issues-actions";

/** The card's anchor: `/money-issues` lands here (next.config.ts). */
const MONEY_ISSUES_ANCHOR = "money-issues";

const CHECK_NAMES: Record<string, string> = {
  negative_balance: "A guest's credit at a place is below zero",
  purchase_credit_sum: "A paid purchase's credit doesn't match its price + bonus",
  duplicate_intent: "One Stripe charge on two rows",
  refund_over_charge: "Refunded more than was charged",
  stripe_event_unfinished: "A Stripe event never finished",
  // MESITA-5935, MESITA-7132: Referrals.
  partner_debt_other_currency: "A referrer was paid more than they kept, and what they still earn is in another currency",
  partner_commission_held: "Commissions are owed to a referrer that no payout can send",
  // MESITA-6205: credit on a purchase never paid; a cron call that failed.
  credit_on_unpaid_purchase: "A purchase that was never paid has credit on the ledger",
  cron_http_failed: "A scheduled job's call to its function failed",
  // MESITA-7124: written by the ledger's trigger, not by the nightly run.
  commerce_late_money: "Credit moved at a place after its ended account was paid",
  // MESITA-7128: written when Stripe's word on a debt payment is read.
  commerce_debt_review: "A payment of a place's debt doesn't settle it. Refund it in Stripe",
  commerce_debt_overpaid: "A place paid more than it owed. Refund the difference in Stripe",
  commerce_debt_disputed: "The payment of a place's debt is disputed, so the place owes again",
  // MESITA-5839: written when Stripe's number is read, not by the nightly run.
  // MESITA-8110: written when a Quick Checkout voucher is taken.
  voucher_unclaimed_after_close: "Someone opened a paid voucher's link after the place's account was paid out. Refund them by hand",
  voucher_taken_unchecked: "A voucher was taken while Stripe refused access to the place's account. Check that its payment still stands",
  fee_currency_mismatch: "Mesita's fee at Stripe is in another currency than its purchase",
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
function canRetrySettle(r: Pick<IssueRow, "status" | "paid_at" | "uncovered_cents">): boolean {
  if (r.status === "opening" || r.status === "open") return true;
  return r.status === "needs_review" && !r.paid_at && (r.uncovered_cents ?? 0) === 0;
}

function why(r: IssueRow): string {
  if (r.status === "needs_review") return (r.uncovered_cents ?? 0) > 0 ? `Refund couldn't take back ${moneyLabel(r.uncovered_cents ?? 0, r.currency)}` : "The settle check gave up";
  if (r.status === "failed") return "Failed after Stripe started a charge";
  return "Stuck waiting for Stripe";
}

type Ask =
  | { action: "retry"; kind: "purchase" | "payment"; row: IssueRow }
  | { action: "resolve"; kind: "purchase" | "payment" | "finding"; id: string; label: string };

function Part({ icon, title, subtitle, children }: { icon: React.ReactNode; title: string; subtitle: string; children: React.ReactNode }) {
  return (
    <section className="flex flex-col gap-ds-md">
      <div>
        <p className="flex items-center gap-ds-sm text-ds-subhead font-semibold">
          <span className="text-ds-muted flex">{icon}</span>
          {title}
        </p>
        <p className="text-ds-muted mt-ds-xs text-ds-subhead">{subtitle}</p>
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
    } else {
      const r = await retrySettle(asking.kind, asking.row.id);
      if (!r.ok) return setError(r.error);
      setDone(r.outcome ? `Retried: ${r.outcome.replaceAll("_", " ")}.` : "Retried.");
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
                {r.stripe_error ? <div className="text-ds-muted text-ds-caption-1">{r.stripe_error}</div> : null}
                {r.stripe_payment_intent_id ? <div className="text-ds-muted font-mono text-ds-caption-1">{r.stripe_payment_intent_id}</div> : null}
              </Td>
              <Td className="whitespace-nowrap">{formatDateTime(r.created_at)}</Td>
              <Td numeric>
                <div className="flex justify-end gap-ds-sm">
                  {canRetrySettle(r) ? (
                    <Button tone="secondary" size="sm" disabled={actedOn.has(r.id)} onClick={() => { setError(null); setAsking({ action: "retry", kind, row: r }); }}>Retry settle</Button>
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
      subtitle="Payments that got stuck or failed, and what the nightly money check found. Fix them here, never in the database."
      right={data && !data.livemode ? <Chip tone="neutral">Test mode</Chip> : null}
    >
      <div className="flex flex-col gap-ds-2xl" data-admin-money-issues-card>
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
                    <Td className="text-ds-caption-1">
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
            <p className="text-ds-muted text-ds-subhead">
              <CheckCircleIcon aria-hidden className="mr-ds-xs inline" />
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
        title={asking?.action === "retry" ? "Retry settle?" : "Mark resolved?"}
        body={
          asking?.action === "retry" ? (
            <p className="text-ds-subhead">Mesita asks Stripe about this {asking.kind} now and settles it the way the 5-minute check would. Safe to repeat.</p>
          ) : asking?.action === "resolve" ? (
            <div className="flex flex-col gap-ds-sm text-ds-subhead">
              <p>{`${asking.label}: no money moves. Say how it was resolved.`}</p>
              <TextAreaField label="Note" rows={3} maxLength={500} value={note} onChange={setNote} />
            </div>
          ) : null
        }
        confirmLabel={asking?.action === "retry" ? "Retry settle" : "Mark resolved"}
        onConfirm={confirm}
        onCancel={() => setAsking(null)}
      />
    </SectionCard>
  );
}
