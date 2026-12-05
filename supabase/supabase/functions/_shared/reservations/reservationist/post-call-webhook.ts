// The workspace post-call webhook, as the repo wants it (MESITA-5565).
//
// How a reservation call ENDS is a message from ElevenLabs to
// webhook-elevenlabs-post-call. That registration (which URL, which events)
// used to be set by hand in the ElevenLabs console; a renamed function or a
// switched-off event then loses every call's result without a sound. It is
// spec now: sync mode "webhook" makes the workspace match it and fails on any
// drift it cannot fix, and Admin › API health reads the same drift.
//
// ElevenLabs names the events one way in its settings and another on the
// wire: settings "transcript" is delivered as type "post_call_transcription".
// A webhook's URL cannot be edited: a new URL is a new webhook, and
// ElevenLabs mints that webhook's signing secret once, at creation.

import { type ElFetcher, elFetch } from "./sync/el-client.ts";

export const POST_CALL_WEBHOOK = {
  /** The webhook's display name in the ElevenLabs workspace. */
  name: "mesita · post-call",
  /** The Edge Function that receives it. A rename edits this line. */
  function: "webhook-elevenlabs-post-call",
  /** ConvAI settings › webhooks.events: exactly these. */
  events: ["transcript", "call_initiation_failure"],
  /** The event types the function then receives. */
  delivers: ["post_call_transcription", "call_initiation_failure"],
  /** Names the door had before. A workspace webhook at one of these URLs of
   *  this project posts to nothing: mode "webhook" deletes it (MESITA-5624).
   *  A rename of `function` adds the old name here. */
  retired: ["eleven-webhook-post-call"],
} as const;

/**
 * What the deployed door can do. A GET to the door answers it (405, `door`),
 * and sync-agents.sh waits for this number before it runs mode "webhook", so
 * no webhook is created or selected while the door that is live could not
 * check its signature (MESITA-5620). Add one whenever the door changes how
 * it checks a signature or where it reads a secret.
 */
export const POST_CALL_DOOR_VERSION = 3;

export function postCallWebhookUrl(supabaseUrl: string): string {
  return `${supabaseUrl.replace(/\/+$/, "")}/functions/v1/${POST_CALL_WEBHOOK.function}`;
}

export type WorkspaceWebhook = {
  webhook_id?: string;
  name?: string;
  webhook_url?: string;
  is_disabled?: boolean;
  is_auto_disabled?: boolean;
  auth_type?: string;
  most_recent_failure_error_code?: number | null;
  most_recent_failure_timestamp?: number | null;
};

export type PostCallState = {
  /** ConvAI settings › webhooks, whole (written back with our two fields). */
  settings: Record<string, unknown>;
  selectedId: string | null;
  events: string[];
  webhooks: WorkspaceWebhook[];
};

const sameUrl = (a: string | undefined, b: string) => (a ?? "").replace(/\/+$/, "") === b.replace(/\/+$/, "");

/** The workspace webhook the post-call setting points at, or null. */
export function selectedWebhook(state: PostCallState): WorkspaceWebhook | null {
  if (!state.selectedId) return null;
  return state.webhooks.find((w) => w.webhook_id === state.selectedId) ?? null;
}

/** A signed (HMAC) workspace webhook already at `url`; `preferId` wins a tie. */
export function webhookAtUrl(state: PostCallState, url: string, preferId?: string): WorkspaceWebhook | null {
  const hits = state.webhooks.filter((w) => w.webhook_id && w.auth_type === "hmac" && sameUrl(w.webhook_url, url));
  return hits.find((w) => w.webhook_id === preferId) ?? hits.find((w) => w.webhook_id === state.selectedId) ??
    hits[0] ?? null;
}

/** Workspace webhooks at a retired door URL of this project, never the
 *  selected one (MESITA-5624). Another project's webhooks are not ours to judge. */
export function retiredWebhooks(state: PostCallState, supabaseUrl: string): WorkspaceWebhook[] {
  const base = supabaseUrl.replace(/\/+$/, "");
  const urls = POST_CALL_WEBHOOK.retired.map((fn) => `${base}/functions/v1/${fn}`);
  return state.webhooks.filter((w) =>
    w.webhook_id && w.webhook_id !== state.selectedId && urls.some((u) => sameUrl(w.webhook_url, u))
  );
}

/** Every way the live registration differs from the spec; empty = in sync. */
export function postCallDrift(state: PostCallState, wantUrl: string): string[] {
  const out: string[] = [];
  const hook = selectedWebhook(state);
  if (!state.selectedId) out.push("no post-call webhook is set in the workspace");
  else if (!hook) out.push(`the post-call webhook ${state.selectedId} is not among the workspace webhooks`);
  else {
    if (!sameUrl(hook.webhook_url, wantUrl)) out.push(`it posts to ${hook.webhook_url ?? "(no url)"}, not ${wantUrl}`);
    if (hook.auth_type !== "hmac") out.push(`it is not signed (auth ${hook.auth_type ?? "?"})`);
    if (hook.is_disabled) out.push("it is disabled");
    if (hook.is_auto_disabled) out.push("ElevenLabs disabled it after repeated failures");
  }
  for (const e of POST_CALL_WEBHOOK.events) {
    if (!state.events.includes(e)) out.push(`event ${e} is off`);
  }
  for (const e of state.events) {
    if (!(POST_CALL_WEBHOOK.events as readonly string[]).includes(e)) out.push(`event ${e} is on`);
  }
  return out;
}

/** Read-only: the ConvAI webhook settings and the workspace webhooks, read
 *  together. `fetcher` is the caller's fetch when it has a deadline. */
export async function readPostCallState(
  key: string,
  fetcher?: ElFetcher,
): Promise<{ ok: true; state: PostCallState } | { ok: false; error: string }> {
  const [settings, hooks] = await Promise.all([
    elFetch(key, "/v1/convai/settings", { fetch: fetcher }),
    elFetch(key, "/v1/workspace/webhooks", { fetch: fetcher }),
  ]);
  if (!settings.ok) return { ok: false, error: settings.error };
  if (!hooks.ok) return { ok: false, error: hooks.error };
  const wh = ((settings.body as { webhooks?: Record<string, unknown> } | null)?.webhooks ?? {}) as Record<
    string,
    unknown
  >;
  const id = typeof wh.post_call_webhook_id === "string" ? wh.post_call_webhook_id.trim() : "";
  return {
    ok: true,
    state: {
      settings: wh,
      selectedId: id || null,
      events: Array.isArray(wh.events) ? wh.events.filter((e): e is string => typeof e === "string") : [],
      webhooks: ((hooks.body as { webhooks?: WorkspaceWebhook[] } | null)?.webhooks ?? []),
    },
  };
}
