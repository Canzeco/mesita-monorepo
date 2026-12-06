// Supabase Edge Function — cron-instagram-token-refresh (internal)
//
// MESITA-3037: keeps the Instagram DM bot's Meta token alive. Instagram's
// long-lived user token lasts 60 days; pg_cron calls this weekly (job
// `refresh-instagram-token`), it asks Meta for a fresh one with the current
// token (the stored one while it has not expired, else the META_IG_ACCESS_TOKEN
// seed; the seed too when Meta refuses the stored one) and stores it in
// Vault (service_instagram_token_set; the expiry stays in
// public.meta_instagram_token), which webhook-instagram-message reads
// first (MESITA-6200). Meta refuses a token younger than 24 h; that answer is logged and
// the stored token stays.
//
// Body: {}   →  { ok, skipped? | expiresAt }
// Auth: verify_jwt = true + requireInternalRequest (the pg_cron vault key).

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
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

  const refresh = (token: string) =>
    fetch(
      `https://graph.instagram.com/refresh_access_token?grant_type=ig_refresh_token&access_token=${
        encodeURIComponent(token)
      }`,
      { signal: AbortSignal.timeout(20_000) },
    );
  let res = await refresh(current);
  // The stored token is dead (revoked, or the secret was rotated since): try
  // the secret before giving up, and store what it earns (MESITA-6190).
  if (!res.ok && isTokenAuthFailure(res.status) && current !== cfg.accessToken) {
    console.error("ig_token_refresh_stored_failed", res.status, (await res.text()).slice(0, 300));
    res = await refresh(cfg.accessToken);
  }
  const answer = readRefreshAnswer(res.ok ? await res.json() : null, Date.now());
  if (!answer) {
    const detail = res.ok ? "no token in answer" : (await res.text()).slice(0, 300);
    console.error("ig_token_refresh_failed", res.status, detail);
    return json({ ok: false, error: "refresh_failed", status: res.status }, 502);
  }

  const { error: writeErr } = await admin.rpc("service_instagram_token_set", {
    p_token: answer.accessToken,
    p_expires_at: answer.expiresAt,
  });
  if (writeErr) return json({ ok: false, error: writeErr.message }, 500);
  console.log("ig_token_refreshed", JSON.stringify({ expiresAt: answer.expiresAt }));
  return json({ ok: true, expiresAt: answer.expiresAt });
});
