"use client";

import "./config";
import { useCallback, useMemo } from "react";
import { useTranslation } from "react-i18next";
import { useGuestLanguage } from "./GuestLanguageProvider";
import { say } from "./say";

/** The hook a component calls instead of writing the English word in
 *  place (MESITA-5148): `const t = useT(); t("pay.payBill")`. Importing
 *  "./config" here guarantees i18next is initialized before any component
 *  reads it, so nothing has to remember to import config.ts itself.
 *
 *  Inside the shell while the guest's language is on, the strings are asked
 *  for in that language by name (MESITA-5899): the server render and the
 *  first paint already read it, with no English frame before an effect
 *  switches. Elsewhere (Sign, the partners site) the shared instance's
 *  language. */
export function useT() {
  const { enabled, active } = useGuestLanguage();
  const options = useMemo(() => (enabled ? { lng: active } : {}), [enabled, active]);
  const { t } = useTranslation(undefined, options);
  return t;
}

/** The shared instance's language, the one say() reads (MESITA-5821). A
 *  memo whose rows call say() lists it among its deps, so the rows are said
 *  again when the shell switches the instance. */
export function useSayLanguage(): string {
  const { i18n } = useTranslation();
  return i18n.language;
}

/** say() bound to the active language (MESITA-5937), for a lib line a
 *  component shows while it renders: `const s = useSay(); s("pay.x")`. The
 *  server render and the first frame read the guest's language, as useT()
 *  does, with no English frame before the shell switches the shared
 *  instance. */
export function useSay(): (key: string, vars?: Record<string, string | number>) => string {
  const locale = useLocale();
  return useCallback((key, vars) => say(key, vars, locale), [locale]);
}

/** The active language ("en", "es-MX", "pt-BR"), for words the server sends
 *  in more than one language (the voucher ticket's legal lines, MESITA-5655)
 *  and for dates and numbers. */
export function useLocale(): string {
  const { enabled, active } = useGuestLanguage();
  const { i18n } = useTranslation();
  return enabled ? active : i18n.language;
}
