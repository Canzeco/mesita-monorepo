"use client";

import { useSignInLanguage } from "@/i18n/GuestLanguageProvider";
import { useT } from "@/i18n/useT";

/** One sentence of the Sign screen in the sign-in language (MESITA-5819):
 *  the guest's inside the shell, else the browser's, the one thing a
 *  signed-out guest has (useSignInLanguage). The page is a server component,
 *  so it names the catalog key and this client part reads it; the server
 *  render and hydration are English, then the browser's language. */
export function SignWords({
  k,
  values,
}: {
  k: string;
  values?: Record<string, string | number>;
}) {
  const t = useT();
  const lng = useSignInLanguage();
  return <>{t(k, { lng, ...values })}</>;
}
