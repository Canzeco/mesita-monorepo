import { createClient } from "@supabase/supabase-js";
import { placeTexts, textsKeeper } from "@mesita/place-profile/lib/app-texts";
import { readSupabaseEnv } from "@/lib/supabase/env";
import { businessTexts, NO_CONSOLE_TEXTS, showTexts, type ConsoleTexts } from "./texts";

// Server only: the console's texts from the backend (business-texts-get), kept
// in this server's memory for half a minute. Only the ones that differ from
// this build go to the page. A slow or failing backend shows the last ones, or
// the build's own. No cookie and no session: the sign-in page reads them too,
// and stays static.
const keep = textsKeeper(async (signal): Promise<ConsoleTexts> => {
  const { url, publishableKey } = readSupabaseEnv();
  const client = createClient(url, publishableKey, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } });
  const { data, error } = await client.functions.invoke("business-texts-get", { body: {}, signal });
  if (error) throw error;
  if (!data?.ok) throw new Error("business-texts-get refused");
  return { business: businessTexts.changed(data.texts?.business), place: placeTexts.changed(data.texts?.place) };
}, NO_CONSOLE_TEXTS);

/** The changed texts, already in force for getServerT() and EN_T. */
export async function consoleTexts(): Promise<ConsoleTexts> {
  const texts = await keep();
  showTexts(texts);
  return texts;
}
