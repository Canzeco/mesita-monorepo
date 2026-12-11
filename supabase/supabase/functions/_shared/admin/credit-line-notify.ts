// _shared/admin/credit-line-notify.ts — the owner's email on a credit-line
// decision (MESITA-6621, the agent half of MESITA-5713).
//
// After admin_decide_credit_line commits an approve or a reject,
// admin-credit-line-decide calls notifyCreditLineDecision: it reads the line
// back and sends ONE email to the address on the request
// (place_credit_lines.signed_by_email) through _shared/integrations/email.
//
//   approved  the size in US$, about how much in the place's currency today,
//             and a link to Payments to accept it: MESITA-6751, the line is
//             live only once the owner accepts it, and its local amount is
//             fixed at the rate of that day
//   rejected  Mesita's reason (decision_note), a link to request again
//
// Ending a line sends nothing. A repeated decide call never reaches here (the
// RPC answers not_pending), and the provider's Idempotency-Key is the line's
// id, so one decision is one email. The language follows the line's currency
// (MXN reads es-MX, BRL pt-BR, else en): the line stores no language and the
// currency is the place's own. The texts are code defaults here (decision
// MESITA-6621): an admin-console section needs a console page first.
//
// NEVER throws and never blocks: with no EMAIL_API_KEY / EMAIL_FROM it logs a
// skip, a failed read or send logs one error line with the line id, and the
// decision has already landed either way.
import { type SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { moneyLabel } from "../core/money-label.ts";
import { type EmailDeps, type EmailResult, sendEmail } from "../integrations/email/email.ts";

export type EmailLanguage = "en" | "es-MX" | "pt-BR";
export type DecisionAction = "approve" | "reject";

/** The fields of a decided line the email reads. */
export type DecidedLine = {
  id: string;
  place_id: string;
  place_name: string | null;
  status: string;
  currency: string;
  local_cents: number;
  usd_cents: number | null;
  signed_by_email: string | null;
  decision_note: string | null;
};

export const BUSINESS_CONSOLE_ORIGIN = "https://business.mesita.ai";

export function emailLanguage(currency: string): EmailLanguage {
  const c = currency.toUpperCase();
  if (c === "MXN") return "es-MX";
  if (c === "BRL") return "pt-BR";
  return "en";
}

/** `approx` is " (about MX$18,000 today)" for a place outside US dollars, else "". */
type Vars = { amount: string; approx: string; place: string; note: string; link: string };
type Texts = { subject: (v: Vars) => string; text: (v: Vars) => string };

/** The two emails in the three console languages. */
export const CREDIT_LINE_EMAIL_TEXTS: Record<"approved" | "rejected", Record<EmailLanguage, Texts>> = {
  approved: {
    en: {
      subject: () => "Mesita approved your credit line",
      text: (v) =>
        `Mesita approved your credit line of ${v.amount} for ${v.place}. To make it live, accept it in Payments: the amount is fixed in your currency at that day's exchange rate${v.approx}.\n\nAccept your line: ${v.link}`,
    },
    "es-MX": {
      subject: () => "Mesita aprobó tu línea de crédito",
      text: (v) =>
        `Mesita aprobó tu línea de crédito de ${v.amount} para ${v.place}. Para activarla, acéptala en Pagos: el monto se fija en tu moneda al tipo de cambio de ese día${v.approx}.\n\nAcepta tu línea: ${v.link}`,
    },
    "pt-BR": {
      subject: () => "A Mesita aprovou sua linha de crédito",
      text: (v) =>
        `A Mesita aprovou sua linha de crédito de ${v.amount} para ${v.place}. Para ativá-la, aceite-a em Pagamentos: o valor é fixado na sua moeda pelo câmbio desse dia${v.approx}.\n\nAceite sua linha: ${v.link}`,
    },
  },
  rejected: {
    en: {
      subject: () => "Mesita didn't approve your credit line request",
      text: (v) =>
        `Mesita didn't approve your request for a credit line of ${v.amount} for ${v.place}.\n\nMesita's reason: ${v.note}\n\nYou can request again from Payments: ${v.link}`,
    },
    "es-MX": {
      subject: () => "Mesita no aprobó tu solicitud de línea de crédito",
      text: (v) =>
        `Mesita no aprobó tu solicitud de una línea de crédito de ${v.amount} para ${v.place}.\n\nEl motivo de Mesita: ${v.note}\n\nPuedes solicitarla de nuevo desde Pagos: ${v.link}`,
    },
    "pt-BR": {
      subject: () => "A Mesita não aprovou seu pedido de linha de crédito",
      text: (v) =>
        `A Mesita não aprovou seu pedido de uma linha de crédito de ${v.amount} para ${v.place}.\n\nO motivo da Mesita: ${v.note}\n\nVocê pode pedir de novo em Pagamentos: ${v.link}`,
    },
  },
};

/** The email for a decided line, or null when the line is not approved or
 *  rejected. Pure. */
export function creditLineEmail(line: DecidedLine, origin = BUSINESS_CONSOLE_ORIGIN): { subject: string; text: string } | null {
  if (line.status !== "approved" && line.status !== "rejected") return null;
  const lang = emailLanguage(line.currency);
  const local = moneyLabel(Number(line.local_cents), line.currency);
  const usd = line.usd_cents == null || line.currency.toUpperCase() === "USD" ? null : moneyLabel(Number(line.usd_cents), "USD");
  // MESITA-6751: an approved line's local amount is fixed when the owner
  // accepts it, so the approval names the US$ size and today's amount as an
  // estimate; a rejection names the request as it was read.
  const approxWords: Record<EmailLanguage, (a: string) => string> = {
    en: (a) => ` (about ${a} today)`,
    "es-MX": (a) => ` (unos ${a} hoy)`,
    "pt-BR": (a) => ` (cerca de ${a} hoje)`,
  };
  const approved = line.status === "approved" && usd !== null;
  const vars: Vars = {
    amount: approved ? usd! : usd ? `${local} (${usd})` : local,
    approx: approved ? approxWords[lang](local) : "",
    place: line.place_name?.trim() || "your place",
    note: line.decision_note ?? "",
    link: `${origin.replace(/\/+$/, "")}/places/${line.place_id}/payments`,
  };
  const t = CREDIT_LINE_EMAIL_TEXTS[line.status][lang];
  return { subject: t.subject(vars), text: t.text(vars) };
}

export type NotifyOutcome = EmailResult | { status: "skipped"; reason: "not_decided" | "read_failed" };

const TAG = "[credit-line-notify]";

/** Read the line back and email its owner. Never throws. */
export async function notifyCreditLineDecision(
  admin: SupabaseClient,
  lineId: string,
  deps: EmailDeps = {},
): Promise<NotifyOutcome> {
  try {
    const { data, error } = await admin
      .from("place_credit_lines")
      .select("id, place_id, status, currency, local_cents, usd_cents, signed_by_email, decision_note, places(name)")
      .eq("id", lineId)
      .maybeSingle();
    if (error || !data) {
      console.error(TAG, JSON.stringify({ line_id: lineId, error: error?.message ?? "line not found" }));
      return { status: "skipped", reason: "read_failed" };
    }
    const row = data as Record<string, unknown>;
    const place = row.places as { name?: unknown } | null;
    const line: DecidedLine = {
      id: String(row.id),
      place_id: String(row.place_id),
      place_name: typeof place?.name === "string" ? place.name : null,
      status: String(row.status),
      currency: String(row.currency),
      local_cents: Number(row.local_cents),
      usd_cents: row.usd_cents == null ? null : Number(row.usd_cents),
      signed_by_email: typeof row.signed_by_email === "string" ? row.signed_by_email : null,
      decision_note: typeof row.decision_note === "string" ? row.decision_note : null,
    };
    const email = creditLineEmail(line);
    if (!email) return { status: "skipped", reason: "not_decided" };
    const res = await sendEmail({
      to: line.signed_by_email ?? "",
      subject: email.subject,
      text: email.text,
      idempotencyKey: `credit-line-decision/${line.id}`,
    }, deps);
    if (res.status === "failed") console.error(TAG, JSON.stringify({ line_id: lineId, error: res.error }));
    else console.log(TAG, JSON.stringify({ line_id: lineId, ...res }));
    return res;
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error(TAG, JSON.stringify({ line_id: lineId, error: msg }));
    return { status: "failed", error: msg };
  }
}
