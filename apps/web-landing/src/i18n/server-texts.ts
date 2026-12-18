import { placeTexts, textsKeeper } from "@mesita/place-profile/lib/app-texts";
import { serverSupabase } from "@/lib/supabase/server";
import { NO_GUEST_TEXTS, showTexts, type GuestTexts, webTexts } from "./texts";

// Server only: the guest web's texts from the backend (consumer-texts-get),
// kept in this server's memory for half a minute. Only the ones that differ
// from this build go to the page. A slow or failing backend shows the last
// ones, or the build's own.
const keep = textsKeeper(async (signal): Promise<GuestTexts> => {
  const { data, error } = await serverSupabase().functions.invoke("consumer-texts-get", { body: { app: "web" }, signal });
  if (error) throw error;
  if (!data?.ok) throw new Error("consumer-texts-get refused");
  return { web: webTexts.changed(data.texts?.web), place: placeTexts.changed(data.texts?.place) };
}, NO_GUEST_TEXTS);

/** The changed texts, already in force for say() on the server. */
export async function guestTexts(): Promise<GuestTexts> {
  const texts = await keep();
  showTexts(texts);
  return texts;
}
