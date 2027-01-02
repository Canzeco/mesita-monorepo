import { headers } from "next/headers";
import { LANGUAGE_HEADER, type Language, languageFromTag } from "@/i18n/languages";

/** The language proxy.ts decided for this request. Server only. */
export async function pageLanguage(): Promise<Language> {
  return languageFromTag((await headers()).get(LANGUAGE_HEADER)) ?? "en";
}
