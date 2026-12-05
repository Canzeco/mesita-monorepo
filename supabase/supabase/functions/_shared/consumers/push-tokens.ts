// The one writer of public.consumer_push_tokens (MESITA-5448): a guest's
// install registers its push token here and drops it here. Reads stay with
// their callers (_shared/notifications/push.ts sends to the stored tokens).

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { pushLocaleOf } from "../notifications/push-text.ts";

/** Upsert one install's token for the guest, keyed by (consumer_id, install_id),
 *  with the phone's language as a catalog's code (MESITA-5826): a tag with no
 *  catalog, or none, stores null, and that device's push reads English unless
 *  the guest saved a language. */
export async function savePushToken(
  admin: SupabaseClient,
  consumerId: string,
  installId: string,
  token: string,
  deviceLanguage: unknown = null,
) {
  return await admin.from("consumer_push_tokens").upsert(
    {
      consumer_id: consumerId,
      install_id: installId,
      token,
      locale: pushLocaleOf(deviceLanguage),
      updated_at: new Date().toISOString(),
    },
    { onConflict: "consumer_id,install_id" },
  );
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
