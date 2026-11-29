// Supabase Edge Function — meta-instagram-receive-message (caller: Meta)
//
// MESITA-2575, MESITA-4858. Meta's Instagram messaging webhook. A guest proves
// their Instagram account by sending Mesita's account the one-time code from
// Me › Instagram; this function finds the pending claim by that code, asks
// Meta's User Profile API who sent it (the username; the follower count only
// when the guest allowed the VIP check; the profile picture only with the
// guest's photo yes and INSTAGRAM_PHOTO_COPY=on, MESITA-5233) and hands it to
// consumer_instagram_prove, which decides. Mesita never messages anyone first.
// The path itself lives in handle.ts.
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
// Calls Meta with the weekly-refreshed token in meta_instagram_token when
// there is one, else the META_IG_ACCESS_TOKEN seed (MESITA-3037).
//
// Story mentions (MESITA-4714) were removed with Instagram Stories (MESITA-4766):
// a story_mention attachment is acknowledged and ignored.

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { adminClient, readEFEnv } from "../_shared/auth.ts";
import {
  codeInMessage,
  inboundMessages,
  pickAccessToken,
  readInstagramDmConfig,
  signatureIsValid,
  verifyHandshake,
} from "../_shared/instagram-dm.ts";
import { photoCopyEnabled } from "../_shared/instagram-photo.ts";
import { runInBackground } from "../_shared/background.ts";
import { serveJson } from "../_shared/http.ts";
import { handleDm } from "./handle.ts";

function text(body: string, status: number): Response {
  return new Response(body, { status, headers: { "Content-Type": "text/plain" } });
}

serveJson("meta-instagram-receive-message", async (req) => {
  const cfg = readInstagramDmConfig();
  if (!cfg) return text("Instagram messaging is not set up", 503);

  if (req.method === "GET") {
    const challenge = verifyHandshake(new URL(req.url).searchParams, cfg.verifyToken);
    return challenge !== null ? text(challenge, 200) : text("Forbidden", 403);
  }
  if (req.method !== "POST") return text("Method not allowed", 405);

  const raw = await req.text();
  if (!(await signatureIsValid(raw, req.headers.get("x-hub-signature-256"), cfg.appSecret))) {
    return text("Bad signature", 401);
  }

  const envRes = readEFEnv();
  if (!envRes.ok) return envRes.response;
  const admin = adminClient(envRes.env);
  const { data: stored, error: tokenErr } = await admin
    .from("meta_instagram_token")
    .select("access_token")
    .maybeSingle();
  if (tokenErr) console.error("ig_token_read_failed", tokenErr.message);
  const live = { ...cfg, accessToken: pickAccessToken(stored?.access_token, cfg.accessToken) };

  let body: unknown = null;
  try {
    body = JSON.parse(raw);
  } catch {
    return text("ok", 200);
  }
  for (const m of inboundMessages(body)) {
    const code = codeInMessage(m.text);
    // A message without a code is a normal DM to Mesita: no auto-reply.
    if (!code) continue;
    try {
      await handleDm({
        admin,
        cfg: live,
        supabaseUrl: envRes.env.url,
        copyEnabled: photoCopyEnabled(),
        background: runInBackground,
      }, m.senderId, code);
    } catch (e) {
      // Never e.message: a fetch error can carry a URL.
      console.error("ig_dm_failed", JSON.stringify({ name: e instanceof Error ? e.name : typeof e }));
    }
  }
  return text("ok", 200);
});
