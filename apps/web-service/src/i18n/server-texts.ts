import { NO_TEXTS, textsKeeper, type AppTexts } from "@mesita/place-profile/lib/app-texts";
import { waiterTexts } from "./texts";

// Server only: the waiter page's texts from the backend (service-texts-get),
// kept in this server's memory for half a minute. Only the ones that differ
// from this build go to the page. A slow or failing backend shows the last
// ones, or the build's own.
const keep = textsKeeper(async (signal): Promise<AppTexts> => {
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? "";
  const res = await fetch(`${process.env.NEXT_PUBLIC_SUPABASE_URL}/functions/v1/service-texts-get`, {
    method: "POST",
    headers: { "Content-Type": "application/json", apikey: key },
    body: "{}",
    cache: "no-store",
    signal,
  });
  const data = await res.json();
  if (!data?.ok) throw new Error("service-texts-get refused");
  return waiterTexts.changed(data.texts?.service);
}, NO_TEXTS);

/** The changed texts, already in force on this server. */
export async function pageTexts(): Promise<AppTexts> {
  const texts = await keep();
  waiterTexts.show(texts);
  return texts;
}
