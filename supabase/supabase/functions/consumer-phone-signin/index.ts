// Supabase Edge Function — consumer-phone-signin
//
// (The name is older than its job: the EF name is its ACL, so it stays.)
// Post-sign-in housekeeping for every consumer sign-in method: phone code,
// Continue with Google, email code (MESITA-3777). Auth already landed a
// session; this stamps app_metadata.role (never downgrading staff, business
// or admin) and makes the consumers row on first sign-in. The decisions live
// in _shared/consumers/phone-signin.ts; this file wires them to the database.
//
// Self-contained: the consumer door verifies the JWT; own DB writes via the service role.

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { json, serveJson } from "../_shared/core/http.ts";
import { requireConsumerRequest } from "../_shared/core/request.ts";
import { ensureConsumer } from "../_shared/consumers/ensure-consumer.ts";
import { creditShareSignup, readShareClaim } from "../_shared/social/share-codes.ts";
import { handleSignin, type SigninRow } from "../_shared/consumers/phone-signin.ts";

const SIGNIN_SELECT =
  "id, code, full_name, first_name, last_name, phone, birth_year, sex, deleted_at";

serveJson("consumer-phone-signin", async (req) => {
  const ctx = await requireConsumerRequest(req, { fresh: true });
  if (ctx instanceof Response) return ctx;
  const { admin, user } = ctx;
  const appMetadata = (user.raw.app_metadata ?? null) as Record<string, unknown> | null;

  const reply = await handleSignin(
    { id: user.id, email: user.email, phone: user.phone, appMetadata },
    {
      stampRole: async (role) => {
        const res = await admin.auth.admin.updateUserById(user.id, {
          app_metadata: { ...(appMetadata ?? {}), role },
        });
        return res.error ? { ok: false, error: res.error.message } : { ok: true };
      },
      createRow: async () => {
        const res = await ensureConsumer(admin, user);
        return res.ok ? { ok: true } : res;
      },
      readRow: async () => {
        const res = await admin.from("consumers").select(SIGNIN_SELECT).eq("id", user.id).maybeSingle();
        return res.error ? { ok: false, error: res.error.message } : { ok: true, row: res.data as SigninRow | null };
      },
      log: (line) => console.log(line),
    },
  );
  // MESITA-5060: a new account that came through a share link is credited to
  // that link's code. Optional body { share: { code, place, opened_at } };
  // the sign-in never fails over it.
  if (reply.status === 200) {
    const claim = readShareClaim((await req.json().catch(() => null))?.share);
    if (claim) {
      const createdAt = typeof user.raw.created_at === "string" ? user.raw.created_at : null;
      console.log(`[consumer-phone-signin] share=${await creditShareSignup(admin, user.id, createdAt, claim)}`);
    }
  }
  return json(reply.body, reply.status);
});
