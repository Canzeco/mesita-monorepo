import { moneyLabel } from "@/generated/shared/lib/money";

// CREDIT, AS BUSINESS READS IT: a cited port of web-business
// lib/credit-lines.ts and lib/credit-questionnaire.ts (MESITA-5409,
// MESITA-5432, MESITA-5646, MESITA-5849). Display only: every amount, rate
// and state is the server's. The web files import the console's `@/…`
// paths, so the phone keeps this port; credit.test.ts pins the money paths.

type T = (key: string, values?: Record<string, unknown>) => string;

/** MESITA-6751: `to_accept` is approved by Mesita and waits for the owner's acceptance. */
export type CreditLineState = "pending" | "to_accept" | "live" | "rejected" | "withdrawn" | "ended";
export type CreditLineKind = "signed" | "legacy" | "manual";

export type CreditLineView = {
  id: string;
  seq: number | null;
  state: CreditLineState;
  kind: CreditLineKind;
  usd_cents: number | null;
  currency: string;
  local_cents: number;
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
  accepted_at?: string | null;
  used_cents: number;
  remaining_cents: number;
};

export type CreditLineBlock = "not_owner" | "stripe_not_charging" | "needs_contract" | "currency_unsupported" | "pending_exists" | "accept_pending" | "fx_unavailable" | "fx_stale";

export type CreditLineOption = {
  usd_cents: number;
  local_cents: number;
  open?: boolean;
  closed_reason?: string | null;
  needs_usd_cents?: number | null;
  closed_code?: "needs_smaller" | "lines_unread" | null;
};

export type Question =
  | { key: string; label: string; kind: "text"; max: number; hint?: string }
  | { key: string; label: string; kind: "integer"; min: number; max: number; hint?: string }
  | { key: string; label: string; kind: "choice"; options: { value: string; label: string }[]; hint?: string }
  | { key: string; label: string; kind: "boolean"; hint?: string };
export type AnswerValue = string | number | boolean;
export type CreditQuestionnaire = { questions: Question[]; last_answers: Record<string, AnswerValue> | null };
export type AnswerDraft = Record<string, string | boolean>;

export type CreditLineCatalog = {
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
  signer: { name: string | null; email: string | null };
};

export const money = (cents: number, currency: string): string => moneyLabel(cents, currency);
export const bpsPct = (bps: number) => `${(bps / 100).toFixed(bps % 100 === 0 ? 0 : 2)}%`;

/** Room left under the limit, or how far over it. */
export function headline(limitCents: number, outstandingCents: number): { over: boolean; cents: number } {
  return limitCents >= outstandingCents ? { over: false, cents: limitCents - outstandingCents } : { over: true, cents: outstandingCents - limitCents };
}

const STATES: readonly CreditLineState[] = ["pending", "to_accept", "live", "rejected", "withdrawn", "ended"];
export function readCreditLines(v: unknown): CreditLineView[] {
  if (!Array.isArray(v)) return [];
  return v.filter(
    (x): x is CreditLineView => !!x && typeof x === "object" && typeof (x as CreditLineView).id === "string" && STATES.includes((x as CreditLineView).state) && typeof (x as CreditLineView).local_cents === "number",
  );
}

function readQuestion(v: unknown): Question | null {
  if (!v || typeof v !== "object") return null;
  const o = v as Record<string, unknown>;
  if (typeof o.key !== "string" || !o.key || typeof o.label !== "string") return null;
  const base = { key: o.key, label: o.label, ...(typeof o.hint === "string" && o.hint ? { hint: o.hint } : {}) };
  if (o.kind === "text" && typeof o.max === "number") return { ...base, kind: "text", max: o.max };
  if (o.kind === "integer" && typeof o.min === "number" && typeof o.max === "number") return { ...base, kind: "integer", min: o.min, max: o.max };
  if (o.kind === "boolean") return { ...base, kind: "boolean" };
  if (o.kind === "choice" && Array.isArray(o.options)) {
    const options = o.options.filter(
      (x): x is { value: string; label: string } => !!x && typeof x === "object" && typeof (x as { value?: unknown }).value === "string" && typeof (x as { label?: unknown }).label === "string",
    );
    return { ...base, kind: "choice", options: options.map((x) => ({ value: x.value, label: x.label })) };
  }
  return null;
}

function readQuestionnaire(v: unknown): CreditQuestionnaire | null {
  if (!v || typeof v !== "object") return null;
  const o = v as { questions?: unknown; last_answers?: unknown };
  if (!Array.isArray(o.questions)) return null;
  const questions = o.questions.map(readQuestion).filter((q): q is Question => q !== null);
  const last: Record<string, AnswerValue> = {};
  if (o.last_answers && typeof o.last_answers === "object" && !Array.isArray(o.last_answers)) {
    for (const [k, a] of Object.entries(o.last_answers as Record<string, unknown>)) if (typeof a === "string" || typeof a === "number" || typeof a === "boolean") last[k] = a;
  }
  return { questions, last_answers: Object.keys(last).length > 0 ? last : null };
}

/** `credit_line_catalog` with its sibling `credit_questionnaire`, or null. */
export function readCatalog(catalog: unknown, questionnaire: unknown): CreditLineCatalog | null {
  if (!catalog || typeof catalog !== "object") return null;
  const o = catalog as CreditLineCatalog;
  if (typeof o.currency !== "string" || !Array.isArray(o.options) || !o.fee || !o.terms) return null;
  return { ...o, questionnaire: readQuestionnaire(questionnaire) };
}

/** Whether the dialog offers this size (MESITA-5686). */
export const sizeOpen = (o: CreditLineOption): boolean => o.open !== false;

function sizeOpensOnce(usdCents: number, needsUsdCents: number) {
  return { key: "credit.sizeOpensOnce", values: { amount: money(usdCents, "USD"), needs: money(needsUsdCents, "USD") } };
}

/** Why a closed size is closed, as a catalog key and its values. */
export function closedReason(o: CreditLineOption): { key: string; values: Record<string, string> } {
  const code = o.closed_code ?? (typeof o.needs_usd_cents === "number" ? "needs_smaller" : o.closed_reason ? "lines_unread" : null);
  if (code === "needs_smaller" && typeof o.needs_usd_cents === "number") return sizeOpensOnce(o.usd_cents, o.needs_usd_cents);
  if (code === "lines_unread") return { key: "credit.linesUnread", values: {} };
  return { key: "credit.sizeClosed", values: { amount: money(o.usd_cents, "USD") } };
}

function sizeLockedSentence(r: { error: string; extra?: Record<string, unknown> | null }, usdCents: number | null, t?: T): string {
  const needs = r.extra?.needs_usd_cents;
  if (typeof needs !== "number" || usdCents === null || !t) return r.error;
  const s = sizeOpensOnce(usdCents, needs);
  return t(s.key, s.values);
}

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

/** The day a request slot frees, or null. */
export function retryDay(retryAt: string | null | undefined, lng: string): string | null {
  if (!retryAt) return null;
  const d = new Date(retryAt);
  if (Number.isNaN(d.getTime())) return null;
  return d.toLocaleDateString(lng, { day: "numeric", month: "long", year: "numeric" });
}

// ── After a send ─────────────────────────────────────────────────────
// `code: null` is "no answer": the server may have acted, so the same
// request_id is kept and a retry replays it (the door is idempotent on it).

export type SendResult = { ok: true } | { ok: false; error: string; code: string | null; extra?: Record<string, unknown> | null };
export type AfterSend = {
  close: boolean;
  newRequestId: boolean;
  refresh: boolean;
  openTerms: boolean;
  dialogError: string | null;
  pageError: string | null;
  limitRetryAt?: string | null;
};

export const TERMS_CHANGED = "credit.termsChangedOpen";
export const REQUEST_LIMIT = "credit.requestLimit";
export const REQUEST_LIMIT_SOON = "credit.requestLimitSoon";

const stay = { close: false, openTerms: false, pageError: null } as const;

export function afterSend(r: SendResult, shown: readonly string[] = [], sent: { usdCents: number | null; t?: T } = { usdCents: null }): AfterSend {
  if (r.ok) return { close: true, newRequestId: true, refresh: true, openTerms: false, dialogError: null, pageError: null };
  if (r.code === "rate_changed" && r.extra) return { ...stay, newRequestId: true, refresh: true, dialogError: r.error };
  if (r.code === "terms_changed") return { ...stay, newRequestId: true, refresh: true, openTerms: true, dialogError: TERMS_CHANGED };
  if (r.code === "pending_exists") return { close: true, newRequestId: false, refresh: true, openTerms: false, dialogError: null, pageError: r.error };
  if (r.code === "size_locked") return { ...stay, newRequestId: false, refresh: true, dialogError: sizeLockedSentence(r, sent.usdCents, sent.t) };
  if (r.code === "request_limit") {
    const retryAt = r.extra?.retry_at;
    return { ...stay, newRequestId: false, refresh: false, dialogError: REQUEST_LIMIT, limitRetryAt: typeof retryAt === "string" ? retryAt : null };
  }
  if (r.code === "request_id_conflict") return { ...stay, newRequestId: true, refresh: true, dialogError: r.error };
  const field = r.extra?.field;
  if (r.code === "bad_questionnaire" && (r.extra?.reason === "unknown_question" || (typeof field === "string" && !shown.includes(field)))) {
    return { ...stay, newRequestId: false, refresh: true, dialogError: r.error };
  }
  if (r.code === null) return { ...stay, newRequestId: false, refresh: true, dialogError: r.error };
  return { ...stay, newRequestId: false, refresh: false, dialogError: r.error };
}

/** The terms changed since the place's last signed line. */
export function termsChangedSinceLastLine(lines: readonly CreditLineView[], catalog: Pick<CreditLineCatalog, "terms"> | null): boolean {
  if (!catalog) return false;
  const last = lines.filter((l) => l.kind === "signed").sort((a, b) => Date.parse(b.signed_at) - Date.parse(a.signed_at))[0];
  return !!last && last.terms_version !== catalog.terms.version;
}

// ── The Credit line row: which of the eight cases ────────────────────

export type CreditLineAction = "none" | "request" | "request_more" | "withdraw" | "accept";
/** `link.to`: the box the missing step is in (the web's anchor). */
export type CreditLineRowCase = {
  case: 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8;
  line: string;
  link: { to: "stripe" | "agreement" | "support"; label: string } | null;
  action: CreditLineAction;
  reason?: string | null;
};

export type CreditLineCaseInputs = {
  limit: { limit_cents: number | null; outstanding_cents: number; fee_bps: number | null } | null;
  lines: CreditLineView[];
  catalog: CreditLineCatalog | null;
  currency: string;
  takesCards: boolean;
  agreementSigned: boolean;
  now: number;
  formatDay: (iso: string | null) => string;
  t: T;
};

export function blockSentence(block: CreditLineBlock | null, t: T): string | null {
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

export function creditLineCase(i: CreditLineCaseInputs): CreditLineRowCase {
  const t = i.t;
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
    return { case: 2, line: t("credit.row.currencyUnsupported", { currency: i.currency.toUpperCase() }), link: { to: "support", label: "Contact Mesita" }, action: "none" };
  }
  if (stripe) {
    return owner ? { case: 3, line: "", link: { to: "stripe", label: "Connect Stripe first" }, action: "none" } : { case: 3, line: t("credit.row.ownerStripe"), link: null, action: "none" };
  }
  const keepReason = !pending && lastRejected ? { reason } : {};
  if (!i.agreementSigned && !live) return { case: 4, line: "", link: { to: "agreement", label: "Sign the Commerce agreement first" }, action: "none", ...keepReason };

  const fee = i.limit.fee_bps ? ` · ${t("credit.row.fee", { pct: bpsPct(i.limit.fee_bps) })}` : "";
  const usage = live && i.limit.limit_cents != null ? `${t("credit.row.used", { used: money(i.limit.outstanding_cents, i.currency), limit: money(i.limit.limit_cents, i.currency) })}${fee}` : "";

  if (i.catalog === null) return { case: 5, line: live ? `${usage} · ${t("credit.row.reloadMore")}` : t("credit.row.optionsFailed"), link: null, action: "none" };
  if (!live && toAccept) {
    return { case: 6, line: t(owner ? "credit.row.toAccept" : "credit.row.toAcceptEditor", { amount: usd(toAccept) }), link: null, action: owner ? "accept" : "none" };
  }
  if (!live && pending) return { case: 6, line: t("credit.row.pendingSent", { amount: usd(pending), date: i.formatDay(pending.signed_at) }), link: null, action: owner ? "withdraw" : "none" };
  if (!live) {
    const base = owner ? t("credit.row.noLineOwner") : t("credit.row.noLineEditor");
    return lastRejected
      ? { case: 7, line: `${base} · ${t("credit.row.lastRejected")}`, link: null, action: owner ? "request" : "none", reason }
      : { case: 7, line: base, link: null, action: owner ? "request" : "none" };
  }

  const approved =
    signed.filter((l) => l.state === "live" && l.decided_at && i.now - Date.parse(l.decided_at) < WEEK_MS).sort((a, b) => Date.parse(b.decided_at ?? "") - Date.parse(a.decided_at ?? ""))[0] ?? null;
  if (owner && !pending && i.catalog.blocked_by === "needs_contract") {
    return { case: 8, line: usage, link: { to: "agreement", label: "Sign the Commerce agreement to request more" }, action: "none", ...(approved ? {} : keepReason) };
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
        : !owner
          ? ` · ${t("credit.row.ownerCanMore")}`
          : "";
  const action = !owner ? "none" : toAccept ? "accept" : pending ? "withdraw" : "request_more";
  return rejectedSuffix ? { case: 8, line: `${usage}${suffix}`, link: null, action, reason } : { case: 8, line: `${usage}${suffix}`, link: null, action };
}

// ── The questionnaire ────────────────────────────────────────────────

const MONEY_KEYS: ReadonlySet<string> = new Set(["average_bill"]);
export const isMoneyQuestion = (q: Question): boolean => q.kind === "integer" && MONEY_KEYS.has(q.key);

/** The dialog as it opens: each question pre-filled from the last answers when the value still fits. */
export function draftFromLast(q: CreditQuestionnaire): AnswerDraft {
  const draft: AnswerDraft = {};
  for (const question of q.questions) {
    const last = q.last_answers?.[question.key];
    if (last === undefined) continue;
    if (question.kind === "boolean") {
      if (typeof last === "boolean") draft[question.key] = last;
    } else if (question.kind === "integer") {
      if (typeof last === "number" && Number.isInteger(last)) draft[question.key] = String(last);
    } else if (question.kind === "choice") {
      if (typeof last === "string" && question.options.some((o) => o.value === last)) draft[question.key] = last;
    } else if (typeof last === "string") {
      draft[question.key] = last;
    }
  }
  return draft;
}

/** What a typed whole number keeps: its digits (and a leading minus only where allowed). */
export function digitsOnly(text: string, allowNegative = false): string {
  const digits = text.replace(/\D/g, "").slice(0, 15);
  return allowNegative && text.trim().startsWith("-") ? `-${digits}` : digits;
}

export type AnswersResult = { ok: true; answers: Record<string, AnswerValue> } | { ok: false; field: string; error: string };
export type DraftSentences = { blank: (label: string) => string; whole: (label: string) => string };

/** The body's `questionnaire`; a blank answer stops here, every other rule is the door's. */
export function answersFromDraft(questions: readonly Question[], draft: AnswerDraft, say: DraftSentences): AnswersResult {
  const answers: Record<string, AnswerValue> = {};
  for (const q of questions) {
    const raw = draft[q.key];
    const blank = { ok: false as const, field: q.key, error: say.blank(q.label) };
    if (q.kind === "boolean") {
      if (typeof raw !== "boolean") return blank;
      answers[q.key] = raw;
      continue;
    }
    const text = typeof raw === "string" ? raw.trim() : "";
    if (!text) return blank;
    if (q.kind === "integer") {
      if (!/^-?\d{1,15}$/.test(text)) return { ok: false, field: q.key, error: say.whole(q.label) };
      answers[q.key] = Number(text);
    } else {
      answers[q.key] = text;
    }
  }
  return { ok: true, answers };
}

/** The question a `bad_questionnaire` refusal points at, when it is on screen. */
export function refusedField(extra: Record<string, unknown> | null | undefined, questions: readonly Question[]): string | null {
  const field = extra?.field;
  return typeof field === "string" && questions.some((q) => q.key === field) ? field : null;
}

// ── The owner accepts (MESITA-6751) ──────────────────────────────────
// The web console's acceptQuote (lib/credit-lines.ts): the approved line's
// US$ size at the rate the page read; null when either is unread.
export function acceptQuote(
  line: Pick<CreditLineView, "usd_cents" | "currency">,
  catalog: Pick<CreditLineCatalog, "fx" | "options" | "terms"> | null,
): { usd_cents: number; local_cents: number; rate: string; rate_date: string; source: "ecb" | "identity"; terms_version: string } | null {
  if (!catalog?.fx || line.usd_cents === null) return null;
  const option = catalog.options.find((o) => o.usd_cents === line.usd_cents);
  if (!option) return null;
  return { usd_cents: line.usd_cents, local_cents: option.local_cents, rate: catalog.fx.rate, rate_date: catalog.fx.rate_date, source: catalog.fx.source, terms_version: catalog.terms.version };
}
