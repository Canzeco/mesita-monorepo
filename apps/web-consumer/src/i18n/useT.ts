"use client";

import "./config";
import { useTranslation } from "react-i18next";

/** The hook a component calls instead of writing the English word in
 *  place (MESITA-5148): `const t = useT(); t("pay.payBill")`. Importing
 *  "./config" here guarantees i18next is initialized before any component
 *  reads it, so nothing has to remember to import config.ts itself. */
export function useT() {
  const { t } = useTranslation();
  return t;
}
