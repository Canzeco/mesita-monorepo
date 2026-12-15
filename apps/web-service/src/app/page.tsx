"use client";

import { useT } from "@/i18n/I18nProvider";

// service.mesita.ai's home. The waiter's pay flow is /pay/<token> then
// /bill/<id>; a phone is paired at /pair/<token>; a payment proof is
// /proof/<token>. This home says what the page is for, in the waiter's
// language; the product's name stays English.
export default function VisitHome() {
  const t = useT();
  return (
    <main className="proof">
      <h1>Mesita Service</h1>
      <p className="proof-line">{t("home.line")}</p>
    </main>
  );
}
