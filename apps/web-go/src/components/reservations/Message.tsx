"use client";

import { type ReactNode } from "react";
import { StepTitle } from "@/components/StepTitle";
import { useT } from "@/i18n/I18nProvider";
import { GUIDE_URL } from "@/lib/doors";

/** A page with nothing to fill: what is so, and where to go. */
export function Message({ name, head, children }: { name: "choose" | "off" | "missing"; head?: ReactNode; children?: ReactNode }) {
  const t = useT();
  return (
    <section className="step">
      {head}
      <StepTitle>{t(`reservations.${name}.title`)}</StepTitle>
      <p className="soft">{t(`reservations.${name}.line`)}</p>
      <a className="act" href={GUIDE_URL}>
        {t("door.openGuide")}
      </a>
      {children}
    </section>
  );
}
