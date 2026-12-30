"use client";

import { useT } from "@/i18n/I18nProvider";
import { GUIDE_URL } from "@/lib/doors";

/** A door that takes nothing: closed, or an address no door has. */
export function Closed({ wrong = false }: { wrong?: boolean }) {
  const t = useT();
  return (
    <section className="step">
      <h1>{t(wrong ? "door.wrongTitle" : "door.closedTitle")}</h1>
      <p className="soft">{t(wrong ? "door.wrongLine" : "door.closedLine")}</p>
      <a className="act" href={GUIDE_URL}>
        {t("door.openGuide")}
      </a>
    </section>
  );
}
