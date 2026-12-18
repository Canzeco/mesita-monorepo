// _shared/admin/credit-line-notify.ts — the owner's email on a balance limit
// decision (MESITA-6621; the words are MESITA-7407's).
//
// After admin_decide_credit_line commits an approve or a reject,
// admin-credit-line-decide calls notifyCreditLineDecision: it reads the row
// back and sends ONE email to the address on the request
// (place_credit_lines.signed_by_email) through _shared/integrations/email.
//
//   approved  the size in US$ and whether it is live; not live, the step left
//             is Stripe
//   rejected  Mesita's reason (decision_note), and that a limit the place
//             already has stays
//
// A repeated decide call never reaches here (the RPC answers not_pending), and
// the provider's Idempotency-Key is the row's id, so one decision is one
// email. The language follows the currency (MXN reads es-MX, else en): the row
// stores no language and the currency is the place's own.
//
// NEVER throws and never blocks: with no EMAIL_API_KEY / EMAIL_FROM it logs a
// skip, a failed read or send logs one error line with the row id, and the
// decision has already landed either way.
import { type SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { moneyLabel } from "../core/money-label.ts";
import { type EmailDeps, type EmailResult, sendEmail } from "../integrations/email/email.ts";

export type EmailLanguage = "en" | "es-MX";

/** The fields of a decided line the email reads. */
type DecidedLine = {
  id: string;
  place_id: string;
  place_name: string | null;
  status: string;
  currency: string;
  local_cents: number;
  usd_cents: number | null;
  signed_by_email: string | null;
  decision_note: string | null;
  accepted_at: string | null;
  raises_from_usd_cents: number;
};

export const BUSINESS_CONSOLE_ORIGIN = "https://business.mesita.ai";

export function emailLanguage(currency: string): EmailLanguage {
  return currency.toUpperCase() === "MXN" ? "es-MX" : "en";
}

type Vars = { amount: string; place: string; note: string; link: string };
type Texts = { subject: string; text: (v: Vars) => string };
type Email = "live" | "approved" | "rejected" | "raise_rejected";

/** The emails in the console's two languages. */
const EMAIL_TEXTS: Record<Email, Record<EmailLanguage, Texts>> = {
  live: {
    en: {
      subject: "Your balance limit is live",
      text: (v) => `Mesita approved a balance limit of ${v.amount} for ${v.place}, and it is live. Your guests can hold up to that much prepaid balance at once.\n\nOpen Commerce: ${v.link}`,
    },
    "es-MX": {
      subject: "Tu límite de saldo está activo",
      text: (v) => `Mesita aprobó un límite de saldo de ${v.amount} para ${v.place} y ya está activo. Tus clientes pueden tener hasta esa cantidad de saldo prepagado al mismo tiempo.\n\nAbrir Commerce: ${v.link}`,
    },
  },
  approved: {
    en: {
      subject: "Mesita approved your balance limit",
      text: (v) => `Mesita approved a balance limit of ${v.amount} for ${v.place}. It goes live as soon as your Stripe account takes payments.\n\nOpen Commerce: ${v.link}`,
    },
    "es-MX": {
      subject: "Mesita aprobó tu límite de saldo",
      text: (v) => `Mesita aprobó un límite de saldo de ${v.amount} para ${v.place}. Se activa en cuanto tu cuenta de Stripe reciba pagos.\n\nAbrir Commerce: ${v.link}`,
    },
  },
  rejected: {
    en: {
      subject: "Mesita didn't approve your balance limit",
      text: (v) => `Mesita didn't approve a balance limit of ${v.amount} for ${v.place}.\n\nMesita's reason: ${v.note}\n\nYou can ask again from Commerce: ${v.link}`,
    },
    "es-MX": {
      subject: "Mesita no aprobó tu límite de saldo",
      text: (v) => `Mesita no aprobó un límite de saldo de ${v.amount} para ${v.place}.\n\nEl motivo de Mesita: ${v.note}\n\nPuedes pedirlo de nuevo desde Commerce: ${v.link}`,
    },
  },
  raise_rejected: {
    en: {
      subject: "Mesita didn't approve a higher balance limit",
      text: (v) => `Mesita didn't approve a balance limit of ${v.amount} for ${v.place}. The limit you have stays as it is.\n\nMesita's reason: ${v.note}\n\nYou can ask again from Commerce: ${v.link}`,
    },
    "es-MX": {
      subject: "Mesita no aprobó un límite de saldo mayor",
      text: (v) => `Mesita no aprobó un límite de saldo de ${v.amount} para ${v.place}. El límite que ya tienes se queda igual.\n\nEl motivo de Mesita: ${v.note}\n\nPuedes pedirlo de nuevo desde Commerce: ${v.link}`,
    },
  },
};

/** The email for a decided request, or null when it is neither approved nor
 *  rejected. The size is the US$ total asked for. Pure. */
function creditLineEmail(line: DecidedLine, origin = BUSINESS_CONSOLE_ORIGIN): { subject: string; text: string } | null {
  if (line.status !== "approved" && line.status !== "rejected") return null;
  const which: Email = line.status === "approved"
    ? (line.accepted_at ? "live" : "approved")
    : (line.raises_from_usd_cents > 0 ? "raise_rejected" : "rejected");
  const t = EMAIL_TEXTS[which][emailLanguage(line.currency)];
  return {
    subject: t.subject,
    text: t.text({
      amount: line.usd_cents == null ? moneyLabel(Number(line.local_cents), line.currency) : moneyLabel(Number(line.usd_cents), "USD"),
      place: line.place_name?.trim() || "your place",
      note: line.decision_note ?? "",
      link: `${origin.replace(/\/+$/, "")}/places/${line.place_id}/payments`,
    }),
  };
}

type NotifyOutcome = EmailResult | { status: "skipped"; reason: "not_decided" | "read_failed" };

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
      .select("id, place_id, status, currency, local_cents, usd_cents, signed_by_email, decision_note, accepted_at, raises_from_usd_cents, places(name)")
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
      accepted_at: typeof row.accepted_at === "string" ? row.accepted_at : null,
      raises_from_usd_cents: Number(row.raises_from_usd_cents ?? 0),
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
