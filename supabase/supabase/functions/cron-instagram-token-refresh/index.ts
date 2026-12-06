// Supabase Edge Function — cron-instagram-token-refresh (internal)
//
// MESITA-3037: keeps the Instagram DM bot's Meta token alive. Instagram's
// long-lived user token lasts 60 days; pg_cron calls this weekly (job
// `refresh-instagram-token`), it asks Meta for a fresh one with the current
// token (the stored one, else the META_IG_ACCESS_TOKEN seed) and stores it in
// public.meta_instagram_token, which webhook-instagram-message reads
// first. Meta refuses a token younger than 24 h; that answer is logged and
// the stored token stays.
//
// Body: {}   →  { ok, skipped? | expiresAt }
// Auth: verify_jwt = true + requireInternalRequest (the pg_cron vault key).

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { json, serveJson } from "../_shared/core/http.ts";
import { requireInternalRequest } from "../_shared/core/request.ts";
import { pickAccessToken, readInstagramDmConfig, readRefreshAnswer } from "../_shared/social/instagram-dm.ts";

serveJson("cron-instagram-token-refresh", async (req) => {
  const ctx = requireInternalRequest(req);
  if (ctx instanceof Response) return ctx;
  const { admin } = ctx;

  const cfg = readInstagramDmConfig();
  if (!cfg) return json({ ok: true, skipped: "dm_off" });

  const { data: stored, error: readErr } = await admin
    .from("meta_instagram_token")
    .select("access_token")
    .maybeSingle();
  if (readErr) return json({ ok: false, error: readErr.message }, 500);
  const current = pickAccessToken(stored?.access_token, cfg.accessToken);

  const res = await fetch(
    `https://graph.instagram.com/refresh_access_token?grant_type=ig_refresh_token&access_token=${
      encodeURIComponent(current)
    }`,
    { signal: AbortSignal.timeout(20_000) },
  );
  const answer = readRefreshAnswer(res.ok ? await res.json() : null, Date.now());
  if (!answer) {
    const detail = res.ok ? "no token in answer" : (await res.text()).slice(0, 300);
    console.error("ig_token_refresh_failed", res.status, detail);
    return json({ ok: false, error: "refresh_failed", status: res.status }, 502);
  }

  const { error: writeErr } = await admin.from("meta_instagram_token").upsert({
    id: true,
    access_token: answer.accessToken,
    expires_at: answer.expiresAt,
    refreshed_at: new Date().toISOString(),
  });
  if (writeErr) return json({ ok: false, error: writeErr.message }, 500);
  console.log("ig_token_refreshed", JSON.stringify({ expiresAt: answer.expiresAt }));
  return json({ ok: true, expiresAt: answer.expiresAt });
});
