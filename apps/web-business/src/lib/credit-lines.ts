// Credit lines (MESITA-5409): the twin of supabase/functions/_shared/
// credit-lines.ts as Business reads it. Display only: every amount, rate and
// state is the server's.
import { moneyLabel } from "@mesita/place-profile/lib/money";
import type { TFunction } from "i18next";
import { EN_T } from "@/i18n/english";

import type { CreditQuestionnaire } from "./credit-questionnaire";
import { dateLocale } from "@/i18n/date-locale";

/** MESITA-6751: `to_accept` is a line Mesita approved that waits for the
 *  owner's acceptance; it is live only once accepted. */
type CreditLineState = "pending" | "to_accept" | "live" | "rejected" | "withdrawn" | "ended";
type CreditLineKind = "signed" | "legacy" | "manual";

export type CreditLineView = {
  id: string;
  /** 1 = the oldest live line; null when not live. */
  seq: number | null;
  state: CreditLineState;
  kind: CreditLineKind;
  usd_cents: number | null;
  currency: string;
  local_cents: number;
  /** 4 decimals; null for carried-over and granted lines. */
  fx_rate: string | null;
  fx_date: string | null;
  fx_source: "ecb" | "identity" | "legacy" | "manual";
  fee_min_bps: number;
  fee_max_bps: number;
  fee_bps: number;
  terms_version: string;
  signed_at: string;
  signed_by_email: string | null;
  decided_at: string | null;
  decision_note: string | null;
  ended_at: string | null;
  end_note: string | null;
  /** MESITA-6751: when the owner accepted it; absent from an older server. */
  accepted_at?: string | null;
  used_cents: number;
  remaining_cents: number;
};

export type CreditLineBlock =
  | "not_owner"
  | "stripe_not_charging"
  /** The Commerce agreement is not signed at the current version (MESITA-5577). */
  | "needs_contract"
  /** MESITA-7239: the Commerce agreement brings its line; asking for more is off. */
  | "requests_closed"
  | "currency_unsupported"
  | "pending_exists"
  /** MESITA-6751: an approved line waits for the owner to accept it. */
  | "accept_pending"
  | "fx_unavailable"
  | "fx_stale";

/** One size of the catalog. MESITA-5686: sizes open in order, US$1,000
 *  first; the server marks each one (`open`, and `closed_reason` in the
 *  owner's words when closed) and the app never computes the rule. Absent
 *  from an older server: the size reads open and the door decides. */
export type CreditLineOption = {
  usd_cents: number;
  local_cents: number;
  open?: boolean;
  closed_reason?: string | null;
  /** The size whose approved line opens this one; null when the lines could
   *  not be read. The dialog says why in the owner's language from it
   *  (MESITA-5955); closed_reason is the server's English. */
  needs_usd_cents?: number | null;
  /** Why the size is closed, as a code (MESITA-5956): `needs_smaller` (the
   *  size in needs_usd_cents first) or `lines_unread`; absent from an older
   *  server. */
  closed_code?: "needs_smaller" | "lines_unread" | null;
};

/** The sentence a size the place cannot request yet reads, in the owner's
 *  language (MESITA-5956): the dialog's closed sizes and the size_locked
 *  refusal both say it from the two amounts. */
function sizeOpensOnce(usdCents: number, needsUsdCents: number): { key: string; values: Record<string, string> } {
  return { key: "credit.sizeOpensOnce", values: { amount: money(usdCents, "USD"), needs: money(needsUsdCents, "USD") } };
}

/** Why a closed size is closed, as a catalog key and its values (MESITA-5955),
 *  read by the server's code (MESITA-5956): the size below it to be approved
 *  first, the lines that could not be read, else the plain "not open yet".
 *  An older server sends no code: a size named reads as needs_smaller, a
 *  sentence with no size as lines_unread. */
export function closedReason(o: CreditLineOption): { key: string; values: Record<string, string> } {
  const code = o.closed_code ?? (typeof o.needs_usd_cents === "number" ? "needs_smaller" : o.closed_reason ? "lines_unread" : null);
  if (code === "needs_smaller" && typeof o.needs_usd_cents === "number") return sizeOpensOnce(o.usd_cents, o.needs_usd_cents);
  if (code === "lines_unread") return { key: "credit.linesUnread", values: {} };
  return { key: "credit.sizeClosed", values: { amount: money(o.usd_cents, "USD") } };
}

/** The size_locked refusal in the owner's language (MESITA-5956): the server
 *  names the size to hold first (`needs_usd_cents`); the server's English
 *  sentence only when it names none. */
function sizeLockedSentence(
  r: { error: string; extra?: Record<string, unknown> | null },
  usdCents: number | null,
  t: TFunction = EN_T,
): string {
  const needs = r.extra?.needs_usd_cents;
  if (typeof needs !== "number" || usdCents === null) return r.error;
  const s = sizeOpensOnce(usdCents, needs);
  return t(s.key, s.values);
}

/** Whether the dialog offers this size (MESITA-5686). */
export const sizeOpen = (o: CreditLineOption): boolean => o.open !== false;

export type CreditLineCatalog = {
  /** MESITA-5646: the request questionnaire (`credit_questionnaire` on the
   *  wire, a sibling of the catalog), carried here so the request dialog
   *  reads one object; null from an older server: the dialog asks nothing. */
  questionnaire?: CreditQuestionnaire | null;
  currency: string;
  supported: boolean;
  fx: { rate: string; rate_date: string; source: "ecb" | "identity" } | null;
  fx_error: { code: string; error: string; retry_after_s?: number } | null;
  options: CreditLineOption[];
  fee: { min_bps: number; max_bps: number; fee_bps: number };
  terms: { version: string; text: string };
  can_request: boolean;
  blocked_by: CreditLineBlock | null;
  /** MESITA-7239: whether an owner can ask for credit beside the US$10,000
   *  the Commerce agreement brings; absent from an older server. */
  requests_open?: boolean;
  signer: { name: string | null; email: string | null };
};

const STATES: readonly CreditLineState[] = ["pending", "to_accept", "live", "rejected", "withdrawn", "ended"];

export function readCreditLines(v: unknown): CreditLineView[] | null {
  if (!Array.isArray(v)) return null;
  return v.filter((x): x is CreditLineView =>
    !!x && typeof x === "object" && typeof (x as CreditLineView).id === "string" &&
    STATES.includes((x as CreditLineView).state) && typeof (x as CreditLineView).local_cents === "number");
}

export function readCreditLineCatalog(v: unknown): CreditLineCatalog | null {
  if (!v || typeof v !== "object") return null;
  const o = v as CreditLineCatalog;
  if (typeof o.currency !== "string" || !Array.isArray(o.options) || !o.fee || !o.terms) return null;
  return o;
}

/** The headline: room left under the limit, or how far over it. */
export function headline(limitCents: number, outstandingCents: number): { over: boolean; cents: number } {
  return limitCents >= outstandingCents
    ? { over: false, cents: limitCents - outstandingCents }
    : { over: true, cents: outstandingCents - limitCents };
}

export const bpsPct = (bps: number) => `${(bps / 100).toFixed(bps % 100 === 0 ? 0 : 2)}%`;

/** The Credit line row, its table and the request dialog (MESITA-5432) read
 *  in the one money format, the consumer app's: MX$18,000 · US$1,000 ·
 *  MX$170.50. */
export const money = (cents: number, currency: string): string => moneyLabel(cents, currency);

/** The ECB date in words, "28 Nov" (a bare YYYY-MM-DD only; every other date
 *  on the page uses `day()`). */
export function shortDay(isoDate: string | null, lng?: string | null): string {
  if (!isoDate) return "";
  const d = new Date(`${isoDate}T12:00:00Z`);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleDateString(dateLocale(lng, "en-GB"), { day: "numeric", month: "short", timeZone: "UTC" });
}

// ── After a send (MESITA-5432) ─────────────────────────────────────────
// What the request dialog does with the server's answer, as one pure
// decision so the money path is tested without a browser. `code: null` is
// attempt()'s "no answer": the server may or may not have acted, so the same
// request_id is kept and a retry replays it (the EF is idempotent on it).

type SendResult =
  | { ok: true }
  | { ok: false; error: string; code: string | null; extra?: Record<string, unknown> | null };

type AfterSend = {
  /** Close the dialog. */
  close: boolean;
  /** Take a fresh request_id for the next send. */
  newRequestId: boolean;
  /** Refetch the page's payments. */
  refresh: boolean;
  /** Open "Read terms" (MESITA-5849: the text changed under the dialog). */
  openTerms: boolean;
  /** Shown inside the dialog. */
  dialogError: string | null;
  /** Shown in the page's sticky alert. */
  pageError: string | null;
  /** MESITA-5895: on request_limit only, when a slot frees (the server's
   *  retry_at, ISO), null when it sent none. */
  limitRetryAt?: string | null;
};

/** MESITA-5849: what the dialog says when the server answers terms_changed.
 *  The server's own sentence says "Reload the page" for a console too old to
 *  refetch; this one refetches the text itself and opens it. A catalog key
 *  like REQUEST_LIMIT (MESITA-5832): the dialog says it in the owner's
 *  language. */
export const TERMS_CHANGED = "credit.termsChangedOpen";

/** MESITA-5766, MESITA-5895: the dialog's marker for request_limit, and the
 *  catalog key of its sentence: the one source of the words in en and
 *  es-MX, which name the day from `limitRetryAt` (`credit.requestLimit`, or
 *  `credit.requestLimitSoon` when the server sent no day). */
export const REQUEST_LIMIT = "credit.requestLimit";
export const REQUEST_LIMIT_SOON = "credit.requestLimitSoon";

/** MESITA-5895: the day a request slot frees, in the owner's language and
 *  zone ("3 January 2027", "3 de enero de 2027"); null when unreadable. */
export function retryDay(retryAt: string | null | undefined, language: string): string | null {
  if (!retryAt) return null;
  const d = new Date(retryAt);
  if (Number.isNaN(d.getTime())) return null;
  return d.toLocaleDateString(language, { day: "numeric", month: "long", year: "numeric" });
}

const stay = { close: false, openTerms: false, pageError: null } as const;

/** `shown`: the keys of the questions the dialog draws. A refused answer
 *  for a question that is not drawn means the list changed under the dialog.
 *  `sent`: the size sent and the caller's `t`, so a size_locked refusal reads
 *  in the owner's language (MESITA-5956). */
export function afterSend(
  r: SendResult,
  shown: readonly string[] = [],
  sent: { usdCents: number | null; t?: TFunction } = { usdCents: null },
): AfterSend {
  if (r.ok) return { close: true, newRequestId: true, refresh: true, openTerms: false, dialogError: null, pageError: null };
  if (r.code === "rate_changed" && r.extra) {
    return { ...stay, newRequestId: true, refresh: true, dialogError: r.error };
  }
  // MESITA-5849: the text signed is the text shown. Refetch the terms, open
  // them, and wait for a new tap: nothing is sent again by itself.
  if (r.code === "terms_changed") {
    return { ...stay, newRequestId: true, refresh: true, openTerms: true, dialogError: TERMS_CHANGED };
  }
  if (r.code === "pending_exists") {
    return { close: true, newRequestId: false, refresh: true, openTerms: false, dialogError: null, pageError: r.error };
  }
  // MESITA-5686: the size is not open to this place (the page was older than
  // a decision). Refetch so the dialog greys it; nothing was stored.
  if (r.code === "size_locked") {
    return { ...stay, newRequestId: false, refresh: true, dialogError: sizeLockedSentence(r, sent.usdCents, sent.t) };
  }
  // MESITA-5766: the month's requests are used. Nothing was stored; the
  // dialog stays open with the sentence.
  if (r.code === "request_limit") {
    const retryAt = r.extra?.retry_at;
    return { ...stay, newRequestId: false, refresh: false, dialogError: REQUEST_LIMIT, limitRetryAt: typeof retryAt === "string" ? retryAt : null };
  }
  if (r.code === "request_id_conflict") {
    return { ...stay, newRequestId: true, refresh: true, dialogError: r.error };
  }
  // MESITA-5646: the question list changed under an open dialog. Refetch it
  // so the dialog draws today's questions; what was typed stays, by key.
  // MESITA-5849: so does a refusal naming a question the dialog does not draw.
  const field = r.extra?.field;
  if (r.code === "bad_questionnaire" && (r.extra?.reason === "unknown_question" || (typeof field === "string" && !shown.includes(field)))) {
    return { ...stay, newRequestId: false, refresh: true, dialogError: r.error };
  }
  if (r.code === null) {
    return { ...stay, newRequestId: false, refresh: true, dialogError: r.error };
  }
  return { ...stay, newRequestId: false, refresh: false, dialogError: r.error };
}

/** MESITA-5849: the terms changed since the place's last signed line, so the
 *  dialog says so and opens the text. False with no signed line, or when the
 *  last one was signed at the version the dialog shows. */
export function termsChangedSinceLastLine(lines: readonly CreditLineView[], catalog: Pick<CreditLineCatalog, "terms"> | null): boolean {
  if (!catalog) return false;
  const last = lines
    .filter((l) => l.kind === "signed")
    .sort((a, b) => Date.parse(b.signed_at) - Date.parse(a.signed_at))[0];
  return !!last && last.terms_version !== catalog.terms.version;
}

// ── The Credit line row (MESITA-5432) ──────────────────────────────────
// Which of the eight cases the row is in: its one grey line, an optional
// link, and its one action. First matching case wins (the plan's table).

/** MESITA-6751: `accept` is the owner's one recorded click on a line Mesita approved. */
type CreditLineAction = "none" | "request" | "request_more" | "withdraw" | "accept";

export type CreditLineRowCase = {
  case: 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8;
  line: string;
  link: { href: string; label: string } | null;
  action: CreditLineAction;
  /** MESITA-5604: why Mesita did not approve the last request, its
   *  `decision_note`, shown under the line when the line says "Last request
   *  not approved"; absent otherwise. */
  reason?: string | null;
};

export type CreditLineCaseInputs = {
  limit: { limit_cents: number | null; outstanding_cents: number; fee_bps: number | null } | null;
  lines: CreditLineView[];
  catalog: CreditLineCatalog | null;
  currency: string;
  /** Stripe takes cards in the server's mode (the panel's one source). */
  takesCards: boolean;
  /** The Commerce agreement is signed at the current version. */
  agreementSigned: boolean;
  /** The page's open time; "recent" is measured against it, never the clock. */
  now: number;
  /** Formats a timestamp the app's way (`day()`). */
  formatDay: (iso: string | null) => string;
  /** Where "Connect Stripe first" goes: Payments' Stripe row by default
   *  (MESITA-5460). */
  stripeHref?: string;
  /** Where "Sign the Commerce agreement" goes when the agreement row is on
   *  another page; this page's own row by default. */
  agreementHref?: string;
  /** The catalogs' `t` in the owner's language (MESITA-5832); English by
   *  default. The link labels are buttons and stay English. */
  t?: TFunction;
};

/** Why the server will not take a request now (`blocked_by`), in the owner's
 *  words; null when it will. Shown next to a send button that is off, so it
 *  is never off without a reason (MESITA-5577, MESITA-5597). */
export function blockSentence(block: CreditLineBlock | null, t: TFunction = EN_T): string | null {
  switch (block) {
    case null:
      return null;
    case "needs_contract":
    case "stripe_not_charging":
    case "not_owner":
    case "currency_unsupported":
    case "pending_exists":
    case "accept_pending":
      return t(`credit.block.${block}`);
    case "fx_unavailable":
    case "fx_stale":
      return t("credit.block.fx");
    default:
      return t("credit.block.closed");
  }
}

const WEEK_MS = 7 * 86_400_000;
const SUPPORT = "mailto:support@mesita.ai?subject=Credit%20line";

export function creditLineCase(i: CreditLineCaseInputs): CreditLineRowCase {
  const t = i.t ?? EN_T;
  const owner = i.catalog?.blocked_by !== "not_owner";
  const live = i.lines.some((l) => l.state === "live");
  const pending = i.lines.find((l) => l.state === "pending") ?? null;
  // MESITA-6751: Mesita approved it; it is live once the owner accepts it.
  const toAccept = i.lines.find((l) => l.state === "to_accept") ?? null;
  const stripe = !i.takesCards || i.catalog?.blocked_by === "stripe_not_charging";
  const signed = i.lines.filter((l) => l.kind === "signed");
  const latestSigned = signed.slice().sort((a, b) => Date.parse(b.signed_at) - Date.parse(a.signed_at))[0] ?? null;
  const lastRejected = latestSigned?.state === "rejected";
  const reason = lastRejected ? latestSigned.decision_note?.trim() || null : null;
  const usd = (l: CreditLineView) => (l.usd_cents !== null ? money(l.usd_cents, "USD") : money(l.local_cents, l.currency));

  if (i.limit === null) return { case: 1, line: t("credit.row.limitUnread"), link: null, action: "none" };
  if (i.catalog?.supported === false) {
    return { case: 2, line: t("credit.row.currencyUnsupported", { currency: i.currency.toUpperCase() }), link: { href: SUPPORT, label: "Contact Mesita" }, action: "none" };
  }
  if (stripe) {
    return owner
      ? { case: 3, line: "", link: { href: i.stripeHref ?? "#stripe-account", label: "Connect Stripe first" }, action: "none" }
      : { case: 3, line: t("credit.row.ownerStripe"), link: null, action: "none" };
  }
  // MESITA-5895: Mesita's reason stays on the row while the place re-signs.
  const keepReason = !pending && lastRejected ? { reason } : {};
  if (!i.agreementSigned && !live) {
    return { case: 4, line: "", link: { href: i.agreementHref ?? "#loyalty-cards-agreement", label: "Sign the Commerce agreement first" }, action: "none", ...keepReason };
  }

  const fee = i.limit.fee_bps ? ` · ${t("credit.row.fee", { pct: bpsPct(i.limit.fee_bps) })}` : "";
  const usage = live && i.limit.limit_cents != null
    ? `${t("credit.row.used", { used: money(i.limit.outstanding_cents, i.currency), limit: money(i.limit.limit_cents, i.currency) })}${fee}`
    : "";

  if (i.catalog === null) {
    return { case: 5, line: live ? `${usage} · ${t("credit.row.reloadMore")}` : t("credit.row.optionsFailed"), link: null, action: "none" };
  }
  if (!live && toAccept) {
    return { case: 6, line: t(owner ? "credit.row.toAccept" : "credit.row.toAcceptEditor", { amount: usd(toAccept) }), link: null, action: owner ? "accept" : "none" };
  }
  if (!live && pending) {
    return { case: 6, line: t("credit.row.pendingSent", { amount: usd(pending), date: i.formatDay(pending.signed_at) }), link: null, action: owner ? "withdraw" : "none" };
  }
  // MESITA-7239: the one line came with the Commerce agreement and Mesita ended
  // it; with requests off there is nothing to press here.
  const closed = i.catalog.requests_open === false;
  if (!live && closed) {
    return { case: 7, line: t("credit.row.noLineClosed"), link: { href: SUPPORT, label: "Contact Mesita" }, action: "none" };
  }
  if (!live) {
    const base = owner ? t("credit.row.noLineOwner") : t("credit.row.noLineEditor");
    return lastRejected
      ? { case: 7, line: `${base} · ${t("credit.row.lastRejected")}`, link: null, action: owner ? "request" : "none", reason }
      : { case: 7, line: base, link: null, action: owner ? "request" : "none" };
  }

  const approved = signed
    .filter((l) => l.state === "live" && l.decided_at && i.now - Date.parse(l.decided_at) < WEEK_MS)
    .sort((a, b) => Date.parse(b.decided_at!) - Date.parse(a.decided_at!))[0] ?? null;
  // The signature is missing or older than the current terms (MESITA-5577):
  // the server refuses a request, so the row offers the signature instead.
  if (owner && !pending && i.catalog.blocked_by === "needs_contract") {
    return { case: 8, line: usage, link: { href: i.agreementHref ?? "#loyalty-cards-agreement", label: closed ? "Sign the Commerce agreement" : "Sign the Commerce agreement to request more" }, action: "none", ...(approved ? {} : keepReason) };
  }
  const rejectedSuffix = !pending && !approved && lastRejected;
  const suffix = toAccept
    ? ` · ${t(owner ? "credit.row.toAccept" : "credit.row.toAcceptEditor", { amount: usd(toAccept) })}`
    : pending
    ? ` · ${t("credit.row.pendingWaiting", { amount: usd(pending) })}`
    : approved
      ? ` · ${t("credit.row.added", { amount: money(approved.local_cents, approved.currency), date: i.formatDay(approved.decided_at) })}`
      : lastRejected
        ? ` · ${t("credit.row.lastRejected")}`
        : !owner && !closed
          ? ` · ${t("credit.row.ownerCanMore")}`
          : "";
  const action = !owner ? "none" : toAccept ? "accept" : pending ? "withdraw" : closed ? "none" : "request_more";
  return rejectedSuffix
    ? { case: 8, line: `${usage}${suffix}`, link: null, action, reason }
    : { case: 8, line: `${usage}${suffix}`, link: null, action };
}

// ── The decision notice (MESITA-5737) ───────────────────────────────────

/** business-place-get's `credit_decision`: the place's newest credit line
 *  request Mesita approved or rejected that nobody who runs the place has
 *  read yet. The side menu's dot and the notice on Payments. */
export type CreditDecision = {
  line_id: string;
  decision: "approved" | "rejected";
  usd_cents: number | null;
  local_cents: number;
  currency: string;
  /** Mesita's reason on a rejection; null when none was written. */
  note: string | null;
  decided_at: string;
};

/** The server's `credit_decision`, or null when it sent none (an older
 *  server, or a shape this build cannot read: no dot rather than a wrong one). */
export function readCreditDecision(v: unknown): CreditDecision | null {
  if (!v || typeof v !== "object") return null;
  const d = v as Record<string, unknown>;
  if (typeof d.line_id !== "string" || (d.decision !== "approved" && d.decision !== "rejected")) return null;
  if (typeof d.local_cents !== "number" || typeof d.currency !== "string" || typeof d.decided_at !== "string") return null;
  return {
    line_id: d.line_id,
    decision: d.decision,
    usd_cents: typeof d.usd_cents === "number" ? d.usd_cents : null,
    local_cents: d.local_cents,
    currency: d.currency,
    note: typeof d.note === "string" && d.note.trim() ? d.note : null,
    decided_at: d.decided_at,
  };
}

// ── The owner accepts (MESITA-6751) ─────────────────────────────────────
// Mesita approved a line; the owner accepts its amount with one recorded
// click. The local amount is fixed at the day's ECB rate at that click, so
// the dialog shows the size at the rate the page read (the catalog's), and
// the server answers rate_changed with the new amount when the day moved.

/** What the accept dialog shows: the line's US$ size at today's rate, or
 *  null when the rate or the size is unread (the button stays off). */
export function acceptQuote(
  line: Pick<CreditLineView, "usd_cents" | "currency">,
  catalog: Pick<CreditLineCatalog, "fx" | "options" | "terms"> | null,
): { usd_cents: number; local_cents: number; rate: string; rate_date: string; source: "ecb" | "identity"; terms_version: string } | null {
  if (!catalog?.fx || line.usd_cents === null) return null;
  const option = catalog.options.find((o) => o.usd_cents === line.usd_cents);
  if (!option) return null;
  return {
    usd_cents: line.usd_cents,
    local_cents: option.local_cents,
    rate: catalog.fx.rate,
    rate_date: catalog.fx.rate_date,
    source: catalog.fx.source,
    terms_version: catalog.terms.version,
  };
}

/** What the Commerce agreement brings (MESITA-7239): US$10,000 and what that is in
 *  the place's currency at the rate the page read; null when the rate is
 *  unread. The server fixes the amount as the owner signs. */
const INCLUDED_LINE_USD_CENTS = 1_000_000;
export function includedCredit(catalog: Pick<CreditLineCatalog, "fx" | "options" | "currency"> | null): { usd: string; local: string | null } | null {
  const option = catalog?.fx ? catalog.options.find((o) => o.usd_cents === INCLUDED_LINE_USD_CENTS) : null;
  if (!catalog?.fx || !option) return null;
  const usd = money(INCLUDED_LINE_USD_CENTS, "USD");
  return { usd, local: catalog.fx.source === "identity" ? null : money(option.local_cents, catalog.currency) };
}
