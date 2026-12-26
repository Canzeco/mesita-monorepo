// Supabase Edge Function — cron-instagram-token-refresh (internal)
//
// MESITA-3037: keeps the Instagram DM bot's Meta token alive. Instagram's
// long-lived user token lasts 60 days; pg_cron calls this weekly (job
// `refresh-instagram-token`, Mondays 04:17 UTC), it asks Meta for a fresh one with the current
// token (the stored one while it has not expired, else the META_IG_ACCESS_TOKEN
// seed; the seed too when Meta refuses the stored one) and stores it in
// Vault (service_instagram_token_set; the expiry stays in
// public.meta_instagram_token), which webhook-instagram-message reads
// first (MESITA-6200). Meta refuses a token younger than 24 h; that answer is logged and
// the stored token stays.
//
// Body: {}   →  { ok: true, skipped: "dm_off" } (no Instagram DM config) |
//              { ok: true, expiresAt }
// Errors: 502 { error: refresh_failed, status, expires_at, days_left } (Meta
//         refused or the call threw) · 500 { error } (a Vault read or write failed)
// Auth: verify_jwt = true + requireInternalRequest (the pg_cron vault key).

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { errorMessage } from "../_shared/core/errors.ts";
import { json, serveJson } from "../_shared/core/http.ts";
import { requireInternalRequest } from "../_shared/core/request.ts";
import { isTokenAuthFailure, pickAccessToken, readInstagramDmConfig, readRefreshAnswer } from "../_shared/social/instagram-dm.ts";

serveJson("cron-instagram-token-refresh", async (req) => {
  const ctx = requireInternalRequest(req);
  if (ctx instanceof Response) return ctx;
  const { admin } = ctx;

  const cfg = readInstagramDmConfig();
  if (!cfg) return json({ ok: true, skipped: "dm_off" });

  const { data: stored, error: readErr } = await admin.rpc("service_instagram_token");
  if (readErr) return json({ ok: false, error: readErr.message }, 500);
  const { data: expiry } = await admin.from("meta_instagram_token").select("expires_at").maybeSingle();
  const current = pickAccessToken(stored as string | null, cfg.accessToken, expiry?.expires_at);

  // A failed refresh is loud (MESITA-6162): the token dies at 60 days, so the
  // answer says how long the stored one still lives and the cron's non-2xx is
  // what the operator sees. A throw (network, unparsable body) is the same
  // failure, never an unhandled 500 with no detail.
  const refresh = (token: string) =>
    fetch(
      `https://graph.instagram.com/refresh_access_token?grant_type=ig_refresh_token&access_token=${
        encodeURIComponent(token)
      }`,
      { signal: AbortSignal.timeout(20_000) },
    );
  let status = 0;
  let detail = "";
  let answer: ReturnType<typeof readRefreshAnswer> = null;
  try {
    let res = await refresh(current);
    // The stored token is dead (revoked, or the secret was rotated since): try
    // the secret before giving up, and store what it earns (MESITA-6190).
    if (!res.ok && isTokenAuthFailure(res.status) && current !== cfg.accessToken) {
      console.error("ig_token_refresh_stored_failed", res.status, (await res.text()).slice(0, 300));
      res = await refresh(cfg.accessToken);
    }
    status = res.status;
    if (res.ok) {
      answer = readRefreshAnswer(await res.json(), Date.now());
      if (!answer) detail = "no token in answer";
    } else {
      detail = (await res.text()).slice(0, 300);
    }
  } catch (err) {
    detail = errorMessage(err);
  }
  if (!answer) {
    const expiresAt = (await admin.from("meta_instagram_token").select("expires_at").maybeSingle()).data?.expires_at ?? null;
    const daysLeft = typeof expiresAt === "string" ? Math.floor((Date.parse(expiresAt) - Date.now()) / 86_400_000) : null;
    console.error("ig_token_refresh_failed", JSON.stringify({ status, detail, expiresAt, daysLeft }));
    return json({ ok: false, error: "refresh_failed", status, expires_at: expiresAt, days_left: daysLeft }, 502);
  }

  const { error: writeErr } = await admin.rpc("service_instagram_token_set", {
    p_token: answer.accessToken,
    p_expires_at: answer.expiresAt,
  });
  if (writeErr) return json({ ok: false, error: writeErr.message }, 500);
  console.log("ig_token_refreshed", JSON.stringify({ expiresAt: answer.expiresAt }));
  return json({ ok: true, expiresAt: answer.expiresAt });
});
