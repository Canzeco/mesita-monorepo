"use client";

// Offers › Credit lines (MESITA-5409, Pato 2026-12-01). A place sells credit
// only up to the sum of its credit lines. A line is requested in US dollars
// (US$1,000 · 10,000 · 100,000) once Stripe takes payments, converted at the
// ECB rate of the day and frozen when the owner sends it; sending signs it.
// Mesita approves or rejects it. Lines fill oldest first.
//
// Order (the design review): headline "MX$X left to sell" (or "Over limit
// by MX$X · new sales paused") → sub-line Limit · Outstanding · Fee today →
// Request a credit line, or the pending state → one segmented bar → the lines,
// oldest first (a row expands to its rate, terms and disclosed range) →
// History. Every number is the server's.

import { useState } from "react";
import { CaretDownIcon, CaretUpIcon, HandCoinsIcon, XIcon } from "@phosphor-icons/react/dist/ssr";
import { Card } from "@/components/shell/Page";
import { PILL_BUTTON_CLASS } from "@/lib/ui-classes";
import { cn } from "@/lib/utils";
import { day } from "@/lib/format";
import { attempt } from "@/lib/attempt";
import { type CreditLimit, requestCreditLine, withdrawCreditLine } from "@/lib/business-api";
import { bpsPct, type CreditLineCatalog, type CreditLineView, headline } from "@/lib/credit-lines";

const QUIET = "bg-muted text-foreground hover:bg-muted/70 hover:opacity-100";
const NOTE = "border-border border-t px-5 py-3 text-sm sm:px-6";
const AMBER = "text-amber-800 dark:text-amber-300";
const SEGMENT = ["bg-foreground", "bg-foreground/70", "bg-foreground/50", "bg-foreground/35"];
const SUPPORT = "mailto:support@mesita.ai?subject=Credit%20line";

/** MX$18,000 · US$1,000: whole units where whole. */
function money(cents: number, currency: string): string {
  const cur = currency.toUpperCase();
  const whole = Math.round(cents) % 100 === 0;
  const n = new Intl.NumberFormat("en-US", { minimumFractionDigits: whole ? 0 : 2, maximumFractionDigits: whole ? 0 : 2 }).format(cents / 100);
  const sym = cur === "USD" ? "US$" : cur === "MXN" ? "MX$" : cur === "CAD" ? "CA$" : `${cur} `;
  return `${sym}${n}`;
}

/** The ECB date in words, "28 Nov". */
function shortDay(isoDate: string | null): string {
  if (!isoDate) return "";
  const d = new Date(`${isoDate}T12:00:00Z`);
  return d.toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
}

const newRequestId = () => crypto.randomUUID();

export function CreditLinesBox({
  placeId,
  limit,
  lines: initialLines,
  catalog: initialCatalog,
  testMode,
  onChanged,
}: {
  placeId: string;
  limit: CreditLimit | null;
  lines: CreditLineView[];
  catalog: CreditLineCatalog | null;
  testMode: boolean;
  /** Refetch the page's payments (limit, lines, catalog) after a change. */
  onChanged: () => Promise<{ lines: CreditLineView[]; catalog: CreditLineCatalog | null } | null>;
}) {
  const [lines, setLines] = useState(initialLines);
  const [catalog, setCatalog] = useState(initialCatalog);
  const [opening, setOpening] = useState(false);
  const [usd, setUsd] = useState<number | null>(null);
  const [showTerms, setShowTerms] = useState(false);
  const [requestId, setRequestId] = useState(newRequestId);
  const [busy, setBusy] = useState<"send" | "withdraw" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [dismissed, setDismissed] = useState<string[]>([]);
  // The page's open time: a banner is "recent" against it, not each render.
  const [openedAt] = useState(() => Date.now());

  const currency = (limit?.currency ?? catalog?.currency ?? "MXN").toUpperCase();
  const live = lines.filter((l) => l.state === "live").sort((a, b) => (a.seq ?? 0) - (b.seq ?? 0));
  const pendingLine = lines.find((l) => l.state === "pending") ?? null;
  const history = lines.filter((l) => l.state === "rejected" || l.state === "withdrawn" || l.state === "ended").reverse();
  const total = limit?.limit_cents ?? live.reduce((s, l) => s + l.local_cents, 0);
  const outstanding = limit?.outstanding_cents ?? 0;
  const head = headline(total, outstanding);
  const feeLine = limit?.fee_line_id ? live.find((l) => l.id === limit.fee_line_id) ?? null : null;
  const recent = (iso: string | null) => !!iso && openedAt - Date.parse(iso) < 7 * 86_400_000;
  const rejected = history.find((l) => l.state === "rejected" && recent(l.decided_at) && !dismissed.includes(l.id)) ?? null;
  const approved = live.filter((l) => l.kind === "signed" && recent(l.decided_at) && !dismissed.includes(l.id)).at(-1) ?? null;
  const option = catalog?.options.find((o) => o.usd_cents === usd) ?? null;

  async function refresh() {
    const next = await onChanged();
    if (next) {
      setLines(next.lines);
      setCatalog(next.catalog);
    }
  }

  async function send() {
    if (!catalog || !option) return;
    setBusy("send");
    setError(null);
    const r = await requestCreditLine(placeId, requestId, option.usd_cents, catalog.fx?.rate_date ?? null);
    setBusy(null);
    if (r.ok) {
      setOpening(false);
      setUsd(null);
      setRequestId(newRequestId());
      await refresh();
      return;
    }
    if (r.code === "rate_changed" && r.extra) {
      // The box refreshes from the error: same request, the new rate shown.
      await refresh();
      setRequestId(newRequestId());
      return setError(r.error);
    }
    if (r.code === "pending_exists") {
      setOpening(false);
      await refresh();
    }
    setError(r.error);
  }

  async function withdraw() {
    if (!pendingLine) return;
    setBusy("withdraw");
    setError(null);
    const r = await attempt(withdrawCreditLine(placeId, pendingLine.id));
    setBusy(null);
    if (!r.ok) return setError(r.error);
    await refresh();
  }

  const blockedCopy = (() => {
    switch (catalog?.blocked_by) {
      case "not_owner":
        return "Only the owner can request a credit line.";
      case "stripe_not_charging":
        return null; // the button says "Connect Stripe first"
      case "currency_unsupported":
        return null; // its own line with the Contact link
      case "fx_unavailable":
      case "fx_stale":
        return "Today's exchange rate isn't available. Try again in a few minutes.";
      default:
        return null;
    }
  })();

  const sub = [
    `Limit ${money(total, currency)}`,
    `Outstanding ${money(outstanding, currency)}`,
    limit?.fee_bps != null ? `Fee today ${bpsPct(limit.fee_bps)}${feeLine?.seq ? ` (from credit line #${feeLine.seq})` : ""}` : null,
  ].filter(Boolean).join(" · ");

  const row = (l: CreditLineView, inHistory: boolean) => {
    const expanded = open === l.id;
    const label =
      l.kind === "legacy"
        ? `Carried over · ${money(l.local_cents, l.currency)} · since ${day(l.signed_at)}`
        : l.kind === "manual"
          ? `Granted by Mesita · ${money(l.local_cents, l.currency)}`
          : `${l.usd_cents !== null ? money(l.usd_cents, "USD") : ""} = ${money(l.local_cents, l.currency)}`;
    return (
      <li key={l.id} className="px-5 py-3 text-sm sm:px-6" data-credit-line={l.state}>
        <button
          type="button"
          className="flex w-full items-center gap-3 text-left"
          aria-expanded={expanded}
          onClick={() => setOpen(expanded ? null : l.id)}
        >
          <span className="text-muted-foreground w-8 shrink-0 tabular-nums">{l.seq ? `#${l.seq}` : ""}</span>
          <span className="min-w-0 flex-1">
            <span className="font-medium">{label}</span>
            <span className="text-muted-foreground block text-xs">
              {inHistory
                ? l.state === "ended"
                  ? `Ended ${day(l.ended_at)}${l.end_note ? `: ${l.end_note}` : ""}`
                  : l.state === "rejected"
                    ? `Rejected ${day(l.decided_at)}${l.decision_note ? `: ${l.decision_note}` : ""}`
                    : `Withdrawn ${day(l.decided_at)}`
                : `Signed ${day(l.signed_at)}`}
            </span>
          </span>
          {!inHistory ? (
            <span className="shrink-0 text-right tabular-nums">
              <span className="font-semibold">{money(l.used_cents, l.currency)}</span>
              <span className="text-muted-foreground"> used · {money(l.remaining_cents, l.currency)} left</span>
            </span>
          ) : null}
          {expanded ? <CaretUpIcon size={16} aria-hidden /> : <CaretDownIcon size={16} aria-hidden />}
        </button>
        {expanded ? (
          <dl className="text-muted-foreground mt-2 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 pl-11 text-xs">
            {l.kind === "signed" ? (
              <>
                <dt>Rate</dt>
                <dd>{l.fx_source === "identity" ? "US dollars, no conversion" : `${l.fx_rate} ${l.currency} per USD (ECB, ${shortDay(l.fx_date)}), frozen when sent`}</dd>
              </>
            ) : null}
            <dt>Terms</dt>
            <dd>{l.terms_version}</dd>
            <dt>Disclosed range</dt>
            <dd>{`${bpsPct(l.fee_min_bps)}–${bpsPct(l.fee_max_bps)} of each voucher's price`}</dd>
            {l.signed_by_email ? (
              <>
                <dt>Signed by</dt>
                <dd>{l.signed_by_email}</dd>
              </>
            ) : null}
          </dl>
        ) : null}
      </li>
    );
  };

  return (
    <div id="credit-lines" className="scroll-mt-24">
      <Card className="flex flex-col overflow-hidden p-0 sm:p-0">
        <header className="flex items-center gap-4 px-5 py-4 text-sm sm:px-6" data-place-state="credit_lines">
          <span className="bg-muted text-foreground grid size-9 shrink-0 place-items-center rounded-lg">
            <HandCoinsIcon size={20} weight="bold" aria-hidden />
          </span>
          <div className="min-w-0 flex-1">
            <h2 className="font-sans text-base font-semibold">
              Credit lines
              {testMode ? <span className="bg-muted text-muted-foreground ml-2 rounded-full px-2 py-0.5 align-middle text-xs font-medium">Test mode</span> : null}
            </h2>
            {limit ? (
              <>
                <p className={cn("text-lg font-semibold tabular-nums", head.over && "text-destructive")} data-credit-headline>
                  {head.over ? `Over limit by ${money(head.cents, currency)} · new sales paused` : `${money(head.cents, currency)} left to sell`}
                </p>
                <p className="text-muted-foreground">{sub}</p>
              </>
            ) : (
              <p className="text-muted-foreground">Couldn&apos;t read your limit. Reload the page.</p>
            )}
          </div>
        </header>

        {rejected ? (
          <p className={cn(NOTE, "flex items-start justify-between gap-3")} data-credit-rejected>
            <span>
              {`Mesita didn't approve your ${rejected.usd_cents !== null ? money(rejected.usd_cents, "USD") : ""} request`}
              {rejected.decision_note ? `: ${rejected.decision_note}` : "."}
            </span>
            <button type="button" aria-label="Dismiss" onClick={() => setDismissed((d) => [...d, rejected.id])}>
              <XIcon size={16} aria-hidden />
            </button>
          </p>
        ) : null}
        {approved ? (
          <p className={cn(NOTE, "flex items-start justify-between gap-3 font-medium")} data-credit-approved>
            <span>{`${approved.usd_cents !== null ? money(approved.usd_cents, "USD") : money(approved.local_cents, approved.currency)} approved · live since ${shortDay(approved.decided_at?.slice(0, 10) ?? null)}`}</span>
            <button type="button" aria-label="Dismiss" onClick={() => setDismissed((d) => [...d, approved.id])}>
              <XIcon size={16} aria-hidden />
            </button>
          </p>
        ) : null}

        {/* THE PRIMARY ACTION: request, the box, or the pending state. */}
        <div className={NOTE}>
          {pendingLine ? (
            <div className="flex flex-wrap items-center justify-between gap-3" data-credit-pending>
              <span>
                <span className="font-medium">Waiting for Mesita</span>
                <span className="text-muted-foreground">
                  {` · ${pendingLine.usd_cents !== null ? money(pendingLine.usd_cents, "USD") : ""} = ${money(pendingLine.local_cents, pendingLine.currency)}, sent ${day(pendingLine.signed_at)}`}
                </span>
              </span>
              {catalog?.blocked_by !== "not_owner" ? (
                <button type="button" className={cn(PILL_BUTTON_CLASS, QUIET)} disabled={busy !== null} onClick={() => void withdraw()}>
                  {busy === "withdraw" ? "Withdrawing…" : "Withdraw"}
                </button>
              ) : null}
            </div>
          ) : catalog?.blocked_by === "currency_unsupported" ? (
            <p className="text-muted-foreground">
              {`Credit requests aren't available in ${currency} yet. `}
              <a className="underline underline-offset-2" href={SUPPORT}>Contact Mesita</a>
            </p>
          ) : !opening ? (
            <div className="flex flex-wrap items-center justify-between gap-3">
              <span className="text-muted-foreground">
                {live.length === 0 ? "No credit line yet. Request one to start selling vouchers." : "Need more room? Request another credit line."}
              </span>
              <button
                type="button"
                className={PILL_BUTTON_CLASS}
                disabled={!catalog || (catalog.blocked_by !== null && catalog.blocked_by !== "fx_unavailable" && catalog.blocked_by !== "fx_stale")}
                title={blockedCopy ?? undefined}
                onClick={() => { setError(null); setOpening(true); }}
              >
                {catalog?.blocked_by === "stripe_not_charging" ? "Connect Stripe first" : "Request a credit line"}
              </button>
              {catalog?.blocked_by === "stripe_not_charging" ? (
                <a className="basis-full text-xs underline underline-offset-2" href="#stripe-account">Connect Stripe first: a credit line needs your Stripe account taking payments.</a>
              ) : blockedCopy && catalog?.blocked_by === "not_owner" ? (
                <p className="text-muted-foreground basis-full text-xs">{blockedCopy}</p>
              ) : null}
            </div>
          ) : catalog ? (
            // THE REQUEST BOX: small, like a notification (Pato: "super simple").
            <div className="bg-muted/40 border-border flex flex-col gap-3 rounded-xl border p-4" data-credit-request-box>
              <div className="flex items-center justify-between">
                <p className="font-medium">Request a credit line</p>
                <button type="button" aria-label="Close" onClick={() => { setOpening(false); setUsd(null); }}>
                  <XIcon size={16} aria-hidden />
                </button>
              </div>
              <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Amount">
                {(catalog.options.length ? catalog.options : [{ usd_cents: 100_000, local_cents: 0 }, { usd_cents: 1_000_000, local_cents: 0 }, { usd_cents: 10_000_000, local_cents: 0 }]).map((o) => (
                  <button
                    key={o.usd_cents}
                    type="button"
                    role="radio"
                    aria-checked={usd === o.usd_cents}
                    className={cn(PILL_BUTTON_CLASS, usd === o.usd_cents ? "" : QUIET)}
                    onClick={() => setUsd(o.usd_cents)}
                  >
                    {money(o.usd_cents, "USD")}
                  </button>
                ))}
              </div>
              {catalog.fx ? (
                option ? (
                  <p data-credit-preview>
                    {catalog.fx.source === "identity"
                      ? `= ${money(option.local_cents, currency)}`
                      : `= ${money(option.local_cents, currency)} at ${Number(catalog.fx.rate).toFixed(4)} ${currency} per USD (ECB, ${shortDay(catalog.fx.rate_date)}), frozen when you send`}
                  </p>
                ) : (
                  <p className="text-muted-foreground">Pick an amount.</p>
                )
              ) : (
                <p className={AMBER}>{catalog.fx_error?.error ?? "Today's exchange rate isn't available. Try again in a few minutes."}</p>
              )}
              <p className="text-muted-foreground text-xs">
                {`Mesita fee: ${bpsPct(catalog.fee.min_bps)}–${bpsPct(catalog.fee.max_bps)} of each voucher's price (not the bonus); ${bpsPct(catalog.fee.fee_bps)} today; changes inside the range with 30 days' notice.`}
              </p>
              <button type="button" className="self-start text-xs underline underline-offset-2" aria-expanded={showTerms} onClick={() => setShowTerms((v) => !v)}>
                {showTerms ? "Hide terms" : "Read terms"}
              </button>
              {showTerms ? (
                <div className="bg-background border-border max-h-64 overflow-y-auto rounded-lg border p-3 text-xs whitespace-pre-line" data-credit-terms>
                  {catalog.terms.text}
                </div>
              ) : null}
              <div className="flex flex-wrap items-center justify-between gap-3">
                <p className="text-muted-foreground text-xs">{`Signing as ${catalog.signer.email ?? "the owner"}. Sending signs it; if Mesita approves, it's live at once.`}</p>
                <button
                  type="button"
                  className={PILL_BUTTON_CLASS}
                  disabled={!option || !catalog.fx || busy !== null || !catalog.can_request}
                  onClick={() => void send()}
                >
                  {busy === "send" ? "Sending…" : "Sign and send"}
                </button>
              </div>
            </div>
          ) : null}
          {error ? <p role="alert" className="text-destructive mt-2 text-sm">{error}</p> : null}
        </div>

        {/* ONE SEGMENTED BAR across the total limit: a segment per live line,
            what's used dark, overflow red past the end. */}
        {live.length > 0 && total > 0 ? (
          <div className={NOTE} aria-hidden>
            <div className="bg-muted relative flex h-2.5 w-full overflow-hidden rounded-full">
              {live.map((l, i) => (
                <div key={l.id} className="border-background relative h-full border-r last:border-r-0" style={{ width: `${(l.local_cents / Math.max(total, outstanding)) * 100}%` }}>
                  <div className={cn("h-full", SEGMENT[i % SEGMENT.length])} style={{ width: `${(l.used_cents / l.local_cents) * 100}%` }} />
                </div>
              ))}
              {head.over ? <div className="bg-destructive h-full" style={{ width: `${(head.cents / outstanding) * 100}%` }} /> : null}
            </div>
          </div>
        ) : null}

        {live.length > 0 ? (
          <ul className="divide-border border-border divide-y border-t" data-credit-lines>
            {live.map((l) => row(l, false))}
          </ul>
        ) : null}

        {history.length > 0 ? (
          <details className="border-border border-t">
            <summary className="text-muted-foreground cursor-pointer px-5 py-3 text-sm sm:px-6">History</summary>
            <ul className="divide-border divide-y">{history.map((l) => row(l, true))}</ul>
          </details>
        ) : null}

        <footer className="border-border bg-muted/40 text-muted-foreground space-y-1 border-t px-5 py-3 text-xs sm:px-6">
          <p>Your lines fill oldest first; what guests spend frees the newest first.</p>
          <p>Credit guests hold is your debt and stays honoured, whatever happens to a line.</p>
        </footer>
      </Card>
    </div>
  );
}
