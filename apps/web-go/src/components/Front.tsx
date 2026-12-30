"use client";

import { useT } from "@/i18n/I18nProvider";
import { GUIDE_URL } from "@/lib/doors";

/** The open doors. Each starts on Mesita Guide, where the place is picked. */
export function Front({ doors }: { doors: readonly ("vouchers" | "reservations")[] }) {
  const t = useT();
  return (
    <section className="step">
      <h1>{t("front.title")}</h1>
      <ul className="doors">
        {doors.map((door) => (
          <li key={door}>
            <a href={GUIDE_URL}>
              <strong>{t(`front.${door}`)}</strong>
              <span className="soft">{t(`front.${door}Line`)}</span>
            </a>
          </li>
        ))}
      </ul>
    </section>
  );
}
