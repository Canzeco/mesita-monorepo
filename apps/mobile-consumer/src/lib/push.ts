import { getLocales } from "expo-localization";
import { z } from "zod";

import { callEdge } from "@/lib/edge";
import { plain } from "@/lib/storage";

import { deviceLanguage } from "./i18n/language";
import { installId } from "./install";

const PENDING = "mesita.push.drop";
const none = z.object({}).passthrough();

/** Unregister this install while the session still exists. A failure keeps a
 *  one-install retry and does not stop sign-out. */
export async function dropPushInstall(): Promise<void> {
  const id = await installId();
  try {
    await callEdge("consumer-push-unregister", { install_id: id }, none, { mutation: true });
    await plain.remove(PENDING);
  } catch {
    await plain.set(PENDING, id);
  }
}

/** The retry for the install whose unregister failed. No other install. */
export async function retryDropPush(): Promise<void> {
  const pending = await plain.get(PENDING);
  if (!pending) return;
  try {
    await callEdge("consumer-push-unregister", { install_id: pending }, none, { mutation: true });
    await plain.remove(PENDING);
  } catch {
    // The local session is already gone or the call failed again. Try this install only, later.
  }
}

/** Register this install's push token with the phone's language
 *  (MESITA-5826): its first language that has a catalog, else English. A
 *  push reads in the guest's saved language, else this one, else English. */
export async function registerPush(token: string): Promise<void> {
  const trimmed = token.trim();
  if (!trimmed) return;
  await callEdge(
    "consumer-push-register",
    {
      install_id: await installId(),
      token: trimmed,
      locale: deviceLanguage(getLocales().map((l) => l.languageTag)),
    },
    none,
    { mutation: true },
  );
}
