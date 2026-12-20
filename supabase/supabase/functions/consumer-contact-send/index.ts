// Supabase Edge Function — consumer-contact-send
//
// MESITA-7445 (Pato, 2026-12-18): mesita.ai's Contact form. A visitor with
// no account writes to Mesita; the message is one report, category `contact`,
// on Admin › Reports, answered by email and resolved there like any other.
//
// Any caller: the publishable key, no session read. The form is open, so the
// rows are bounded per caller: one slot of contact_messages_per_caller_hour
// by a keyed hash of the address the platform's edge saw. A caller with no
// known address is refused, so nothing gets in uncounted.
//
// MESITA-7547: mesita.ai/investors sends `topic: "investor"` and an optional
// `firm`; the report's category is then `investor` (Admin › Reports,
// Investors) and the firm is the note's first line, "Firm: …".
//
// Body: { email: string, message: string, name?: string, topic?: "investor", firm?: string }
// Response: { ok: true }
//   400 email (not an address) · message (empty or over 1,000 characters)
//       · name (over 120 characters) · firm (over 120 characters)
//       · topic (not "investor") · address_unknown
//   429 limit, with retry_at
//
// verify_jwt = true (the publishable key's JWT), like the guest web's reads.

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { failWithRequestId, json, readJson, serveJson } from "../_shared/core/http.ts";
import { callerLimitRefusal, callerLimitSubject } from "../_shared/core/limits.ts";
import { openRequest } from "../_shared/core/request.ts";
import { CONTACT_NAME_MAX, isContactEmail, REPORT_NOTE_MAX, sendReport } from "../_shared/reports/reports.ts";

const FAILED = "Couldn't send your message. Try again.";

serveJson("consumer-contact-send", async (req) => {
  const ctx = openRequest(req);
  if (ctx instanceof Response) return ctx;
  const { admin, env } = ctx;

  const bodyRes = await readJson<Record<string, unknown>>(req);
  if (!bodyRes.ok) return bodyRes.response;
  const text = (v: unknown) => (typeof v === "string" ? v.trim() : "");
  const email = text(bodyRes.body.email);
  const message = text(bodyRes.body.message);
  const name = text(bodyRes.body.name);
  const firm = text(bodyRes.body.firm);
  const topic = bodyRes.body.topic;
  if (topic !== undefined && topic !== "investor") return json({ ok: false, code: "topic", error: "Unknown topic." }, 400);
  const investor = topic === "investor";
  if (!isContactEmail(email)) return json({ ok: false, code: "email", error: "Write an email we can answer." }, 400);
  if (!message) return json({ ok: false, code: "message", error: "Write your message first." }, 400);
  if (message.length > REPORT_NOTE_MAX) return json({ ok: false, code: "message", error: "Keep it under 1,000 characters." }, 400);
  if (name.length > CONTACT_NAME_MAX) return json({ ok: false, code: "name", error: "That name is too long." }, 400);
  if (firm.length > CONTACT_NAME_MAX) return json({ ok: false, code: "firm", error: "That firm name is too long." }, 400);
  const note = investor && firm ? `Firm: ${firm}\n\n${message}` : message;
  if (note.length > REPORT_NOTE_MAX) return json({ ok: false, code: "message", error: "Keep it under 1,000 characters." }, 400);

  // A session is never read: `null` counts every caller by address.
  const subject = await callerLimitSubject(req, env, null);
  if (!subject) return json({ ok: false, code: "address_unknown", error: FAILED }, 400);
  const refused = await callerLimitRefusal(admin, "consumer-contact-send", "contact_messages_per_caller_hour", subject, {
    code: "limit",
    error: "Too many messages right now. Try again later.",
  });
  if (refused) return refused;

  const sent = await sendReport(admin, {
    category: investor ? "investor" : "contact",
    sender: "visitor",
    contact_email: email,
    contact_name: name || null,
    note,
  });
  if (sent.ok) return json({ ok: true });
  return failWithRequestId("consumer-contact-send", FAILED, sent.detail ?? sent.code, { step: "reports" });
});
