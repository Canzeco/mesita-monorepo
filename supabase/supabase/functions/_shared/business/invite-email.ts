// _shared/business/invite-email.ts — the email an invited member gets
// (MESITA-6944).
//
// business-editor-invite sends ONE email per invite (and one more on Resend)
// through the one sender, _shared/integrations/email (Resend). It links to
// business.mesita.ai/join/<invite id>: that page signs the person in with
// Google or an email code (MESITA-7565), and the invite turns into a seat when the invited email signs in
// (place_invite_accept, as before).
//
// The language follows the place's currency (MXN reads es-MX, else
// en), like the credit-line emails: an invite stores no language.
//
// NEVER throws: a failed read or send answers `failed`, and the invite has
// already been written either way. With no EMAIL_API_KEY / EMAIL_FROM it
// answers `skipped` and the person can still join by signing in.
import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { errorMessage } from "../core/errors.ts";
import { type EmailDeps, type EmailResult, sendEmail } from "../integrations/email/email.ts";
import { BUSINESS_CONSOLE_ORIGIN, type EmailLanguage } from "./console-email.ts";
import { businessEmailHtml, placeFacts } from "./place-emails.ts";

export type InviteRole = "editor" | "viewer";
type Vars = { place: string; inviter: string; link: string; until: string };
type Texts = { subject: (v: Vars) => string; role: Record<InviteRole, string>; does: Record<InviteRole, string>; join: string; foot: (v: Vars) => string; invited: (v: Vars & { role: string }) => string };

const INVITE_EMAIL_TEXTS: Record<EmailLanguage, Texts> = {
  en: {
    subject: (v) => `${v.inviter} invited you to ${v.place} on Mesita`,
    role: { editor: "Editor", viewer: "Viewer" },
    does: {
      editor: "You'll edit the place's profile, see its customers and accept bids.",
      viewer: "You'll see the place's profile, views and bills.",
    },
    invited: (v) => `${v.inviter} added you to ${v.place} as ${v.role === "Editor" ? "an" : "a"} ${v.role}.`,
    join: "Join the team",
    foot: (v) => `Sign in with Google or an email code, with this email. The link ends ${v.until}. Not expecting this? Ignore it; nothing happens.`,
  },
  "es-MX": {
    subject: (v) => `${v.inviter} te invitó a ${v.place} en Mesita`,
    role: { editor: "Editor", viewer: "Lector" },
    does: {
      editor: "Editarás el perfil del lugar, verás sus clientes y aceptarás pujas.",
      viewer: "Verás el perfil del lugar, sus vistas y sus cuentas.",
    },
    invited: (v) => `${v.inviter} te agregó a ${v.place} como ${v.role}.`,
    join: "Unirme al equipo",
    foot: (v) => `Entra con Google o con un código por correo, con este correo. El enlace vence el ${v.until}. ¿No lo esperabas? Ignóralo; no pasa nada.`,
  },
};

const LOCALE: Record<EmailLanguage, string> = { en: "en-US", "es-MX": "es-MX" };

/** The link in the email. */
function joinLink(inviteId: string): string {
  return `${BUSINESS_CONSOLE_ORIGIN}/join/${inviteId}`;
}

/** Subject, text and HTML of one invite email. Pure. */
function inviteEmail(a: {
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
  const html = businessEmailHtml({ title: a.place, body: `${invited} ${t.does[a.role]}`, button: t.join, link: v.link, foot: t.foot(v) });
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
    const place = await placeFacts(admin, a.placeId);
    const until = new Date(Date.parse(a.createdAt) + a.days * 86_400_000);
    const mail = inviteEmail({ lang: place.lang, place: place.name, inviter: a.inviter, role: a.role, inviteId: a.inviteId, until });
    // One key per invite row: a Resend makes a new row, so a new email.
    return await sendEmail({ to: a.email, ...mail, idempotencyKey: `place-invite-${a.inviteId}` }, deps);
  } catch (err) {
    return { status: "failed", error: errorMessage(err) };
  }
}
