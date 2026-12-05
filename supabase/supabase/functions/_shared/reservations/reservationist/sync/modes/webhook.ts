// internal-reservationist-sync · mode "webhook" (MESITA-5565).
//
// Make the workspace post-call webhook match post-call-webhook.ts: it posts
// to THIS project's webhook-elevenlabs-post-call, signed, enabled, with
// exactly the events `transcript` and `call_initiation_failure`. Idempotent.
//
//   1. The selected webhook already posts here → keep it.
//   2. Another signed workspace webhook posts here → select it.
//   3. None does (a first run, or the function was renamed) → create one.
//      ElevenLabs mints its signing secret once, in that answer: it is saved
//      to app_config.agents_config.postCallWebhook before the webhook is
//      selected, and the function checks a signature against it as well as
//      ELEVENLABS_WEBHOOK_SECRET. Nothing is selected if the save fails.
//   { recreate: true } forces 3: the way out when the function refuses every
//   event as bad_signature (nobody holds the selected webhook's secret).
//
// Then it reads everything back. Any drift left, or no secret the function
// could check a signature with, is a 502: the deploy fails and says why.
// The old webhook is left in the workspace, unselected; nothing is deleted.

import type { WorkspaceCtx } from "./context.ts";
import { elFetch } from "../el-client.ts";
import { json } from "../../../../core/http.ts";
import {
  POST_CALL_WEBHOOK,
  postCallDrift,
  postCallWebhookUrl,
  readPostCallState,
  selectedWebhook,
  storedPostCallWebhook,
  webhookAtUrl,
  type WorkspaceWebhook,
} from "../../post-call-webhook.ts";

const sameSet = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((v) => b.includes(v));

export async function webhook(ctx: WorkspaceCtx): Promise<Response> {
  const { key, mode, env, agentsConfig, saveAgentsConfig } = ctx;
  const url = postCallWebhookUrl(env.url);
  const actions: string[] = [];
  const fail = (error: string, status = 502) => json({ ok: false, mode, url, error, actions }, status);

  const before = await readPostCallState(key);
  if (!before.ok) return fail(before.error);
  const state = before.state;
  let stored = storedPostCallWebhook(agentsConfig);

  // 1–2 · A webhook that already posts here.
  let target: WorkspaceWebhook | null = ctx.body.recreate === true ? null : webhookAtUrl(state, url, stored.id);

  // 3 · None: create it and keep the secret ElevenLabs answers once.
  if (!target) {
    const created = await elFetch(key, "/v1/workspace/webhooks", {
      method: "POST",
      body: { settings: { auth_type: "hmac", name: POST_CALL_WEBHOOK.name, webhook_url: url } },
    });
    if (!created.ok) return fail(`create webhook: ${created.error}`);
    const made = created.body as { webhook_id?: string; webhook_secret?: string | null } | null;
    const id = made?.webhook_id?.trim() ?? "";
    const secret = made?.webhook_secret?.trim() ?? "";
    if (!id || !secret) return fail("create webhook: ElevenLabs answered no webhook_id or no webhook_secret");
    stored = { id, url, secret, createdAt: new Date().toISOString() };
    const { error: saveErr } = await saveAgentsConfig({ ...agentsConfig, postCallWebhook: stored });
    if (saveErr) {
      // A webhook whose secret nobody holds must not stay: the next run would adopt it.
      await elFetch(key, `/v1/workspace/webhooks/${encodeURIComponent(id)}`, { method: "DELETE" });
      return fail(`config_save: ${saveErr.message}`, 500);
    }
    target = { webhook_id: id, name: POST_CALL_WEBHOOK.name, webhook_url: url, auth_type: "hmac" };
    actions.push(`created webhook ${id} and saved its secret`);
  }
  const targetId = target.webhook_id!;

  if (target.is_disabled || target.is_auto_disabled) {
    const on = await elFetch(key, `/v1/workspace/webhooks/${encodeURIComponent(targetId)}`, {
      method: "PATCH",
      body: { is_disabled: false, name: target.name || POST_CALL_WEBHOOK.name },
    });
    if (!on.ok) return fail(`enable webhook: ${on.error}`);
    actions.push(`enabled webhook ${targetId}`);
  }

  if (state.selectedId !== targetId || !sameSet(state.events, POST_CALL_WEBHOOK.events)) {
    // The whole webhooks object goes back, so the transcript format and the
    // like keep their values; send_audio is the deprecated twin of `events`.
    const { send_audio: _dropped, ...rest } = state.settings;
    const set = await elFetch(key, "/v1/convai/settings", {
      method: "PATCH",
      body: { webhooks: { ...rest, post_call_webhook_id: targetId, events: [...POST_CALL_WEBHOOK.events] } },
    });
    if (!set.ok) return fail(`set post-call webhook: ${set.error}`);
    if (state.selectedId !== targetId) {
      const was = selectedWebhook(state);
      actions.push(`selected ${targetId} (was ${state.selectedId ?? "none"}${was?.webhook_url ? ` → ${was.webhook_url}` : ""})`);
    }
    if (!sameSet(state.events, POST_CALL_WEBHOOK.events)) {
      actions.push(`events ${JSON.stringify(state.events)} → ${JSON.stringify(POST_CALL_WEBHOOK.events)}`);
    }
  }

  // Read back: what the workspace says now is the answer.
  const after = await readPostCallState(key);
  if (!after.ok) return fail(`read back: ${after.error}`);
  const drift = postCallDrift(after.state, url);
  const secret = {
    env: (Deno.env.get("ELEVENLABS_WEBHOOK_SECRET") ?? "").trim() !== "",
    stored: !!stored.secret && stored.id === after.state.selectedId,
  };
  if (!secret.env && !secret.stored) {
    drift.push("the function holds no secret for this webhook: every event would be refused (run with recreate)");
  }
  const ok = drift.length === 0;
  return json({
    ok,
    mode,
    url,
    events: POST_CALL_WEBHOOK.events,
    delivers: POST_CALL_WEBHOOK.delivers,
    webhook_id: after.state.selectedId,
    secret,
    actions: actions.length ? actions : ["already correct"],
    drift,
    ...(ok ? {} : { error: `post-call webhook drift: ${drift.join("; ")}` }),
  }, ok ? 200 : 502);
}
