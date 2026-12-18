import type { Metadata } from "next";
import { headers } from "next/headers";
import { acceptLanguage, type AppLanguage } from "@/i18n/language";
import { say } from "@/i18n/say";
import { guestTexts } from "@/i18n/server-texts";

// THE REQUEST'S LANGUAGE, ON THE SERVER (MESITA-6456): what <html lang> and
// every guest page's <title> read, the request's Accept-Language as the guest
// layout reads it (GuestLanguageProvider), English when it names nothing we
// have. Reading the headers makes the caller render per request, so only a
// guest page, or the root layout with GUEST_WEB on, calls it.
export async function requestLanguage(): Promise<AppLanguage> {
  return acceptLanguage((await headers()).get("accept-language")) ?? "en";
}

/** A guest page's title, `guest.title.<key>` in the request's language. */
export async function guestTitle(key: string): Promise<string> {
  const [language] = await Promise.all([requestLanguage(), guestTexts()]);
  return say(`guest.title.${key}`, undefined, language);
}

/** A guest page's metadata: its title in the request's language, the rest
 *  as given. */
export function titledMetadata(key: string, rest: Metadata = {}): () => Promise<Metadata> {
  return async () => ({ ...rest, title: await guestTitle(key) });
}
