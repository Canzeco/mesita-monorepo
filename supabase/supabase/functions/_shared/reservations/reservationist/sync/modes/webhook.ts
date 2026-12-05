// internal-reservationist-sync · mode "webhook" (MESITA-5565, MESITA-5620, MESITA-5623, MESITA-5639, MESITA-5852, MESITA-5624, MESITA-5932).
//
// Make the workspace post-call webhook match post-call-webhook.ts: it posts
// to THIS project's webhook-elevenlabs-post-call, signed, enabled, with
// exactly the events `transcript` and `call_initiation_failure`. Idempotent.
//
//   1. The webhook this sync created (its secret is in Vault, with the
//      webhook's id) still posts here → keep it, select it if it is not selected.
//   2. Anything else → create one. ElevenLabs shows a webhook's signing
//      secret once, in the answer that creates it, so a webhook made by hand
//      or by another project is never adopted: nothing can prove the door
//      holds its secret, whatever ELEVENLABS_WEBHOOK_SECRET says. The new
//      secret is saved in Vault (elevenlabs_post_call_webhook_secret) before
//      the webhook is selected; nothing is selected if the save fails.
//      If the settings PATCH that selects it then fails, the workspace is
//      read again: while ElevenLabs still signs with the webhook whose secret
//      was saved before, that secret is put back and the new webhook is
//      deleted, so the door keeps accepting what ElevenLabs sends (MESITA-5639).
//      If the workspace cannot be read then, nobody knows which webhook
//      signs: nothing is put back and nothing is deleted. The new secret
//      stays saved, the old webhook stays as it was, and the next run reads
//      the workspace first and selects the new webhook if it is not selected
//      (MESITA-5852).
//   { recreate: true } forces 2: the way out when the door refuses every
//   event as bad_signature, or when ElevenLabs keeps a webhook disabled.
//
// Then it reads everything back. Any drift left, or a selected webhook whose
// secret is not the saved one, is a 502: the deploy fails and says why.
// A replaced webhook is left in the workspace, unselected; a webhook this run
// created and could not keep the secret of is deleted, and it is called
// deleted only when ElevenLabs answered so (MESITA-5852).
//
// When all of it is right, the saved webhook is the selected one: then every
// workspace webhook at a retired door URL of this project
// (POST_CALL_WEBHOOK.retired) posts to nothing and is deleted, never the
// selected or the saved one, and the workspace is read again to show none is
// left. One that stays is a 502 that names it (MESITA-5624). A retired door
// is matched under any host form of this project (projectFunctionAt).
//
// Every answer, a failure too, carries `webhooks`: each workspace webhook the
// run saw (URL without its query string, never a secret) and whether it ends
// selected, kept, deleted by this run, or gone. sync-agents.sh prints it, with
// the actions and the drift, into the agents deploy log (MESITA-5932).
//
// Last, when all of it is right: whatever app_config.agents_config still
// holds of the two agent secrets in plain text leaves it (Vault has them).
// This mode is the last step of the agents deploy, which has by then seen
// the new sync function, the new post-call door and the Vault door on every
// agent-* function answer (sync-agents.sh), so nothing live still reads
// app_config for a secret (MESITA-5623). A removal that fails is a 502.

import type { WorkspaceCtx } from "./context.ts";
import { elFetch } from "../el-client.ts";
import { json } from "../../../../core/http.ts";
import {
  logUrl,
  POST_CALL_WEBHOOK,
  postCallDrift,
  postCallWebhookUrl,
  readPostCallState,
  retiredWebhooks,
  selectedWebhook,
  webhookAtUrl,
  webhookLog,
  type WorkspaceWebhook,
} from "../../post-call-webhook.ts";

const sameSet = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((v) => b.includes(v));

const RECREATE = 'run mode "webhook" with { "recreate": true } to replace it';

export async function webhook(ctx: WorkspaceCtx): Promise<Response> {
  const { key, mode, env, secrets } = ctx;
  const url = postCallWebhookUrl(env.url);
  const actions: string[] = [];

  // What the deploy log shows (MESITA-5932): every workspace webhook this run
  // saw, and whether it ends selected, kept, deleted by this run, or gone.
  const seen = new Map<string, WorkspaceWebhook>();
  const present = new Set<string>();
  const deleted = new Set<string>();
  const madeHere = new Set<string>();
  let lastSelected: string | null = null;
  const see = (w: WorkspaceWebhook) => {
    if (w.webhook_id) seen.set(w.webhook_id, { ...seen.get(w.webhook_id), ...w });
  };
  const read = async () => {
    const r = await readPostCallState(key);
    if (r.ok) {
      present.clear();
      for (const w of r.state.webhooks) {
        see(w);
        if (!w.webhook_id) continue;
        present.add(w.webhook_id);
        // A DELETE answered 200 and the webhook still listed: not deleted.
        deleted.delete(w.webhook_id);
      }
      lastSelected = r.state.selectedId;
    }
    return r;
  };
  const webhooks = () =>
    webhookLog(seen.values(), { selectedId: lastSelected, present, deleted, created: madeHere });
  const fail = (error: string, status = 502) =>
    json({ ok: false, mode, url, error, actions, webhooks: webhooks() }, status);

  const before = await read();
  if (!before.ok) return fail(before.error);
  const state = before.state;
  const saved = await secrets.readPostCall();
  if (!saved.ok) return fail(`secret_read: ${saved.error}`, 500);
  let stored = { id: saved.id, secret: saved.secret };
  // What was saved before this run created a webhook; null while it created none.
  let replaced: { id: string; secret: string } | null = null;

  // Deletes a webhook this run created, or one at a retired door URL. Null once
  // it is gone (a 2xx, or a 404: it was gone already); otherwise what
  // ElevenLabs answered.
  const dropWebhook = async (id: string): Promise<string | null> => {
    const gone = await elFetch(key, `/v1/workspace/webhooks/${encodeURIComponent(id)}`, { method: "DELETE" });
    if (!gone.ok && !gone.error.includes(" → HTTP 404: ")) return gone.error;
    deleted.add(id);
    present.delete(id);
    return null;
  };

  // 1 · A webhook that already posts here, kept only if its secret is the saved one.
  let target: WorkspaceWebhook | null = ctx.body.recreate === true ? null : webhookAtUrl(state, url, stored.id);
  if (target && !(stored.secret && stored.id === target.webhook_id)) {
    actions.push(`webhook ${target.webhook_id} posts here but its secret is not saved: replaced, not adopted`);
    target = null;
  }

  // 2 · None: create it and keep the secret ElevenLabs answers once.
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
    see({ webhook_id: id, name: POST_CALL_WEBHOOK.name, webhook_url: url, auth_type: "hmac" });
    present.add(id);
    madeHere.add(id);
    const { error: saveErr } = await secrets.savePostCall(id, secret);
    if (saveErr) {
      // A webhook whose secret nobody holds must not stay in the workspace.
      const left = await dropWebhook(id);
      return fail(
        `secret_save: ${saveErr.message}` +
          (left ? `. The new webhook ${id}, whose secret nobody holds, could not be deleted (${left})` : ""),
        500,
      );
    }
    replaced = stored;
    stored = { id, secret };
    target = { webhook_id: id, name: POST_CALL_WEBHOOK.name, webhook_url: url, auth_type: "hmac" };
    actions.push(`created webhook ${id} and saved its secret`);
  }
  const targetId = target.webhook_id!;

  // The PATCH that selects a webhook created in this run failed. A failed
  // PATCH may still have been applied, so the workspace says which webhook
  // signs now. If that is the webhook whose secret was saved before, the
  // secret goes back and the new webhook, whose secret nobody would hold, is
  // deleted. Otherwise the new secret stays saved: the old one opened nothing,
  // and the next run selects the new webhook. A workspace that cannot be read
  // is no ground for either: nothing is put back and nothing is deleted
  // (MESITA-5852). Answers what to add to the error, or null.
  const keepSignedBy = async (): Promise<string | null> => {
    if (!replaced) return null;
    const now = await read();
    if (!now.ok) {
      return `the workspace could not be read after it (${now.error}), so which webhook ElevenLabs signs with is unknown: ` +
        `nothing was put back and nothing was deleted. The saved secret is the new webhook ${targetId}'s` +
        (replaced.id ? `, and ${replaced.id} is left as it was` : "") +
        `. Run mode "webhook" again, without recreate: it reads the workspace first and selects ${targetId} if it is not selected; ` +
        "until then events signed by another webhook are refused and the minute cron reads each call";
    }
    const selectedNow = now.state.selectedId;
    if (selectedNow === targetId) return `ElevenLabs selected ${targetId} all the same; its secret is the saved one`;
    if (!replaced.secret || replaced.id !== selectedNow) return null;
    const { error } = await secrets.savePostCall(replaced.id, replaced.secret);
    if (error) {
      return `the secret of ${replaced.id}, which ElevenLabs still signs with, could not be put back (${error.message}): ` +
        "its events are refused until this mode runs again";
    }
    stored = replaced;
    const left = await dropWebhook(targetId);
    if (left) {
      actions.push(`put back the secret of ${stored.id}, still selected; the new webhook ${targetId} was not deleted`);
      return `the saved secret is still ${stored.id}'s, the webhook ElevenLabs signs with. ` +
        `The new webhook ${targetId} could not be deleted (${left}): it stays in the workspace, unselected, with a secret nobody holds`;
    }
    actions.push(`put back the secret of ${stored.id}, still selected, and deleted the new webhook ${targetId}`);
    return `the saved secret is still ${stored.id}'s, the webhook ElevenLabs signs with`;
  };

  if (target.is_disabled || target.is_auto_disabled) {
    const on = await elFetch(key, `/v1/workspace/webhooks/${encodeURIComponent(targetId)}`, {
      method: "PATCH",
      body: { is_disabled: false, name: target.name || POST_CALL_WEBHOOK.name },
    });
    if (!on.ok) return fail(`enable webhook ${targetId}: ${on.error}. If it cannot be enabled, ${RECREATE}`);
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
    if (!set.ok) {
      const kept = await keepSignedBy();
      return fail(`set post-call webhook: ${set.error}${kept ? `. ${kept}` : ""}`);
    }
    if (state.selectedId !== targetId) {
      const was = selectedWebhook(state);
      actions.push(
        `selected ${targetId} (was ${state.selectedId ?? "none"}${was?.webhook_url ? ` → ${logUrl(was.webhook_url)}` : ""})`,
      );
    }
    if (!sameSet(state.events, POST_CALL_WEBHOOK.events)) {
      actions.push(`events ${JSON.stringify(state.events)} → ${JSON.stringify(POST_CALL_WEBHOOK.events)}`);
    }
  }

  // Read back: what the workspace says now is the answer.
  const after = await read();
  if (!after.ok) return fail(`read back: ${after.error}`);
  const drift = postCallDrift(after.state, url);
  const live = selectedWebhook(after.state);
  if (live?.is_disabled || live?.is_auto_disabled) {
    // ElevenLabs answered the enable and kept it off (it does for one it disabled itself).
    drift.push(`webhook ${after.state.selectedId} stayed disabled: ${RECREATE}`);
  }
  // `env` is told, not trusted: only the secret this sync saved is known to be this webhook's.
  const secret = {
    env: (Deno.env.get("ELEVENLABS_WEBHOOK_SECRET") ?? "").trim() !== "",
    stored: !!stored.secret && stored.id === after.state.selectedId,
  };
  if (!secret.stored) {
    drift.push(`the saved secret is not the selected webhook's: every event could be refused (${RECREATE})`);
  }
  // All right: the plain-text copies leave app_config. Not before, so a
  // deploy that failed above never leaves an older function without a secret.
  if (drift.length === 0) {
    // The saved webhook is selected: a webhook at a retired door URL posts to
    // nothing, and the workspace keeps one post-call webhook (MESITA-5624).
    const keep = new Set([after.state.selectedId, stored.id]);
    const old = retiredWebhooks(after.state, env.url).filter((w) => !keep.has(w.webhook_id!));
    for (const w of old) {
      const id = w.webhook_id!;
      const left = await dropWebhook(id);
      if (left) drift.push(`webhook ${id} at the retired ${logUrl(w.webhook_url)} could not be deleted (${left})`);
      else actions.push(`deleted webhook ${id} at the retired ${logUrl(w.webhook_url)}`);
    }
    if (old.length) {
      const reread = await read();
      if (!reread.ok) drift.push(`read back after deleting retired webhooks: ${reread.error}`);
      else {
        for (const w of retiredWebhooks(reread.state, env.url)) {
          if (!drift.some((d) => d.startsWith(`webhook ${w.webhook_id} `))) {
            drift.push(`webhook ${w.webhook_id} at the retired ${logUrl(w.webhook_url)} is still in the workspace`);
          }
        }
      }
    }
  }
  if (drift.length === 0) {
    const left = await secrets.leaveAppConfig();
    if (!left.ok) drift.push(`the secrets could not be removed from app_config: ${left.error}`);
    else if (left.removed.length) {
      actions.push(`removed ${left.removed.join(", ")} from app_config.agents_config (Vault holds the secrets)`);
    }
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
    webhooks: webhooks(),
    drift,
    ...(ok ? {} : { error: `post-call webhook drift: ${drift.join("; ")}` }),
  }, ok ? 200 : 502);
}
