import { useMemo } from "react";

import { BUSINESS_CATALOGS } from "@/generated/business/i18n";
import i18n from "@/lib/i18n/config";
import { useLocale } from "@/lib/i18n/useT";

// THE BUSINESS SIDE'S WORDS (docs/mobile-app/business-side.md): the web console's own catalogs,
// generated (deno task sync-shared), never re-typed. They follow the phone's
// language only while the server's `business_language` flag is on, as on
// the web; off, English.

const NS = "business";
for (const [language, bundle] of Object.entries(BUSINESS_CATALOGS)) {
  if (!i18n.hasResourceBundle(language, NS)) i18n.addResourceBundle(language, NS, bundle);
}

export type BusinessT = (key: string, values?: Record<string, unknown>) => string;

export function useBusinessT(languageOn: boolean): BusinessT {
  const locale = useLocale();
  const language = languageOn ? locale : "en";
  return useMemo(() => {
    const t = i18n.getFixedT(language, NS);
    return (key: string, values: Record<string, unknown> = {}) => String(t(key, values));
  }, [language]);
}
