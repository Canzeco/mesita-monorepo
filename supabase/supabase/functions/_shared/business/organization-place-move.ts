// The work of business-organization-place-move (MESITA-7469, MESITA-7477):
// the body, its checks and answers are in that function's header.
//
// Once organization_place_move has answered ok the change is written, so this
// answers ok whatever comes after: the ledger row and the emails are copies,
// and one that fails is only logged (the record of a move is the
// place_owner_changes row the function wrote in its own transaction).

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import type { AuthedUser } from "../core/auth.ts";
import { failWithRequestId, json } from "../core/http.ts";
import { readOutcome } from "../core/rpc-outcome.ts";
import type { EmailDeps } from "../integrations/email/email.ts";
import { paymentsLivemode } from "../integrations/stripe/stripe.ts";
import { isUuid } from "../places/place-id.ts";
import { ensureConsumer } from "./business-request.ts";
import { sendMoveAnswerEmails, sendMoveOfferEmails } from "./organization-emails.ts";
import { recordOrganizationChange } from "./team-audit.ts";

const FN = "business-organization-place-move";
const UNSURE = "We could not confirm this. Reload before trying again.";
const ACTIONS = ["offer", "cancel", "accept", "decline"] as const;
type Action = (typeof ACTIONS)[number];

export const MOVE_REFUSED: Record<string, { status: number; error: string }> = {
  not_found: { status: 404, error: "Place not found" },
  bad_email: { status: 400, error: "Write the email they sign in with" },
  yourself: { status: 400, error: "This place is already yours" },
  closing: { status: 409, error: "This place is being removed. Keep it first." },
  no_offer: { status: 409, error: "This offer was cancelled, has ended, or was sent to a different email. Check which Google account you are signed in with." },
  expired: { status: 409, error: "This offer has ended. Ask the owner to send it again." },
  too_soon: { status: 409, error: "An offer can be accepted 24 hours after it was made." },
  too_many: { status: 429, error: "You made 10 offers in 24 hours. Try again tomorrow." },
  credit: { status: 409, error: "Guests hold credit at this place, or a payment is on its way. Remove the place, or ask Mesita to move it." },
  in_flight: { status: 409, error: "A payment is in progress at this place. Try again in a few minutes." },
  changed: { status: 409, error: "The credit guests hold here changed. Check the new amount and accept again." },
};
/** What a refusal carries beside its code, when the database sent it. */
const REFUSAL_FACTS = ["owed_cents", "currency", "opens_at"] as const;

type Moved = { from?: string | null; to?: string | null; owed_cents?: number | null; currency?: string | null; ended?: string[]; already?: boolean };

export async function moveOrganizationPlace(
  { admin, user }: { admin: SupabaseClient; user: AuthedUser },
  body: Record<string, unknown>,
  deps: EmailDeps = {},
): Promise<Response> {
  const placeId = body.place_id;
  const action = body.action as Action;
  if (!isUuid(placeId)) return json({ ok: false, code: "bad_place_id", error: "place_id must be a uuid" }, 400);
  if (!ACTIONS.includes(action)) return json({ ok: false, code: "bad_action", error: "Unknown action" }, 400);
  const offers = action === "offer";
  const answers = action === "accept" || action === "decline";
  const email = offers ? (typeof body.email === "string" ? body.email.trim().toLowerCase() : "") : answers ? user.emailLower : null;
  if (offers && !email) return json({ ok: false, code: "bad_email", error: MOVE_REFUSED.bad_email.error }, 400);
  // An offer is to an email: someone signed in without one has none to answer.
  if (answers && !email) return json({ ok: false, code: "no_offer", error: MOVE_REFUSED.no_offer.error }, 409);
  // What the Accept dialog showed. None sent (an older page): accepted at what
  // is true now, which is what gets stored either way.
  const shown = action === "accept" && Number.isSafeInteger(body.owed_cents) && (body.owed_cents as number) >= 0 ? (body.owed_cents as number) : null;
  const shownCurrency = shown !== null && typeof body.currency === "string" ? body.currency.trim().toLowerCase() : null;

  const requestId = crypto.randomUUID();
  let data: unknown;
  try {
    if (action === "accept") {
      const consumer = await ensureConsumer(admin, user);
      if (!consumer.ok) return json({ ok: false, error: consumer.error, code: consumer.code ?? null }, consumer.status);
    }
    const moved = await admin.rpc("organization_place_move", {
      p_place_id: placeId, p_action: action, p_actor: user.id, p_email: email, p_by: user.emailLower ?? user.id,
      p_livemode: paymentsLivemode(), p_owed_cents: shown, p_currency: shownCurrency,
    });
    if (moved.error) return failWithRequestId(FN, UNSURE, new Error(moved.error.message), { step: "move", place_id: placeId, action }, requestId);
    data = moved.data;
  } catch (err) {
    return failWithRequestId(FN, UNSURE, err, { step: "read", place_id: placeId, action }, requestId);
  }
  const outcome = readOutcome(data);
  if (!outcome.ok) {
    const refused = MOVE_REFUSED[outcome.code] ?? { status: 409, error: UNSURE };
    const facts = Object.fromEntries(REFUSAL_FACTS.filter((k) => (data as Record<string, unknown> | null)?.[k] != null).map((k) => [k, (data as Record<string, unknown>)[k]]));
    return json({ ok: false, code: outcome.code, error: refused.error, ...facts }, refused.status);
  }

  // Written. Nothing below can turn this into a failure.
  const done = (data ?? {}) as Moved;
  const ended = Array.isArray(done.ended) ? done.ended.filter((x): x is string => typeof x === "string") : [];
  let emailSent: boolean | null = null;
  if (!done.already) {
    try {
      await recordOrganizationChange(admin, {
        source: FN, action: `organization_place_move_${action}`, actorId: user.id, organizationId: null,
        target: {
          moving_place_id: placeId, to: email ?? done.to ?? null, from: done.from ?? (answers ? null : user.id),
          ...(action === "accept" ? { owed_cents: done.owed_cents ?? null, currency: done.currency ?? null, seats_ended: ended.length } : {}),
        },
      });
    } catch (err) {
      console.error(`[${FN}]`, JSON.stringify({ request_id: requestId, step: "audit", place_id: placeId, action, error: err instanceof Error ? err.message : String(err) }));
    }
    try {
      if (offers) {
        emailSent = await sendMoveOfferEmails(admin, { placeId, ownerId: user.id, ownerEmail: user.emailLower, to: email as string, requestId }, deps);
      } else if (answers) {
        await sendMoveAnswerEmails(admin, { placeId, action, from: done.from ?? null, by: user.emailLower, ended, requestId }, deps);
      }
    } catch (err) {
      console.error(`[${FN}]`, JSON.stringify({ request_id: requestId, step: "email", place_id: placeId, action, error: err instanceof Error ? err.message : String(err) }));
      if (offers) emailSent = false;
    }
  }
  return json({
    ok: true,
    ...(offers ? { email_sent: emailSent === true } : {}),
    ...(action === "accept" ? { already: done.already === true, owed_cents: done.owed_cents ?? null, currency: done.currency ?? null } : {}),
  });
}
