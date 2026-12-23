import { moneyLabel } from "@/generated/shared/lib/money";

// THE BALANCE LIMIT, AS BUSINESS READS IT: a cited port of web-business
// lib/credit-lines.ts (MESITA-7407). Display only: every amount, rate and state
// is the server's. Asking for a limit happens on the web console; the app shows
// where it stands and opens that page.

type T = (key: string, values?: Record<string, unknown>) => string;

/** `approved` is a limit Mesita approved that waits for Stripe; it is live
 *  once the place's Stripe account takes payments. */
export type CreditLineState = "pending" | "approved" | "live" | "rejected" | "withdrawn" | "ended";
export type CreditLineKind = "signed" | "legacy" | "manual";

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

export function readCreditLines(v: unknown): CreditLineView[] {
  if (!Array.isArray(v)) return [];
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

export const money = (cents: number, currency: string): string => moneyLabel(cents, currency);

/** "28 Nov" from a bare YYYY-MM-DD (the ECB date). */
export function shortDay(isoDate: string | null, lng: string): string {
  if (!isoDate) return "";
  const d = new Date(`${isoDate}T12:00:00Z`);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleDateString(lng === "en" ? "en-GB" : lng, { day: "numeric", month: "short", timeZone: "UTC" });
}

/** "4 Mar 2027": the web's `day()` in its one fixed zone. */
export function fullDay(iso: string | null | undefined, lng: string): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleDateString(lng === "en" ? "en-GB" : lng, { month: "short", day: "numeric", year: "numeric", timeZone: "America/Monterrey" });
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
  state: { label: "Live" | "Pending" | "Approved" | "Not approved" | "Not available"; tone: "green" | "amber" | "red" | "grey" } | null;
  line: string;
  link: { to: "agreement" | "support"; label: string } | null;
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
  t: T;
  /** MESITA-7726: the row is Future Sales capacity: its own sentences, and never
   *  the balance limit's Mesita fee. */
  special?: boolean;
  /** can_edit: only the owner requests or withdraws, whatever the catalog
   *  says or failed to say (MESITA-7752). */
  canEdit?: boolean;
};

const TERMS_LINK = { to: "agreement", label: "Sign the Commerce agreement first" } as const;
const LIVE = { label: "Live", tone: "green" } as const;
const PENDING = { label: "Pending", tone: "amber" } as const;
const APPROVED = { label: "Approved", tone: "amber" } as const;
const REJECTED = { label: "Not approved", tone: "red" } as const;
const OFF = { label: "Not available", tone: "grey" } as const;

export function creditLineCase(i: CreditLineCaseInputs): CreditLineRowCase {
  const t = i.t;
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
    return { ...none, state: live ? LIVE : OFF, line: after(t(own("currencyUnsupported"), { currency: i.currency.toUpperCase() })), link: { to: "support", label: "Contact Mesita" } };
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
