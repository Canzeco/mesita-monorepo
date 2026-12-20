// The work of business-owner-transfer (MESITA-3120, MESITA-7480), after the
// door has checked that the caller is Mesita staff: the answers are in that
// function's header.
//
// Once place_transfer_owner has answered ok the change is written, so this
// answers ok whatever comes after: the ledger row and the emails are copies
// (the record is the place_owner_changes row it wrote in its transaction).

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

type Moved = { from?: string | null; to?: string | null; owed_cents?: number | null; currency?: string | null; ended?: string[]; already?: boolean };

export async function transferPlaceOwner(
  { admin, user, role }: { admin: SupabaseClient; user: AuthedUser; role: string },
  { placeId, managerId }: { placeId: string; managerId: string },
  deps: EmailDeps = {},
): Promise<Response> {
  const requestId = crypto.randomUUID();
  let data: unknown;
  try {
    const moved = await admin.rpc("place_transfer_owner", {
      p_place_id: placeId, p_to_manager_id: managerId, p_actor: user.id, p_by: user.emailLower ?? user.id, p_livemode: paymentsLivemode(),
    });
    if (moved.error) return failWithRequestId(FN, UNSURE, new Error(moved.error.message), { step: "transfer", place_id: placeId }, requestId);
    data = moved.data;
  } catch (err) {
    return failWithRequestId(FN, UNSURE, err, { step: "transfer", place_id: placeId }, requestId);
  }
  const outcome = readOutcome(data);
  if (!outcome.ok) return json({ ok: false, code: outcome.code, error: REFUSED[outcome.code] ?? UNSURE }, 409);

  const done = (data ?? {}) as Moved;
  if (!done.already) {
    const ended = done.ended ?? [];
    // Neither throws: each logs its own failure.
    await recordTeamChange(admin, {
      source: FN, action: "owner_transfer", placeId, actorId: user.id, actorRole: role,
      target: {
        manager_id: managerId, from: done.from ?? null, to: done.to ?? null,
        owed_cents: done.owed_cents ?? null, currency: done.currency ?? null, seats_ended: ended.length,
      },
    });
    await sendMoveAnswerEmails(admin, { placeId, action: "staff", from: done.from ?? null, to: done.to ?? null, by: null, ended, requestId }, deps);
  }
  return json({ ok: true, already: done.already === true, owed_cents: done.owed_cents ?? null, currency: done.currency ?? null });
}
