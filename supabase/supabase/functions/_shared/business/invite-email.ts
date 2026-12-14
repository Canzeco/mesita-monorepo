// _shared/business/invite-email.ts — the email an invited member gets
// (MESITA-6944).
//
// business-editor-invite sends ONE email per invite (and one more on Resend)
// through the one sender, _shared/integrations/email (Resend). It links to
// business.mesita.ai/join/<invite id>: that page signs the person in with
// Google, and the invite turns into a seat when the invited email signs in
// (place_invite_accept, as before).
//
// The language follows the place's currency (MXN reads es-MX, BRL pt-BR,
// else en), like the credit-line emails: an invite stores no language.
//
// NEVER throws: a failed read or send answers `failed`, and the invite has
// already been written either way. With no EMAIL_API_KEY / EMAIL_FROM it
// answers `skipped` and the person can still join by signing in.
import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { type EmailDeps, type EmailResult, sendEmail } from "../integrations/email/email.ts";
import { BUSINESS_CONSOLE_ORIGIN, type EmailLanguage, emailLanguage } from "../admin/credit-line-notify.ts";
import { readPlaces } from "../places/place-read.ts";

export type InviteRole = "editor" | "viewer";
type Vars = { place: string; inviter: string; link: string; until: string };
type Texts = { subject: (v: Vars) => string; role: Record<InviteRole, string>; does: Record<InviteRole, string>; join: string; foot: (v: Vars) => string; invited: (v: Vars & { role: string }) => string };

export const INVITE_EMAIL_TEXTS: Record<EmailLanguage, Texts> = {
  en: {
    subject: (v) => `${v.inviter} invited you to ${v.place} on Mesita`,
    role: { editor: "Editor", viewer: "Viewer" },
    does: {
      editor: "You'll edit the place's profile, see its customers and accept bids.",
      viewer: "You'll see the place's profile, views and visits.",
    },
    invited: (v) => `${v.inviter} added you to ${v.place} as ${v.role === "Editor" ? "an" : "a"} ${v.role}.`,
    join: "Join the team",
    foot: (v) => `Sign in with Google with this email. The link ends ${v.until}. Not expecting this? Ignore it; nothing happens.`,
  },
  "es-MX": {
    subject: (v) => `${v.inviter} te invitó a ${v.place} en Mesita`,
    role: { editor: "Editor", viewer: "Lector" },
    does: {
      editor: "Editarás el perfil del lugar, verás sus clientes y aceptarás pujas.",
      viewer: "Verás el perfil del lugar, sus vistas y sus visitas.",
    },
    invited: (v) => `${v.inviter} te agregó a ${v.place} como ${v.role}.`,
    join: "Unirme al equipo",
    foot: (v) => `Entra con Google con este correo. El enlace vence el ${v.until}. ¿No lo esperabas? Ignóralo; no pasa nada.`,
  },
  "pt-BR": {
    subject: (v) => `${v.inviter} convidou você para ${v.place} no Mesita`,
    role: { editor: "Editor", viewer: "Leitor" },
    does: {
      editor: "Você vai editar o perfil do lugar, ver os clientes e aceitar lances.",
      viewer: "Você vai ver o perfil do lugar, as visualizações e as visitas.",
    },
    invited: (v) => `${v.inviter} adicionou você a ${v.place} como ${v.role}.`,
    join: "Entrar na equipe",
    foot: (v) => `Entre com o Google com este e-mail. O link vence em ${v.until}. Não esperava? Ignore; nada acontece.`,
  },
};

const LOCALE: Record<EmailLanguage, string> = { en: "en-US", "es-MX": "es-MX", "pt-BR": "pt-BR" };

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

/** The link in the email. */
export function joinLink(inviteId: string): string {
  return `${BUSINESS_CONSOLE_ORIGIN}/join/${inviteId}`;
}

/** Subject, text and HTML of one invite email. Pure. */
export function inviteEmail(a: {
  lang: EmailLanguage;
  place: string;
  inviter: string;
  role: InviteRole;
  inviteId: string;
  until: Date;
}): { subject: string; text: string; html: string } {
  const t = INVITE_EMAIL_TEXTS[a.lang];
  const until = a.until.toLocaleDateString(LOCALE[a.lang], { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
  const v: Vars = { place: a.place, inviter: a.inviter, link: joinLink(a.inviteId), until };
  const role = t.role[a.role];
  const invited = t.invited({ ...v, role });
  const text = [invited, t.does[a.role], "", `${t.join}: ${v.link}`, "", t.foot(v)].join("\n");
  const html = `<!doctype html><html><body style="margin:0;background:#f3f1ef;font-family:-apple-system,Segoe UI,Helvetica,Arial,sans-serif;color:#0a0a0a">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="padding:32px 12px"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background:#ffffff;border-radius:16px;padding:36px 32px;text-align:center">
<tr><td style="font-size:13px;font-weight:700;letter-spacing:.08em;color:#940543;text-transform:uppercase">Mesita Business</td></tr>
<tr><td style="font-family:Georgia,serif;font-size:26px;line-height:32px;font-weight:600;padding:18px 0 8px">${esc(a.place)}</td></tr>
<tr><td style="font-size:15px;line-height:23px;color:#555;padding:0 0 24px">${esc(invited)} ${esc(t.does[a.role])}</td></tr>
<tr><td><a href="${esc(v.link)}" style="display:inline-block;background:#940543;color:#ffffff;border-radius:999px;padding:13px 28px;font-weight:600;font-size:15px;text-decoration:none">${esc(t.join)}</a></td></tr>
<tr><td style="font-size:12px;line-height:18px;color:#888;padding-top:24px">${esc(t.foot(v))}</td></tr>
</table></td></tr></table></body></html>`;
  return { subject: t.subject(v), text, html };
}

/** Reads the place and sends the invite email; logs a failed or skipped
 *  send. Never throws. */
export async function sendInviteEmail(
  admin: SupabaseClient,
  a: { inviteId: string; placeId: string; email: string; role: InviteRole; inviter: string; createdAt: string; days: number },
  deps: EmailDeps = {},
): Promise<EmailResult> {
  const r = await sendInviteEmailOnce(admin, a, deps);
  if (r.status === "failed") console.error(`[invite-email] ${a.inviteId}: ${r.error}`);
  if (r.status === "skipped") console.warn(`[invite-email] ${a.inviteId} skipped: ${r.reason}`);
  return r;
}

async function sendInviteEmailOnce(
  admin: SupabaseClient,
  a: { inviteId: string; placeId: string; email: string; role: InviteRole; inviter: string; createdAt: string; days: number },
  deps: EmailDeps = {},
): Promise<EmailResult> {
  try {
    const { data, error } = await (readPlaces(admin, "id, name, currency").eq("id", a.placeId).maybeSingle() as unknown as PromiseLike<
      { data: { name?: string | null; currency?: string | null } | null; error: { message: string } | null }
    >);
    if (error) return { status: "failed", error: `place: ${error.message}` };
    const lang = emailLanguage(data?.currency ?? "USD");
    const until = new Date(Date.parse(a.createdAt) + a.days * 86_400_000);
    const mail = inviteEmail({ lang, place: data?.name ?? "Mesita", inviter: a.inviter, role: a.role, inviteId: a.inviteId, until });
    // One key per invite row: a Resend makes a new row, so a new email.
    return await sendEmail({ to: a.email, ...mail, idempotencyKey: `place-invite-${a.inviteId}` }, deps);
  } catch (err) {
    return { status: "failed", error: err instanceof Error ? err.message : String(err) };
  }
}
