// Supabase Edge Function — consumer-account-delete
//
// Authenticated. Closes the caller's own consumer account. Tickets are NEVER
// wiped here (Atlas §C / MESITA-1250): reservation rows stay so ON DELETE
// RESTRICT remains honest. Mesita One is cancelled at Stripe before anything
// closes (MESITA-5976); a cancel that fails refuses the close. THE blessed door is
// `_shared/consumers/delete-history-free.ts` — history → `consumers.deleted_at` + auth
// tombstone (phone/email freed for a new uid); history-free → delete auth
// (consumers cascades). Self-contained: verifies the JWT, then writes via
// the service role. Does NOT call any other Edge Function.
//
// Local:  supabase functions serve consumer-account-delete
// Deploy: supabase functions deploy consumer-account-delete

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { failWithRequestId, json, serveJson } from "../_shared/core/http.ts";
import { requireConsumerRequest } from "../_shared/core/request.ts";
import { deleteConsumerAccount } from "../_shared/consumers/delete-history-free.ts";
import { endGuestPlan } from "../_shared/consumers/guest-plan.ts";
import { secretKeyFor, stripeClient } from "../_shared/integrations/stripe/stripe.ts";
import { closeGuard } from "./guard.ts";

serveJson("consumer-account-delete", async (req) => {
  // Account close is self-only — the JWT identifies which row to
  // tombstone or hard-delete. No body needed.
  const ctx = await requireConsumerRequest(req, { suspendedOk: true });
  if (ctx instanceof Response) return ctx;
  const { admin, user } = ctx;
  const userId = user.id;

  // MESITA-3777: a place owner or an admin keeps their account; refused
  // before anything touches Stripe or the tombstone.
  const guard = await closeGuard({
    managesPlace: async () => {
      const { count, error } = await admin
        .from("place_members")
        .select("id", { count: "exact", head: true })
        .eq("consumer_id", userId)
        .is("revoked_at", null);
      return error ? { ok: false, error: error.message } : { ok: true, value: (count ?? 0) > 0 };
    },
    isSuperAdmin: async () => {
      // By user id, and by email (a row whose user_id is not backfilled yet).
      const byId = await admin
        .from("super_admins")
        .select("email", { count: "exact", head: true })
        .eq("user_id", userId);
      if (byId.error) return { ok: false, error: byId.error.message };
      if ((byId.count ?? 0) > 0 || !user.emailLower) return { ok: true, value: (byId.count ?? 0) > 0 };
      const byEmail = await admin
        .from("super_admins")
        .select("email", { count: "exact", head: true })
        .eq("email", user.emailLower);
      return byEmail.error
        ? { ok: false, error: byEmail.error.message }
        : { ok: true, value: (byEmail.count ?? 0) > 0 };
    },
  });
  if (!guard.ok) return json(guard.body, guard.status);

  const closed = await deleteConsumerAccount(admin, userId, {
    endPlan: () =>
      endGuestPlan(admin, userId, (livemode) => {
        const key = secretKeyFor(livemode);
        return key ? stripeClient(key) : null;
      }),
  });
  if (!closed.ok) {
    if ((closed.status ?? 500) === 500) {
      return failWithRequestId("consumer-account-delete", "Couldn't close your account. Try again.", closed.error, closed.code ? { code: closed.code } : {});
    }
    return json({ ok: false, error: closed.error, ...(closed.code ? { code: closed.code } : {}) }, closed.status);
  }

  return json({
    ok: true,
    id: userId,
    mode: closed.mode,
  });
});
