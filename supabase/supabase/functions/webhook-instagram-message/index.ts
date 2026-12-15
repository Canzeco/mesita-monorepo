// Supabase Edge Function — webhook-instagram-message (caller: Meta)
//
// MESITA-2575, MESITA-4858. Meta's Instagram messaging webhook. A guest proves
// their Instagram account by sending Mesita's account the one-time code from
// Me › Instagram; this function finds the pending claim by that code, asks
// Meta's User Profile API who sent it (the username; the profile picture only
// with the guest's photo yes and INSTAGRAM_PHOTO_COPY=on, MESITA-5233) and hands it to
// consumer_instagram_prove, which decides. Mesita never messages anyone first.
// The path itself lives in _shared/social/instagram-dm-proof.ts.
//
//   GET   Meta's subscribe handshake: hub.verify_token must match
//         META_IG_VERIFY_TOKEN; answers hub.challenge.
//   POST  message events, signed by Meta (X-Hub-Signature-256 with
//         META_IG_APP_SECRET). Always 200 once the signature holds, so Meta
//         does not retry; each failure is logged and, when a code was sent,
//         answered on Instagram.
//
// verify_jwt = false: Meta holds no Supabase JWT; the signature is the gate.
// Off (503) until every META_IG_* secret is set (readInstagramDmConfig).
// With the secrets set and the instagram_verification flag off (MESITA-5750,
// Genesis), a signed POST still answers 200 and proves nothing.
// Calls Meta with the weekly-refreshed token in Vault (service_instagram_token,
// MESITA-6200; its expiry in meta_instagram_token) while it lives, else the
// META_IG_ACCESS_TOKEN seed (MESITA-3037).
//
// Answers (text/plain): 503 not set up · GET 200 hub.challenge | 403 ·
// 405 (not GET/POST) · 413 body over 64 KB · 401 bad signature · 200 ok.
//
// Story mentions (MESITA-4714) were removed with Instagram Stories (MESITA-4766):
// a story_mention attachment is acknowledged and ignored.

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { adminClient, readEFEnv } from "../_shared/core/auth.ts";
import { readInstagramDmConfig, signatureIsValid, verifyHandshake } from "../_shared/social/instagram-dm.ts";
import { readTextCapped, serveJson } from "../_shared/core/http.ts";
import { receiveDms } from "../_shared/social/instagram-dm-proof.ts";

// Meta's message events are small; anything past this is not ours.
const MAX_BODY_BYTES = 64 * 1024;

function text(body: string, status: number): Response {
  return new Response(body, { status, headers: { "Content-Type": "text/plain" } });
}

serveJson("webhook-instagram-message", async (req) => {
  const cfg = readInstagramDmConfig();
  if (!cfg) return text("Instagram messaging is not set up", 503);

  if (req.method === "GET") {
    const challenge = verifyHandshake(new URL(req.url).searchParams, cfg.verifyToken);
    return challenge !== null ? text(challenge, 200) : text("Forbidden", 403);
  }
  if (req.method !== "POST") return text("Method not allowed", 405);

  const raw = await readTextCapped(req, MAX_BODY_BYTES);
  if (raw === null) return text("Body too large", 413);
  if (!(await signatureIsValid(raw, req.headers.get("x-hub-signature-256"), cfg.appSecret))) {
    return text("Bad signature", 401);
  }

  const envRes = readEFEnv();
  if (!envRes.ok) return envRes.response;
  const admin = adminClient(envRes.env);
  await receiveDms(admin, cfg, envRes.env.url, raw);
  return text("ok", 200);
});
