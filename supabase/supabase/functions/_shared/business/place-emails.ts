// The emails about a place's owner and team besides an invite (MESITA-7447,
// MESITA-7469, MESITA-7477, MESITA-7554): to the owner when someone asks to join, to that
// person when they are let in, and around a move: to the person a place is
// offered to, to the owner in whose name the offer was made, to the old owner
// when it is accepted or declined or Mesita staff moved it (MESITA-7480), and to each person whose seat ended. Each
// one links to the console and decides nothing: no email has an accept button.
//
// The language is the recipient's saved one when they have an account with
// one, else the place's currency, like invite-email.ts. NEVER throws: the
// change is already written, and the console shows it too.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { type EmailDeps, sendEmail } from "../integrations/email/email.ts";
import { BUSINESS_CONSOLE_ORIGIN, type EmailLanguage, emailLanguage } from "./console-email.ts";
import { readPlaces } from "../places/place-read.ts";
import { escapeHtml } from "./case-file.ts";
import { memberEmails } from "./member-emails.ts";
import { readGuestLocales } from "../consumers/consumer-doc.ts";

type Kind = "asked" | "accepted" | "offered" | "offer_made" | "move_accepted" | "move_declined" | "staff_moved" | "seat_ended";
type Vars = { who: string; name: string };
type Text = { subject: (v: Vars) => string; body: (v: Vars) => string; button: string };

const TEXTS: Record<EmailLanguage, Record<Kind, Text>> = {
  en: {
    asked: {
      subject: (v) => `${v.who} asks to join ${v.name} on Mesita`,
      body: (v) => `${v.who} showed they work at ${v.name} and asks to join your team. They have no access until you accept. The request ends in 30 days.`,
      button: "See the request",
    },
    accepted: {
      subject: (v) => `You joined ${v.name} on Mesita`,
      body: (v) => `The owner accepted your request. You can open ${v.name} now.`,
      button: "Open Mesita Business",
    },
    offered: {
      subject: (v) => `${v.who} offers you ${v.name} on Mesita`,
      body: (v) => `${v.who} wants to transfer ${v.name} to you. If you accept, it is yours on Mesita Business. You can accept from 24 hours after this email, and nothing changes until you do. The offer ends in 30 days.`,
      button: "See the offer",
    },
    offer_made: {
      subject: (v) => `You offered ${v.name} to ${v.who}`,
      body: (v) => `${v.name} was offered to ${v.who} from your account on Mesita Business. They can accept from 24 hours after this email; then the place is theirs and you and your team lose access. If this was not you, or you changed your mind, cancel the offer now.`,
      button: "See or cancel the offer",
    },
    move_accepted: {
      subject: (v) => `${v.who} accepted ${v.name}`,
      body: (v) => `${v.who} accepted ${v.name}. It is theirs now, and you and your team no longer have access to it on Mesita Business. This cannot be undone.`,
      button: "Open Mesita Business",
    },
    move_declined: {
      subject: (v) => `${v.who} declined ${v.name}`,
      body: (v) => `${v.who} declined ${v.name}. It stays yours and nothing changed.`,
      button: "Open Mesita Business",
    },
    staff_moved: {
      subject: (v) => `${v.name} has a new owner on Mesita`,
      body: (v) => `Mesita made ${v.who} the owner of ${v.name}. It is no longer yours, and your team's access to it ended. If you did not expect this, write to support@mesita.ai.`,
      button: "Open Mesita Business",
    },
    seat_ended: {
      subject: (v) => `Your access to ${v.name} ended`,
      body: (v) => `${v.name} moved to another owner on Mesita Business, so your access to it ended. Your access to other places did not change.`,
      button: "Open Mesita Business",
    },
  },
  "es-MX": {
    asked: {
      subject: (v) => `${v.who} pide unirse a ${v.name} en Mesita`,
      body: (v) => `${v.who} comprobó que trabaja en ${v.name} y pide unirse a tu equipo. No tiene acceso hasta que aceptes. La solicitud vence en 30 días.`,
      button: "Ver la solicitud",
    },
    accepted: {
      subject: (v) => `Ya estás en ${v.name} en Mesita`,
      body: (v) => `El dueño aceptó tu solicitud. Ya puedes abrir ${v.name}.`,
      button: "Abrir Mesita Business",
    },
    offered: {
      subject: (v) => `${v.who} te ofrece ${v.name} en Mesita`,
      body: (v) => `${v.who} quiere transferirte ${v.name}. Si aceptas, es tuyo en Mesita Business. Puedes aceptar 24 horas después de este correo, y nada cambia hasta que lo hagas. La oferta vence en 30 días.`,
      button: "Ver la oferta",
    },
    offer_made: {
      subject: (v) => `Ofreciste ${v.name} a ${v.who}`,
      body: (v) => `Desde tu cuenta de Mesita Business se ofreció ${v.name} a ${v.who}. Puede aceptar 24 horas después de este correo; entonces el lugar es suyo y tú y tu equipo pierden el acceso. Si no fuiste tú, o cambiaste de opinión, cancela la oferta ahora.`,
      button: "Ver o cancelar la oferta",
    },
    move_accepted: {
      subject: (v) => `${v.who} aceptó ${v.name}`,
      body: (v) => `${v.who} aceptó ${v.name}. Ahora es suyo, y tú y tu equipo ya no tienen acceso a él en Mesita Business. Esto no se puede deshacer.`,
      button: "Abrir Mesita Business",
    },
    move_declined: {
      subject: (v) => `${v.who} rechazó ${v.name}`,
      body: (v) => `${v.who} rechazó ${v.name}. Sigue siendo tuyo y nada cambió.`,
      button: "Abrir Mesita Business",
    },
    staff_moved: {
      subject: (v) => `${v.name} tiene un nuevo dueño en Mesita`,
      body: (v) => `Mesita hizo a ${v.who} dueño de ${v.name}. Ya no es tuyo, y tu equipo ya no tiene acceso a él. Si no lo esperabas, escribe a support@mesita.ai.`,
      button: "Abrir Mesita Business",
    },
    seat_ended: {
      subject: (v) => `Tu acceso a ${v.name} terminó`,
      body: (v) => `${v.name} pasó a otro dueño en Mesita Business, así que tu acceso a él terminó. Tu acceso a otros lugares no cambió.`,
      button: "Abrir Mesita Business",
    },
  },
};

/** The "Mesita Business" email page every email to a place's people uses:
 *  the place's name, one paragraph, one button, and a small last line when
 *  there is one. Every value is escaped here. */
export function businessEmailHtml(a: { title: string; body: string; button: string; link: string; foot?: string }): string {
  return `<!doctype html><html><body style="margin:0;background:#f3f1ef;font-family:-apple-system,Segoe UI,Helvetica,Arial,sans-serif;color:#0a0a0a">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="padding:32px 12px"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background:#ffffff;border-radius:16px;padding:36px 32px;text-align:center">
<tr><td style="font-size:13px;font-weight:700;letter-spacing:.08em;color:#940543;text-transform:uppercase">Mesita Business</td></tr>
<tr><td style="font-family:Georgia,serif;font-size:26px;line-height:32px;font-weight:600;padding:18px 0 8px">${escapeHtml(a.title)}</td></tr>
<tr><td style="font-size:15px;line-height:23px;color:#555;padding:0 0 24px">${escapeHtml(a.body)}</td></tr>
<tr><td><a href="${escapeHtml(a.link)}" style="display:inline-block;background:#940543;color:#ffffff;border-radius:999px;padding:13px 28px;font-weight:600;font-size:15px;text-decoration:none">${escapeHtml(a.button)}</a></td></tr>${
    a.foot === undefined ? "" : `\n<tr><td style="font-size:12px;line-height:18px;color:#888;padding-top:24px">${escapeHtml(a.foot)}</td></tr>`
  }
</table></td></tr></table></body></html>`;
}

/** A place's name and the language its currency gives (console-email.ts);
 *  "Mesita" and English with no place. Throws `place: …` on a failed read. */
export async function placeFacts(admin: SupabaseClient, placeId: string | undefined): Promise<{ name: string; lang: EmailLanguage }> {
  if (!placeId) return { name: "Mesita", lang: "en" };
  const { data, error } = await (readPlaces(admin, "id, name, currency").eq("id", placeId).maybeSingle() as unknown as PromiseLike<
    { data: { name: string | null; currency: string | null } | null; error: { message: string } | null }
  >);
  if (error) throw new Error(`place: ${error.message}`);
  return { name: data?.name ?? "Mesita", lang: emailLanguage(data?.currency ?? "USD") };
}

/** True: the provider took it. */
async function send(a: { kind: Kind; lang: EmailLanguage; to: string; vars: Vars; path: string; key: string }, deps: EmailDeps): Promise<boolean> {
  const t = TEXTS[a.lang][a.kind];
  const link = `${BUSINESS_CONSOLE_ORIGIN}${a.path}`;
  const body = t.body(a.vars);
  const html = businessEmailHtml({ title: a.vars.name, body, button: t.button, link });
  const r = await sendEmail({ to: a.to, subject: t.subject(a.vars), text: `${body}\n\n${t.button}: ${link}`, html, idempotencyKey: a.key }, deps);
  if (r.status === "failed") console.error(`[place-emails] ${a.key}: ${r.error}`);
  if (r.status === "skipped") console.warn(`[place-emails] ${a.key} skipped: ${r.reason}`);
  return r.status === "sent";
}

/** A person's saved language; null when they have none on file. */
async function savedLanguages(admin: SupabaseClient, ids: string[]): Promise<Map<string, EmailLanguage>> {
  const read = await readGuestLocales(admin, ids);
  if (!read.ok) throw new Error(`consumers: ${read.error}`);
  const out = new Map<string, EmailLanguage>();
  for (const [id, locale] of read.locales) out.set(id, locale.toLowerCase().startsWith("es") ? "es-MX" : "en");
  return out;
}

async function quietly(what: string, run: () => Promise<void>): Promise<void> {
  try {
    await run();
  } catch (err) {
    console.error(`[place-emails] ${what}: ${err instanceof Error ? err.message : String(err)}`);
  }
}

/** To the owner: the live request this person has at this place. */
export function sendJoinAskEmail(admin: SupabaseClient, ask: { consumerId: string; placeId: string } | null, deps: EmailDeps = {}): Promise<void> {
  return quietly("asked", async () => {
    if (!ask) return;
    const [request, owner, place] = await Promise.all([
      admin.from("place_join_requests").select("id").eq("place_id", ask.placeId).eq("consumer_id", ask.consumerId).eq("status", "waiting").maybeSingle(),
      admin.from("place_members").select("consumer_id").eq("place_id", ask.placeId).eq("role", "owner").is("revoked_at", null).maybeSingle(),
      placeFacts(admin, ask.placeId),
    ]);
    const failed = request.error ?? owner.error;
    if (failed) throw new Error(failed.message);
    if (!request.data || !owner.data) return;
    const emails = await memberEmails(admin, [owner.data.consumer_id, ask.consumerId]);
    const to = emails.get(owner.data.consumer_id);
    const who = emails.get(ask.consumerId);
    if (!to || !who) return;
    await send({ kind: "asked", lang: place.lang, to, vars: { who, name: place.name }, path: "/places", key: `join-asked-${request.data.id}` }, deps);
  });
}

/** To the person the owner let in. */
export function sendJoinAcceptedEmail(
  admin: SupabaseClient,
  a: { requestId: string; consumerId: string; placeId: string },
  deps: EmailDeps = {},
): Promise<void> {
  return quietly("accepted", async () => {
    const [emails, place] = await Promise.all([memberEmails(admin, [a.consumerId]), placeFacts(admin, a.placeId)]);
    const to = emails.get(a.consumerId);
    if (!to) return;
    await send({ kind: "accepted", lang: place.lang, to, vars: { who: "", name: place.name }, path: "/places", key: `join-accepted-${a.requestId}` }, deps);
  });
}

/** Where a move's email failure is found again: no address in the log. */
type MoveLog = { requestId: string; placeId: string; action: string };

/** Each of a move's emails on its own: one that fails is logged with the
 *  request, the place, the action and who it was for, and stops no other. */
async function each(log: MoveLog, sends: { recipient: string; run: () => Promise<boolean> }[]): Promise<boolean[]> {
  return await Promise.all(sends.map(async (s) => {
    try {
      const sent = await s.run();
      if (!sent) console.error("[place-emails]", JSON.stringify({ request_id: log.requestId, place_id: log.placeId, action: log.action, recipient: s.recipient, error: "not sent" }));
      return sent;
    } catch (err) {
      console.error("[place-emails]", JSON.stringify({ request_id: log.requestId, place_id: log.placeId, action: log.action, recipient: s.recipient, error: err instanceof Error ? err.message : String(err) }));
      return false;
    }
  }));
}

/** An offer: to the person it is for (/places, where the offer waits) and to the owner in whose name it was
 *  made, where Cancel is. Answers whether the first one went. */
export async function sendMoveOfferEmails(
  admin: SupabaseClient,
  a: { placeId: string; ownerId: string; ownerEmail: string | null; to: string; requestId: string },
  deps: EmailDeps = {},
): Promise<boolean> {
  const day = new Date().toISOString().slice(0, 10);
  let place: { name: string; lang: EmailLanguage } = { name: "Mesita", lang: "en" };
  let saved = new Map<string, EmailLanguage>();
  try {
    [place, saved] = await Promise.all([placeFacts(admin, a.placeId), savedLanguages(admin, [a.ownerId])]);
  } catch (err) {
    console.error("[place-emails]", JSON.stringify({ request_id: a.requestId, place_id: a.placeId, action: "offer", error: err instanceof Error ? err.message : String(err) }));
  }
  const [sent] = await each({ requestId: a.requestId, placeId: a.placeId, action: "offer" }, [
    {
      recipient: "offered",
      run: () => send({ kind: "offered", lang: place.lang, to: a.to, vars: { who: a.ownerEmail ?? "The owner", name: place.name }, path: "/places", key: `move-${a.placeId}-${a.to}-${day}` }, deps),
    },
    {
      recipient: a.ownerId,
      run: () => a.ownerEmail
        ? send({ kind: "offer_made", lang: saved.get(a.ownerId) ?? place.lang, to: a.ownerEmail, vars: { who: a.to, name: place.name }, path: "/places", key: `move-made-${a.placeId}-${a.to}-${day}` }, deps)
        : Promise.resolve(false),
    },
  ]);
  return sent;
}

/** An answer: to the owner the place left (accept, or staff moved it) or stays
 *  with (decline), and to each person whose seat there ended. `by` is who
 *  answered; a staff transfer names the new owner (`to`) instead. */
export async function sendMoveAnswerEmails(
  admin: SupabaseClient,
  a: { placeId: string; action: "accept" | "decline" | "staff"; from: string | null; to?: string | null; by: string | null; ended: string[]; requestId: string },
  deps: EmailDeps = {},
): Promise<void> {
  const log = { requestId: a.requestId, placeId: a.placeId, action: a.action };
  const ids = [...new Set([...(a.from ? [a.from] : []), ...a.ended])];
  if (ids.length === 0) return;
  try {
    const [place, emails, saved] = await Promise.all([placeFacts(admin, a.placeId), memberEmails(admin, ids), savedLanguages(admin, ids)]);
    const who = a.by ?? (a.to ? (await memberEmails(admin, [a.to])).get(a.to) : null) ?? null;
    const day = new Date().toISOString().slice(0, 10);
    const one = (id: string, kind: Kind, key: string) => ({
      recipient: id,
      run: () => {
        const to = emails.get(id);
        return to
          ? send({ kind, lang: saved.get(id) ?? place.lang, to, vars: { who: who ?? (a.action === "staff" ? (saved.get(id) ?? place.lang) === "en" ? "someone else" : "otra persona" : "They"), name: place.name }, path: "/places", key }, deps)
          : Promise.resolve(false);
      },
    });
    await each(log, [
      ...(a.from ? [one(a.from, a.action === "accept" ? "move_accepted" : a.action === "staff" ? "staff_moved" : "move_declined", `move-${a.action}-${a.placeId}-${a.from}-${day}`)] : []),
      ...a.ended.filter((id) => id !== a.from).map((id) => one(id, "seat_ended", `move-seat-${a.placeId}-${id}-${day}`)),
    ]);
  } catch (err) {
    console.error("[place-emails]", JSON.stringify({ request_id: log.requestId, place_id: log.placeId, action: log.action, error: err instanceof Error ? err.message : String(err) }));
  }
}
