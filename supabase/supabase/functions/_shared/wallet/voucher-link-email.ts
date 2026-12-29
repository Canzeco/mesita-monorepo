// The email that carries a voucher's link to whoever paid with no account
// (Quick Checkout, MESITA-8110).
//
// The database is the queue: voucher_link_email_take hands out what is due,
// counting the try first, and voucher_link_email_mark writes what became of
// it. The settle step sends its own at once; the settle cron sends the rest
// every five minutes, so a dead worker or a provider that is down only makes
// it late. One email per address: the provider drops a repeat of the same
// purchase and version.
//
// The address and the key are never logged.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { escapeHtml } from "../business/case-file.ts";
import { readEFEnv } from "../core/auth.ts";
import { PLACE_ZONE_COLUMNS, placeZone } from "../core/local-time.ts";
import { moneyLabel, timeOfDay } from "../core/money-label.ts";
import { type EmailDeps, emailReady, sendEmail } from "../integrations/email/email.ts";
import { readPlaces } from "../places/place-read.ts";
import { openVoucherKey, voucherLinkUrl } from "./voucher-link.ts";

type Lang = "en" | "es";

export type VoucherEmail = {
  language: Lang;
  place: string;
  link: string;
  kind: "credit" | "refund";
  currency: string;
  priceCents: number;
  bonusCents: number;
  bonusAt: string | null;
  zone: string;
  nowMs: number;
};

type Vars = { place: string; price: string; bonus: string; when: string };
type Texts = {
  someplace: string;
  subject: (v: Vars) => string;
  ready: (v: Vars) => string;
  paid: (v: Vars) => string;
  bonusLater: (v: Vars) => string;
  bonusReady: (v: Vars) => string;
  refund: (v: Vars) => string;
  open: string;
  first: string;
  ignore: string;
  help: (v: Vars) => string;
  button: string;
};

const TEXTS: Record<Lang, Texts> = {
  en: {
    someplace: "the place",
    subject: (v) => `Your credit at ${v.place} is ready`,
    ready: (v) => `Your credit at ${v.place} is ready. Take it.`,
    paid: (v) => `You paid ${v.price}. You can use ${v.price} at ${v.place} as soon as you take it.`,
    bonusLater: (v) => `Your extra ${v.bonus} arrives ${v.when}, 3 hours after you paid.`,
    bonusReady: (v) => `Your extra ${v.bonus} is ready to use.`,
    refund: (v) => `You paid ${v.price}. ${v.place} no longer takes credit on Mesita, so this credit is paid back as money. Take it to get your refund.`,
    open: "Open the link and sign in with Google or your phone. Any account works.",
    first: "The first person who opens it and signs in keeps the credit, so share it only with someone you trust.",
    ignore: "If you already took it, you can ignore this email.",
    help: (v) => `Questions about a refund? Ask ${v.place}. For anything else, reply to this email.`,
    button: "Take my credit",
  },
  es: {
    someplace: "el lugar",
    subject: (v) => `Tu crédito en ${v.place} está listo`,
    ready: (v) => `Tu crédito en ${v.place} está listo. Tómalo.`,
    paid: (v) => `Pagaste ${v.price}. Puedes usar ${v.price} en ${v.place} en cuanto lo tomes.`,
    bonusLater: (v) => `Tus ${v.bonus} extra llegan ${v.when}, 3 horas después de tu pago.`,
    bonusReady: (v) => `Tus ${v.bonus} extra ya están listos para usar.`,
    refund: (v) => `Pagaste ${v.price}. ${v.place} ya no recibe crédito en Mesita, así que este crédito se devuelve en dinero. Tómalo para recibir tu reembolso.`,
    open: "Abre el enlace y entra con Google o con tu teléfono. Sirve cualquier cuenta.",
    first: "Se queda con el crédito la primera persona que lo abra y entre, así que compártelo solo con alguien de confianza.",
    ignore: "Si ya lo tomaste, ignora este correo.",
    help: (v) => `¿Dudas sobre un reembolso? Pregunta en ${v.place}. Para lo demás, responde a este correo.`,
    button: "Tomar mi crédito",
  },
};

const LOCALE: Record<Lang, string> = { en: "en-US", es: "es-MX" };

/** "on December 28 at 18:40", "el 28 de diciembre a las 18:40". */
function whenText(iso: string, lang: Lang, zone: string): string {
  const at = new Date(iso);
  const day = at.toLocaleDateString(LOCALE[lang], { day: "numeric", month: "long", timeZone: zone });
  return lang === "es" ? `el ${day} a las ${timeOfDay(at, zone)}` : `on ${day} at ${timeOfDay(at, zone)}`;
}

/** Subject, text and HTML of one email. Pure. */
export function voucherEmail(a: VoucherEmail): { subject: string; text: string; html: string } {
  const t = TEXTS[a.language];
  const name = a.place.trim();
  const v: Vars = {
    place: name && name !== "(unnamed)" ? name : t.someplace,
    price: moneyLabel(a.priceCents, a.currency),
    bonus: moneyLabel(a.bonusCents, a.currency),
    when: a.bonusAt ? whenText(a.bonusAt, a.language, a.zone) : "",
  };
  const amounts = [a.kind === "refund" ? t.refund(v) : t.paid(v)];
  if (a.kind === "credit" && a.bonusCents > 0 && a.bonusAt) {
    amounts.push(Date.parse(a.bonusAt) <= a.nowMs ? t.bonusReady(v) : t.bonusLater(v));
  }
  const groups = [amounts, [t.open, t.first], [t.ignore, t.help(v)]];
  const text = `${[t.ready(v), a.link, ...groups.map((g) => g.join("\n"))].join("\n\n")}\n`;
  const cell = (style: string, inner: string) => `<tr><td style="${style}">${inner}</td></tr>`;
  const html = `<!doctype html><html lang="${a.language}"><body style="margin:0;background:#f3f1ef;font-family:-apple-system,Segoe UI,Helvetica,Arial,sans-serif;color:#0a0a0a">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="padding:32px 12px"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background:#ffffff;border-radius:16px;padding:36px 32px;text-align:center">
${cell("font-size:13px;font-weight:700;letter-spacing:.08em;color:#940543;text-transform:uppercase", "Mesita")}
${cell("font-family:Georgia,serif;font-size:26px;line-height:32px;font-weight:600;padding:18px 0 20px", escapeHtml(t.ready(v)))}
${cell("padding:0 0 24px", `<a href="${escapeHtml(a.link)}" style="display:inline-block;background:#940543;color:#ffffff;border-radius:999px;padding:13px 28px;font-weight:600;font-size:15px;text-decoration:none">${escapeHtml(t.button)}</a>`)}
${groups.map((g) => cell("font-size:15px;line-height:23px;color:#555;padding:0 0 16px", g.map(escapeHtml).join("<br>"))).join("\n")}
</table></td></tr></table></body></html>`;
  return { subject: t.subject(v), text, html };
}

type DueEmail = {
  purchase_id: string;
  version: number;
  email: string;
  language: string;
  key_sealed: string | null;
  place_id: string;
  place_name: string | null;
  kind: "credit" | "refund";
  currency: string;
  price_left_cents: number;
  bonus_left_cents: number;
  bonus_at: string | null;
};

/** `secret` opens the sealed keys: the service key, unless a test says so. */
export type LinkEmailDeps = EmailDeps & { secret?: string; nowMs?: number };

/** Sends the emails that are due: one purchase's, or up to `limit`. With no
 *  email sender configured it takes nothing, so nothing loses a try. */
export async function sendVoucherLinkEmails(
  admin: SupabaseClient,
  what: { purchaseId?: string; limit?: number } = {},
  deps: LinkEmailDeps = {},
): Promise<{ sent: number; failed: number }> {
  const out = { sent: 0, failed: 0 };
  if (!emailReady(deps.env)) return out;
  const { data, error } = await admin.rpc("voucher_link_email_take", { p_purchase_id: what.purchaseId ?? null, p_limit: what.limit ?? 20 });
  if (error) throw new Error(`voucher_link_email_take: ${error.message}`);
  for (const due of (Array.isArray(data) ? data : []) as DueEmail[]) {
    const problem = await sendOne(admin, due, deps);
    if (problem === null) out.sent++;
    else {
      out.failed++;
      // The provider's own words can repeat the address: they stay on the
      // row, and only the part before them is logged.
      console.error("[voucher-link-email] not_sent", JSON.stringify({ purchase_id: due.purchase_id, version: due.version, why: problem.split(":")[0] }));
    }
    const { error: markError } = await admin.rpc("voucher_link_email_mark", {
      p_purchase_id: due.purchase_id,
      p_version: due.version,
      p_status: problem === null ? "sent" : "error",
      p_error: problem,
    });
    // Unmarked, it is due again later under the same key, and the provider
    // drops the repeat.
    if (markError) console.error("[voucher-link-email] mark", JSON.stringify({ purchase_id: due.purchase_id, error: markError.message }));
  }
  return out;
}

/** Null when it was sent, else why not. */
async function sendOne(admin: SupabaseClient, due: DueEmail, deps: LinkEmailDeps): Promise<string | null> {
  const secret = deps.secret ?? serviceSecret();
  const key = secret ? await openVoucherKey(due.key_sealed, secret) : null;
  if (!key) return "seal_not_opened";
  const mail = voucherEmail({
    language: due.language === "en" ? "en" : "es",
    place: due.place_name ?? "",
    link: voucherLinkUrl(key),
    kind: due.kind,
    currency: due.currency,
    priceCents: due.price_left_cents,
    bonusCents: due.bonus_left_cents,
    bonusAt: due.bonus_at,
    zone: await zoneOf(admin, due.place_id),
    nowMs: deps.nowMs ?? Date.now(),
  });
  const res = await sendEmail({ to: due.email, ...mail, idempotencyKey: `voucher-link:${due.purchase_id}:${due.version}` }, deps);
  return res.status === "sent" ? null : res.status === "skipped" ? res.reason : res.error;
}

function serviceSecret(): string | null {
  const env = readEFEnv();
  return env.ok ? env.env.serviceKey : null;
}

/** A failed read only moves the hour to Mexico's: it never stops the email. */
async function zoneOf(admin: SupabaseClient, placeId: string): Promise<string> {
  const { data, error } = await readPlaces(admin, PLACE_ZONE_COLUMNS, { raw: true }).eq("id", placeId).maybeSingle();
  if (error) console.error("[voucher-link-email] zone_read", error.message);
  return placeZone(data as { timezone?: unknown; lng?: unknown } | null);
}
