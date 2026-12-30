"use client";

import { useRouter } from "next/navigation";
import { type ReactNode, useActionState, useEffect } from "react";
import { payForPremier } from "@/app/premier/actions";
import { useT, useWords } from "@/i18n/I18nProvider";
import type { GoPlace } from "@/lib/place";
import type { PremierView } from "@/lib/premier";

const PAGE_REFUSALS: Record<string, string> = { in_progress: "premier.busy", cap_reached: "premier.cap" };

/** Step 1: what Premier gives, the price once, and the button that pays. */
export function PremierOffer({
  head,
  place,
  view,
  minutes,
  before,
}: {
  head: ReactNode;
  place: GoPlace;
  view: PremierView;
  /** Until someone else's open payment ends. */
  minutes: number | null;
  /** How this browser's last payment here stands, when it was not paid. */
  before: "open" | "expired" | null;
}) {
  const t = useT();
  const words = useWords();
  const router = useRouter();
  const [refusal, pay, paying] = useActionState(payForPremier, null);
  const offer = view.offer;

  // A refusal means the page is old: a new price, or someone else paying.
  useEffect(() => {
    if (refusal && refusal.reason !== "failed" && refusal.reason !== "slow") router.refresh();
  }, [refusal, router]);

  // Back from Stripe with the browser's own button, the page returns as it
  // was left: button waiting. It is read again.
  useEffect(() => {
    const shown = (e: PageTransitionEvent) => e.persisted && window.location.reload();
    window.addEventListener("pageshow", shown);
    return () => window.removeEventListener("pageshow", shown);
  }, []);

  return (
    <section className="step">
      {head}
      <h1>{t("premier.title")}</h1>
      <p>{t("premier.gives")}</p>
      {view.until ? <p className="soft">{t("premier.after", { date: words.day(view.until, place.timezone) })}</p> : null}
      {offer ? (
        <p className="price">
          <strong>{words.usd(offer.cents)}</strong> <span className="soft">{t("premier.once", { days: offer.days })}</span>
        </p>
      ) : null}

      {offer?.available ? (
        <form action={pay} className="step">
          <input type="hidden" name="place" value={place.id} />
          <input type="hidden" name="cents" value={offer.cents} />
          {before ? (
            <p className="note" role="status">
              {t(before === "open" ? "premier.stillOpen" : "premier.expired")}
            </p>
          ) : null}
          <p className="soft">{t("premier.noAccount")}</p>
          <div role="alert">
            {refusal && !paying ? (
              <p className="note">
                {t(`premier.refused.${refusal.reason}`)}
                {refusal.requestId ? <small>{t("premier.code", { code: refusal.requestId })}</small> : null}
              </p>
            ) : null}
          </div>
          <button type="submit" className="act pay" disabled={paying}>
            {paying ? t("premier.opening") : t("premier.pay", { price: words.usd(offer.cents) })}
          </button>
        </form>
      ) : (
        <p className="note" role="status">
          {t(PAGE_REFUSALS[offer?.code ?? ""] ?? "premier.notNow", { count: minutes ?? 30 })}
        </p>
      )}

      <p className="small">
        {t("premier.terms")} {words.pick(view.noRefund) ?? t("premier.noRefund")}
      </p>
      <a className="quiet" href={place.href}>
        {t("premier.see")}
      </a>
    </section>
  );
}
