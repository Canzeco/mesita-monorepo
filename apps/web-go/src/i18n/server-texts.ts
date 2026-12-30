import { NO_TEXTS, textsKeeper, type AppTexts } from "@mesita/place-profile/lib/app-texts";
import { readSupabaseEnv } from "@/lib/supabase/env";
import { goTexts } from "./texts";

// Server only: Go's texts from the backend (consumer-texts-get), kept in this
// server's memory for half a minute. Only the ones that differ from this build
// go to the page. A slow or failing backend shows the last ones, or the
// build's own.
const keep = textsKeeper(async (signal): Promise<AppTexts> => {
  const { url, publishableKey } = readSupabaseEnv();
  const res = await fetch(`${url}/functions/v1/consumer-texts-get`, {
    method: "POST",
    headers: { "Content-Type": "application/json", apikey: publishableKey },
    body: JSON.stringify({ app: "go" }),
    cache: "no-store",
    signal,
  });
  const data = await res.json();
  if (!data?.ok) throw new Error("consumer-texts-get refused");
  return goTexts.changed(data.texts?.go);
}, NO_TEXTS);

/** The changed texts, already in force on this server. */
export async function pageTexts(): Promise<AppTexts> {
  const texts = await keep();
  goTexts.show(texts);
  return texts;
}
