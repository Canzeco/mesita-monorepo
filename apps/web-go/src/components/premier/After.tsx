"use client";

import { useRouter } from "next/navigation";
import { type ReactNode, useEffect, useState } from "react";
import { StepTitle } from "@/components/StepTitle";
import { useT, useWords } from "@/i18n/I18nProvider";
import type { GoPlace } from "@/lib/place";

const ASK_EVERY_MS = 2_500;
const ASKS = 12;

/** Paid, or maybe paid, and Mesita does not know yet: it asks again by
 *  itself for half a minute, then when told to. Never a second payment. */
export function PremierWaiting({ head }: { head: ReactNode }) {
  const t = useT();
  const router = useRouter();
  const [asked, setAsked] = useState(0);
  const resting = asked >= ASKS;
  useEffect(() => {
    if (resting) return;
    const timer = setTimeout(() => {
      setAsked((n) => n + 1);
      router.refresh();
    }, ASK_EVERY_MS);
    return () => clearTimeout(timer);
  }, [asked, resting, router]);
  return (
    <section className="step">
      {head}
      <StepTitle>{t("premier.checking")}</StepTitle>
      <p role="status">{t(resting ? "premier.checkingLong" : "premier.checkingLine")}</p>
      {resting ? (
        <button type="button" className="act" onClick={() => setAsked(0)}>
          {t("premier.checkAgain")}
        </button>
      ) : null}
    </section>
  );
}

/** Step 3: Premier until a date. */
export function PremierDone({ head, place, until, claimed }: { head: ReactNode; place: GoPlace; until: string | null; claimed: boolean }) {
  const t = useT();
  const words = useWords();
  // The payment's id leaves the address; the cookie still knows it.
  useEffect(() => {
    const url = new URL(window.location.href);
    if (!url.searchParams.has("refill")) return;
    url.searchParams.delete("refill");
    window.history.replaceState(null, "", url);
  }, []);
  return (
    <section className="step">
      {head}
      <StepTitle>{t("premier.done")}</StepTitle>
      <p>{until ? t("premier.doneUntil", { place: place.name, date: words.day(until, place.timezone) }) : t("premier.doneNow", { place: place.name })}</p>
      <p className="soft">{t("premier.receipt")}</p>
      {claimed ? null : <p className="soft">{t("premier.claim")}</p>}
      <a className="act" href={place.href}>
        {t("premier.see")}
      </a>
      <p className="small">{t("premier.close")}</p>
    </section>
  );
}

/** Paid, and it ended another way: the money is going back or in question. */
export function PremierOver({ head, place, status }: { head: ReactNode; place: GoPlace; status: "refunded" | "refund_needed" | "disputed" }) {
  const t = useT();
  return (
    <section className="step">
      {head}
      <StepTitle>{t(`premier.over.${status}.title`)}</StepTitle>
      <p>{t(`premier.over.${status}.line`)}</p>
      <a className="act" href={place.href}>
        {t("premier.see")}
      </a>
    </section>
  );
}
