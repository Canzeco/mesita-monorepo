import type { Metadata } from "next";
import { cookies, headers } from "next/headers";
import {
  acceptLanguage,
  isAppLanguage,
  LANGUAGE_COOKIE,
  readingLanguage,
  type AppLanguage,
} from "@/i18n/language";
import { say } from "@/i18n/say";
import { guestTexts } from "@/i18n/server-texts";
import { SPANISH_ADDRESS_HEADER } from "@/lib/guide-address";

// THE REQUEST'S LANGUAGE, ON THE SERVER (MESITA-6456): what <html lang> and
// every guest page's <title> read, by the one rule the browser follows too
// (readingLanguage, MESITA-8167): an /es/ address, the visitor's choice in
// its cookie, the request's Accept-Language, English. Reading the headers makes the caller render per request, so only a
// guest page, or the root layout with GUEST_WEB on, calls it.
export async function requestLanguage(): Promise<AppLanguage> {
  const [asked, kept] = await Promise.all([headers(), cookies()]);
  const picked = kept.get(LANGUAGE_COOKIE)?.value;
  return readingLanguage({
    spanishAddress: asked.get(SPANISH_ADDRESS_HEADER) === "1",
    chosen: isAppLanguage(picked) ? picked : null,
    device: acceptLanguage(asked.get("accept-language")),
  });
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
