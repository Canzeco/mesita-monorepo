// The balance limit (MESITA-7407; stored as credit lines, MESITA-5409): the
// twin of supabase/functions/_shared/business/credit-lines.ts as Business
// reads it. Display only: every amount, rate and state is the server's.
import { moneyLabel } from "@mesita/place-profile/lib/money";
import type { TFunction } from "i18next";
import { EN_T } from "@/i18n/english";

import { dateLocale } from "@/i18n/date-locale";
import { word } from "@/i18n/word";

/** `approved` is a limit Mesita approved that waits for Stripe; it is live
 *  once the place's Stripe account takes payments. */
type CreditLineState = "pending" | "approved" | "live" | "rejected" | "withdrawn" | "ended";
type CreditLineKind = "signed" | "legacy" | "manual";

export type CreditLineView = {
  id: string;
  /** 1 = the oldest live line; null when not live. */
  seq: number | null;
  state: CreditLineState;
  kind: CreditLineKind;
  /** The new total asked for, in US cents; null for a granted one. */
  usd_cents: number | null;
  /** The limit it was asked from (0 = the first). */
  raises_from_usd_cents?: number;
  currency: string;
  /** The increase alone, in the place's currency. */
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
  /** When it went live. */
  accepted_at?: string | null;
  used_cents: number;
  remaining_cents: number;
};

export type CreditLineBlock =
  | "not_owner"
  /** The terms are not accepted at the current version (MESITA-5577). */
  | "needs_contract"
  | "currency_unsupported"
  | "pending_exists"
  /** An approved limit waits for Stripe. */
  | "approved_waiting"
  | "fx_unavailable"
  | "fx_stale";

/** One size of the catalog, the new total: what the limit would be in the
 *  place's money today, and whether the place can ask for it. The server
 *  marks each one; the app never computes the rule. */
export type CreditLineOption = {
  usd_cents: number;
  local_cents: number;
  open: boolean;
  /** The size to hold first, when closed_code is needs_smaller. */
  needs_usd_cents: number | null;
  /** `held` is not above the limit the place has. */
  closed_code: "held" | "needs_smaller" | "lines_unread" | null;
};

/** The sentence a size the place cannot ask for yet reads, in the owner's
 *  language (MESITA-5956): the dialog's closed sizes and the size_locked
 *  refusal both say it from the two amounts. */
function sizeOpensOnce(usdCents: number, needsUsdCents: number): { key: string; values: Record<string, string> } {
  return { key: "credit.sizeOpensOnce", values: { amount: money(usdCents, "USD"), needs: money(needsUsdCents, "USD") } };
}

/** Why a closed size is closed, as a catalog key and its values, by the
 *  server's code (MESITA-5956). */
export function closedReason(o: CreditLineOption, special = false): { key: string; values: Record<string, string> } {
  if (o.closed_code === "needs_smaller" && o.needs_usd_cents !== null) {
    const s = sizeOpensOnce(o.usd_cents, o.needs_usd_cents);
    return special ? { ...s, key: "credit.special.sizeOpensOnce" } : s;
  }
  if (o.closed_code === "lines_unread") return { key: special ? "credit.special.row.limitUnread" : "credit.linesUnread", values: {} };
  return { key: special ? "credit.special.sizeClosed" : "credit.sizeClosed", values: { amount: money(o.usd_cents, "USD") } };
}

/** The size_locked refusal in the owner's language: the server names the size
 *  to hold first; its English sentence only when it names none. */
function sizeLockedSentence(
  r: { error: string; extra?: Record<string, unknown> | null },
  usdCents: number | null,
  t: TFunction = EN_T,
  special = false,
): string {
  const needs = r.extra?.needs_usd_cents;
  if (typeof needs !== "number" || usdCents === null) return r.error;
  const s = sizeOpensOnce(usdCents, needs);
  return t(special ? "credit.special.sizeOpensOnce" : s.key, s.values);
}

export type CreditLineCatalog = {
  currency: string;
  supported: boolean;
  fx: { rate: string; rate_date: string; source: "ecb" | "identity" } | null;
  fx_error: { code: string; error: string; retry_after_s?: number } | null;
  options: CreditLineOption[];
  fee: { min_bps: number; max_bps: number; fee_bps: number };
  terms: { version: string; text: string };
  can_request: boolean;
  blocked_by: CreditLineBlock | null;
  signer: { name: string | null; email: string | null };
};

const STATES: readonly CreditLineState[] = ["pending", "approved", "live", "rejected", "withdrawn", "ended"];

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

/** Every amount on these pages, in the one money format, the consumer app's:
 *  MX$18,000 · US$1,000 · MX$170.50. */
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

/** `sent`: the size sent and the caller's `t`, so a size_locked refusal reads
 *  in the owner's language (MESITA-5956). */
export function afterSend(
  r: SendResult,
  sent: { usdCents: number | null; t?: TFunction; special?: boolean } = { usdCents: null },
): AfterSend {
  if (r.ok) return { close: true, newRequestId: true, refresh: true, openTerms: false, dialogError: null, pageError: null };
  // MESITA-5849: the text accepted is the text shown. Refetch the terms, open
  // them, and wait for a new tap: nothing is sent again by itself.
  if (r.code === "terms_changed") {
    return { ...stay, newRequestId: true, refresh: true, openTerms: true, dialogError: TERMS_CHANGED };
  }
  if (r.code === "pending_exists") {
    return { close: true, newRequestId: false, refresh: true, openTerms: false, dialogError: null, pageError: r.error };
  }
  // The size is not open to this place (the page was older than a decision).
  // Refetch so the dialog closes it; nothing was stored.
  if (r.code === "size_locked" || r.code === "limit_not_higher") {
    const dialogError = r.code === "size_locked" ? sizeLockedSentence(r, sent.usdCents, sent.t, sent.special) : (sent.t ?? EN_T)(sent.special ? "credit.special.notHigher" : "credit.notHigher");
    return { ...stay, newRequestId: false, refresh: true, dialogError };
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
  if (r.code === null) {
    return { ...stay, newRequestId: false, refresh: true, dialogError: r.error };
  }
  return { ...stay, newRequestId: false, refresh: false, dialogError: r.error };
}

/** The limit live today: its US$ size, null with none or with only granted
 *  rows. */
export function liveUsd(lines: readonly CreditLineView[]): number | null {
  const sizes = lines.filter((l) => l.state === "live" && l.usd_cents !== null).map((l) => l.usd_cents as number);
  return sizes.length > 0 ? Math.max(...sizes) : null;
}

/** The last request, when Mesita did not approve it: its reason, "" when none
 *  was written; null when the last request was not rejected. */
export function lastRejection(lines: readonly CreditLineView[]): string | null {
  const last = lines.filter((l) => l.kind === "signed").sort((a, b) => Date.parse(b.signed_at) - Date.parse(a.signed_at))[0];
  return last?.state === "rejected" ? (last.decision_note?.trim() ?? "") : null;
}

// ── The Balance limit row (MESITA-5432, MESITA-7407) ───────────────────
// Its status box, its one grey line, an optional link and its one action.
// First matching case wins.

type CreditLineAction = "none" | "request" | "request_more" | "withdraw";

export type CreditLineRowCase = {
  /** The status box; null when the row is a failed read. */
  state: { label: string; color: "green" | "amber" | "red" | "grey" } | null;
  line: string;
  link: { href: string; label: string } | null;
  action: CreditLineAction;
  /** Mesita's reason on the last request, shown under the line; null when it
   *  was not rejected or none was written. */
  reason: string | null;
};

export type CreditLineCaseInputs = {
  limit: { limit_cents: number | null; outstanding_cents: number; fee_bps: number | null } | null;
  lines: CreditLineView[];
  catalog: CreditLineCatalog | null;
  currency: string;
  /** The terms are accepted at the current version. */
  agreementSigned: boolean;
  /** Formats a timestamp the app's way (`day()`). */
  formatDay: (iso: string | null) => string;
  /** The catalogs' `t` in the owner's language (MESITA-5832); English by
   *  default. The link labels are buttons and stay English. */
  t?: TFunction;
  /** MESITA-7726: the row is Future Sales capacity. It reads its own sentences
   *  and never the balance limit's Mesita fee: Special has shares, said on
   *  Sell and on each sale. */
  special?: boolean;
  /** can_edit: only the owner requests or withdraws, whatever the catalog
   *  says or failed to say (MESITA-7752). */
  canEdit?: boolean;
};

/** Why the server will not take a request now (`blocked_by`), in the owner's
 *  words; null when it will. Shown next to a send button that is off, so it
 *  is never off without a reason (MESITA-5577, MESITA-5597). */
export function blockSentence(block: CreditLineBlock | null, t: TFunction = EN_T): string | null {
  switch (block) {
    case null:
      return null;
    case "needs_contract":
    case "not_owner":
    case "currency_unsupported":
    case "pending_exists":
    case "approved_waiting":
      return t(`credit.block.${block}`);
    case "fx_unavailable":
    case "fx_stale":
      return t("credit.block.fx");
    default:
      return t("credit.block.closed");
  }
}

const SUPPORT = "mailto:support@mesita.ai?subject=Prepaid%20capacity";
const SPECIAL_SUPPORT = "mailto:support@mesita.ai?subject=Future%20Sales%20capacity";
const TERMS_LINK = { href: "#loyalty-cards-agreement", get label() { return word("commerce.label.signTheAgreementFirst"); } };
const LIVE = { get label() { return word("commerce.label.live"); }, color: "green" } as const;
const PENDING = { get label() { return word("commerce.label.pending"); }, color: "amber" } as const;
const APPROVED = { get label() { return word("commerce.label.approved"); }, color: "amber" } as const;
const REJECTED = { get label() { return word("commerce.label.notApproved"); }, color: "red" } as const;
const OFF = { get label() { return word("commerce.label.notAvailable"); }, color: "grey" } as const;

export function creditLineCase(i: CreditLineCaseInputs): CreditLineRowCase {
  const t = i.t ?? EN_T;
  const none = { link: null, action: "none", reason: null } as const;
  const owner = i.canEdit !== false && i.catalog?.blocked_by !== "not_owner";
  const live = i.lines.some((l) => l.state === "live");
  const pending = i.lines.find((l) => l.state === "pending") ?? null;
  const approved = i.lines.find((l) => l.state === "approved") ?? null;
  const rejection = lastRejection(i.lines);
  const usd = (l: CreditLineView) => (l.usd_cents !== null ? money(l.usd_cents, "USD") : money(l.local_cents, l.currency));

  const special = i.special === true;
  const own = (key: string) => (special ? `credit.special.row.${key}` : `credit.row.${key}`);
  if (i.limit === null) return { ...none, state: null, line: t(own("limitUnread")) };
  const size = liveUsd(i.lines);
  const now = live && i.limit.limit_cents !== null
    ? [size !== null ? money(size, "USD") : money(i.limit.limit_cents, i.currency), !special && i.limit.fee_bps ? t("credit.row.fee", { pct: bpsPct(i.limit.fee_bps) }) : null].filter(Boolean).join(" · ")
    : null;
  const after = (s: string) => (now ? `${now} · ${s}` : s);

  if (approved) return { ...none, state: live ? LIVE : APPROVED, line: after(t("credit.row.approved", { amount: usd(approved) })) };
  if (pending) {
    const sent = t("credit.row.pendingSent", { amount: usd(pending), date: i.formatDay(pending.signed_at) });
    return { ...none, state: live ? LIVE : PENDING, line: after(sent), action: owner ? "withdraw" : "none" };
  }
  if (i.catalog === null) return { ...none, state: live ? LIVE : null, line: after(t("credit.row.optionsFailed")) };
  if (!i.catalog.supported) {
    return { ...none, state: live ? LIVE : OFF, line: after(t(own("currencyUnsupported"), { currency: i.currency.toUpperCase() })), link: { href: special ? SPECIAL_SUPPORT : SUPPORT, label: t("credit.label.contactMesita") } };
  }
  const reason = rejection || null;
  if (!i.agreementSigned) return { ...none, state: live ? LIVE : OFF, line: now ?? "", link: owner ? TERMS_LINK : null, reason };
  const rejected = rejection === null ? null : t("credit.row.lastRejected");
  if (live) {
    const more = owner && i.catalog.options.some((o) => o.open);
    return { state: LIVE, line: rejected ? after(rejected) : (now ?? ""), link: null, action: more ? "request_more" : "none", reason };
  }
  const base = t(own(owner ? "noLineOwner" : "noLineEditor"));
  return { state: rejected ? REJECTED : null, line: base, link: null, action: owner ? "request" : "none", reason };
}

// ── The decision notice (MESITA-5737) ───────────────────────────────────

/** business-place-get's `credit_decision`: the place's newest
 *  balance limit request Mesita approved or rejected that nobody who runs the place has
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
