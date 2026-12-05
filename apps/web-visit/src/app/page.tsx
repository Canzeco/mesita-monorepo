"use client";

import { useT } from "@/i18n/I18nProvider";

// service.mesita.ai (MESITA-3221, Pato: "keep it super simple"). The close-visit
// flow of the discount product (the guest's QR, the member number and the
// place code, the bill and the Instagram check) left with MESITA-3299.
// The payment proof lives at /proof/<token> (MESITA-3304): a guest's QR opens
// it. The waiter's pay flow is /pay/<token> then /bill/<id> (MESITA-4823); the
// old tab, charge and payments pages left with MESITA-5238. This home says
// what the page is for, in the waiter's language (MESITA-5938); the product's
// name stays English.
export default function VisitHome() {
  const t = useT();
  return (
    <main className="flex min-h-dvh flex-col items-center justify-center px-6 py-16 text-center">
      <p className="text-2xl font-semibold tracking-tight">Mesita Service</p>
      <p className="mt-2 max-w-[32ch] text-sm leading-relaxed opacity-70">{t("home.line")}</p>
    </main>
  );
}
