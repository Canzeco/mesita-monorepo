// The work of business-organization-place-move (MESITA-7469): the body, its
// checks and answers are in that function's header.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import type { AuthedUser } from "../core/auth.ts";
import { failWithRequestId, json } from "../core/http.ts";
import { readOutcome } from "../core/rpc-outcome.ts";
import { isUuid } from "../places/place-id.ts";
import { ensureConsumer } from "./business-request.ts";
import { sendMoveEmail } from "./organization-emails.ts";
import { recordOrganizationChange } from "./team-audit.ts";

const FN = "business-organization-place-move";
const FAILED = "Nothing changed. Try again.";
const ACTIONS = ["offer", "cancel", "accept", "decline"] as const;
type Action = (typeof ACTIONS)[number];

const REFUSED: Record<string, { status: number; error: string }> = {
  not_found: { status: 404, error: "Place not found" },
  bad_email: { status: 400, error: "Write the email they sign in with" },
  yourself: { status: 400, error: "This place is already yours" },
  closing: { status: 409, error: "This place is being removed. Keep it first." },
  no_offer: { status: 409, error: "This offer was cancelled or has ended" },
};

export async function moveOrganizationPlace(
  { admin, user }: { admin: SupabaseClient; user: AuthedUser },
  body: Record<string, unknown>,
): Promise<Response> {
  const placeId = body.place_id;
  const action = body.action as Action;
  if (!isUuid(placeId)) return json({ ok: false, error: "place_id must be a uuid" }, 400);
  if (!ACTIONS.includes(action)) return json({ ok: false, code: "bad_action", error: "Unknown action" }, 400);
  const offers = action === "offer";
  const answers = action === "accept" || action === "decline";
  const email = offers ? (typeof body.email === "string" ? body.email.trim().toLowerCase() : "") : answers ? user.emailLower : null;
  if (offers && !email) return json({ ok: false, code: "bad_email", error: REFUSED.bad_email.error }, 400);
  // An offer is to an email: someone signed in without one has none to answer.
  if (answers && !email) return json({ ok: false, code: "no_offer", error: REFUSED.no_offer.error }, 409);

  try {
    if (action === "accept") {
      const consumer = await ensureConsumer(admin, user);
      if (!consumer.ok) return json({ ok: false, error: consumer.error, code: consumer.code ?? null }, consumer.status);
    }
    const { data, error } = await admin.rpc("organization_place_move", {
      p_place_id: placeId, p_action: action, p_actor: user.id, p_email: email, p_by: user.emailLower ?? user.id,
    });
    if (error) return failWithRequestId(FN, FAILED, error, { step: "move" });
    const outcome = readOutcome(data);
    if (!outcome.ok) {
      const refused = REFUSED[outcome.code] ?? { status: 409, error: FAILED };
      return json({ ok: false, code: outcome.code, error: refused.error }, refused.status);
    }
    await recordOrganizationChange(admin, {
      source: FN, action: `organization_place_move_${action}`, actorId: user.id, organizationId: null,
      target: { moving_place_id: placeId, to: email, from: (data as { from?: string }).from ?? (answers ? null : user.id) },
    });
    if (offers) await sendMoveEmail(admin, { placeId, from: user.emailLower ?? "The owner", to: email as string });
    return json({ ok: true });
  } catch (err) {
    return failWithRequestId(FN, FAILED, err, { step: "read" });
  }
}
