// The work of business-owner-transfer (MESITA-3120, MESITA-7481): the body, its
// checks and answers are in that function's header.
//
// Once place_transfer_owner has answered ok the change is written, and its
// place_owner_changes row with it, so this answers ok whatever comes after: the
// ledger row and the emails are copies, and one that fails is only logged.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import type { AuthedUser } from "../core/auth.ts";
import { failWithRequestId, json } from "../core/http.ts";
import { readOutcome } from "../core/rpc-outcome.ts";
import type { EmailDeps } from "../integrations/email/email.ts";
import { paymentsLivemode } from "../integrations/stripe/stripe.ts";
import { sendMoveAnswerEmails } from "./organization-emails.ts";
import { recordTeamChange } from "./team-audit.ts";

const FN = "business-owner-transfer";
const UNSURE = "We could not confirm this. Reload before trying again.";

const REFUSED: Record<string, string> = {
  not_an_editor: "Only a member of the team can become the owner",
  in_flight: "A payment is in progress at this place. Try again in a few minutes.",
};

type Handed = { from?: string | null; owed_cents?: number | null; currency?: string | null; ended?: unknown; already?: boolean };

export async function transferPlace(
  { admin, user }: { admin: SupabaseClient; user: AuthedUser },
  { placeId, managerId }: { placeId: string; managerId: string },
  deps: EmailDeps = {},
): Promise<Response> {
  const requestId = crypto.randomUUID();
  const context = { place_id: placeId, manager_id: managerId };
  let data: unknown;
  try {
    const handed = await admin.rpc("place_transfer_owner", {
      p_place_id: placeId, p_to_manager_id: managerId, p_actor: user.id, p_by: user.emailLower ?? user.id, p_livemode: paymentsLivemode(),
    });
    if (handed.error) return failWithRequestId(FN, UNSURE, new Error(handed.error.message), { step: "transfer", ...context }, requestId);
    data = handed.data;
  } catch (err) {
    return failWithRequestId(FN, UNSURE, err, { step: "transfer", ...context }, requestId);
  }
  const outcome = readOutcome(data);
  if (!outcome.ok) return json({ ok: false, code: outcome.code, error: REFUSED[outcome.code] ?? UNSURE }, 409);

  // Written. Nothing below can turn this into a failure.
  const done = data as Handed;
  if (done.already !== true) {
    const ended = Array.isArray(done.ended) ? done.ended.filter((x): x is string => typeof x === "string") : [];
    const copies: [string, () => Promise<void>][] = [
      ["audit", () => recordTeamChange(admin, {
        source: FN, action: "owner_transfer", placeId, actorId: user.id, actorRole: "superadmin",
        target: { manager_id: managerId, from: done.from ?? null, owed_cents: done.owed_cents ?? null, currency: done.currency ?? null, seats_ended: ended.length },
      })],
      ["email", () => sendMoveAnswerEmails(admin, { placeId, action: "staff", from: done.from ?? null, by: null, ended, requestId }, deps)],
    ];
    for (const [step, run] of copies) {
      try {
        await run();
      } catch (err) {
        console.error(`[${FN}]`, JSON.stringify({ request_id: requestId, step, ...context, error: err instanceof Error ? err.message : String(err) }));
      }
    }
  }
  return json({ ok: true, already: done.already === true });
}
