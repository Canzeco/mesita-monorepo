"use client";

import { ArrowLeft } from "lucide-react";
import Link from "next/link";
import { useT } from "@/i18n/useT";
import { BID_BONUS, bidMinutes, pct } from "@/lib/credit-terms";
import { MESITA_FEE_BPS } from "@/lib/platform-prices";
import { PhoneMesitaHeader } from "../BrandHeader";
import { BidsFigure, HoursFigure, LostFigure } from "./ThesisFigures";

// /investors/thesis, THE MESITA THESIS (MESITA-7553, 7555), rewritten in
// MESITA-7648 (Pato 2026-12-21: "now rethink the thesis", "Write it"): Mesita
// as the wholesaler of restaurant meals. A hook, five short paragraphs and
// three diagrams: the inefficiency, selling ahead and bidding (live), Mesita
// buying the meals itself (said as being built: it is not in the product),
// discovery as what sells them, the fee and how advances are funded.
// The bid bonus (start, floor, minutes) is the server's bid_config through its
// twin in lib/credit-terms.ts; the fee is the twin's (lib/platform-prices.ts).

const E = "guest.apps.investors.essay";
const IMPACT = ["last", "waste", "reach"] as const;
const CONDUCT = ["money", "fee", "decides", "expire"] as const;
const P =
  "mt-6 text-[17px] leading-[1.65] text-pretty text-ds-muted md:text-[17px]";

export function ThesisEssay() {
  const t = useT();
  return (
    <main
      className="guest-web bg-ds-paper text-ds-ink min-h-full pb-24"
      data-guest-investors-thesis
    >
      <PhoneMesitaHeader className="md:hidden" />
      <article className="mx-auto w-full max-w-[720px] px-5 pt-8 md:px-8 md:pt-12">
        <Link
          href="/investors"
          className="text-ds-muted hover:text-ds-ink inline-flex items-center gap-2 text-[15px] font-semibold"
        >
          <ArrowLeft aria-hidden className="size-4" strokeWidth={2.4} />
          {t(`${E}.back`)}
        </Link>
        <h1 className="text-ds-ink mt-5 text-[34px] leading-[1.02] font-bold tracking-[-0.04em] md:text-[44px]">
          {t(`${E}.title`)}
        </h1>
        <p className="text-ds-ink mt-5 text-[20px] leading-[1.45] font-semibold text-pretty md:text-[22px]">
          {t(`${E}.hook`)}
        </p>
        <p className={P}>{t(`${E}.p1`)}</p>
        <HoursFigure />
        <LostFigure />
        <p className={P}>
          {t(`${E}.p2`, {
            small: pct(BID_BONUS.small_bonus_bps),
            big: pct(BID_BONUS.big_bonus_bps),
            minutes: String(bidMinutes()),
          })}
        </p>
        <BidsFigure />
        <p className={P}>{t(`${E}.p3`)}</p>
        <p className={P}>{t(`${E}.p4`)}</p>
        <p className={P}>{t(`${E}.p5`, { fee: pct(MESITA_FEE_BPS.voucher) })}</p>

        {/* WHY IT MATTERS (Pato, 2026-12-22, MESITA-7686: "este toque de
            sustainability, por qué somos importantes"). Three effects, each
            said as a mechanism, and a line that says they are not measured:
            Mesita has no impact numbers, so the page prints none. */}
        <section
          className="border-ds-separator mt-14 border-t pt-10"
          data-thesis-impact
        >
          <h2 className="text-ds-ink text-[26px] leading-[1.1] font-bold tracking-[-0.03em] md:text-[30px]">
            {t(`${E}.impact.title`)}
          </h2>
          <p className={P}>{t(`${E}.impact.lead`)}</p>
          <dl className="mt-8">
            {IMPACT.map((k) => (
              <div
                key={k}
                className="border-ds-separator grid gap-1 border-t py-5 sm:grid-cols-[200px_minmax(0,1fr)] sm:gap-6"
              >
                <dt className="text-ds-ink text-[17px] leading-[1.35] font-bold">
                  {t(`${E}.impact.${k}.name`)}
                </dt>
                <dd className="text-ds-muted text-[17px] leading-[1.55] text-pretty">
                  {t(`${E}.impact.${k}.say`)}
                </dd>
              </div>
            ))}
          </dl>
          <p className="text-ds-muted border-ds-separator border-t pt-5 text-[15px] leading-[1.5]">
            {t(`${E}.impact.note`)}
          </p>
        </section>

        {/* HOW MESITA BEHAVES (Pato, 2026-12-22, MESITA-7688: "por qué vamos a
            hacer las cosas bien", not only a middleman that takes its cut).
            Four rules, each a fact of the product today: the direct charge,
            the one fee (off: money_config.collect_fee), the place accepting
            its bids by hand, credit that never expires. */}
        <section
          className="border-ds-separator mt-14 border-t pt-10"
          data-thesis-conduct
        >
          <h2 className="text-ds-ink text-[26px] leading-[1.1] font-bold tracking-[-0.03em] md:text-[30px]">
            {t(`${E}.conduct.title`)}
          </h2>
          <p className={P}>{t(`${E}.conduct.lead`)}</p>
          <dl className="border-ds-separator mt-8 border-b">
            {CONDUCT.map((k) => (
              <div
                key={k}
                className="border-ds-separator grid gap-1 border-t py-5 sm:grid-cols-[200px_minmax(0,1fr)] sm:gap-6"
              >
                <dt className="text-ds-ink text-[17px] leading-[1.35] font-bold">
                  {t(`${E}.conduct.${k}.name`)}
                </dt>
                <dd className="text-ds-muted text-[17px] leading-[1.55] text-pretty">
                  {t(`${E}.conduct.${k}.say`, {
                    fee: pct(MESITA_FEE_BPS.voucher),
                  })}
                </dd>
              </div>
            ))}
          </dl>
        </section>
      </article>
    </main>
  );
}
