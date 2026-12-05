"use client";

import { useT } from "@/i18n/useT";

/** One catalog sentence in the guest's language (MESITA-5819), for a server
 *  component (a loading.tsx) that draws a page's own words: it names the key
 *  and this client part reads it, as the page itself does. */
export function MeWords({ k, values }: { k: string; values?: Record<string, string | number> }) {
  const t = useT();
  return <>{t(k, values ?? {})}</>;
}
