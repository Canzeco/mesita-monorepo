import "./config";
import { useTranslation } from "react-i18next";

/** The hook a screen calls instead of writing the English word in place
 *  (MESITA-5148): `const t = useT(); t("pay.payBill")`. Importing
 *  "./config" here guarantees i18next is initialized before any screen
 *  reads it, so nothing has to remember to import config.ts itself. */
export function useT() {
  const { t } = useTranslation();
  return t;
}

/** The active language ("en", "es-MX"), for words the server sends in both
 *  languages (the legal lines on Buy Credits and the voucher ticket,
 *  MESITA-5655). */
export function useLocale(): string {
  const { i18n } = useTranslation();
  return i18n.language;
}
