// The one writer of public.consumer_push_tokens (MESITA-5448): a guest's
// install registers its push token here and drops it here. Reads stay with
// their callers (_shared/notifications/push.ts sends to the stored tokens).

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { pushLocaleOf } from "../notifications/push-text.ts";

/** Which app registered a token (MESITA-6834): Mesita, Mesita Wallet
 *  (MESITA-8062) or Mesita Business. */
type PushApp = "consumer" | "business" | "wallet";

/** The body's `app`, or "consumer": a build from before MESITA-6834 sends
 *  none. Null for a name this server does not know: its token is not kept, or
 *  that app would get Mesita's pushes. */
export function pushAppOf(raw: unknown): PushApp | null {
  if (raw === undefined || raw === null || raw === "") return "consumer";
  return raw === "consumer" || raw === "business" || raw === "wallet" ? raw : null;
}

/** Upsert one install's token for the guest, keyed by (consumer_id, install_id),
 *  with the phone's language as a catalog's code (MESITA-5826): a tag
 *  pushLocaleOf does not know, or none, stores null, and that device's push
 *  reads English unless the guest saved a language.
 *
 *  A device belongs to the guest signed in on it (MESITA-5987): every other
 *  guest's row with this install or this token goes first, so a guest who
 *  signed out, or whose session expired, before their unregister reached the
 *  server stops getting pushes on this phone the moment someone else signs in
 *  on it. A failed cleanup answers its error and writes nothing. */
export async function savePushToken(
  admin: SupabaseClient,
  consumerId: string,
  installId: string,
  token: string,
  deviceLanguage: unknown = null,
  app: PushApp = "consumer",
) {
  for (const [column, value] of [["install_id", installId], ["token", token]] as const) {
    const dropped = await admin
      .from("consumer_push_tokens")
      .delete()
      .neq("consumer_id", consumerId)
      .eq(column, value);
    if (dropped.error) return dropped;
  }
  return await admin.from("consumer_push_tokens").upsert(
    {
      consumer_id: consumerId,
      install_id: installId,
      token,
      locale: pushLocaleOf(deviceLanguage),
      app,
      updated_at: new Date().toISOString(),
    },
    { onConflict: "consumer_id,install_id" },
  );
}

/** Installs kept per guest (MESITA-6159): a phone, a tablet and a few spares. */
const MAX_PUSH_INSTALLS = 10;

/** Keeps only the guest's newest `max` installs (by updated_at), dropping the
 *  rest. Run after a save, so the one just written is always among the newest. */
export async function capPushInstalls(admin: SupabaseClient, consumerId: string, max = MAX_PUSH_INSTALLS) {
  const read = await admin
    .from("consumer_push_tokens")
    .select("install_id")
    .eq("consumer_id", consumerId)
    .order("updated_at", { ascending: false })
    .order("install_id", { ascending: true })
    .range(max, max + 200);
  if (read.error) return read;
  const stale = ((read.data ?? []) as { install_id: string }[]).map((r) => r.install_id);
  if (stale.length === 0) return read;
  return await admin.from("consumer_push_tokens").delete().eq("consumer_id", consumerId).in("install_id", stale);
}

/** Drop one install's token for the guest. */
export async function deletePushToken(
  admin: SupabaseClient,
  consumerId: string,
  installId: string,
) {
  return await admin
    .from("consumer_push_tokens")
    .delete()
    .eq("consumer_id", consumerId)
    .eq("install_id", installId);
}

/** Drop the guest's tokens Expo says no device holds any more
 *  (`DeviceNotRegistered`, MESITA-5638), by their value: the sender knows the
 *  token it offered, not the install it came from. */
export async function deleteDeadPushTokens(
  admin: SupabaseClient,
  consumerId: string,
  tokens: string[],
) {
  return await admin
    .from("consumer_push_tokens")
    .delete()
    .eq("consumer_id", consumerId)
    .in("token", tokens);
}
