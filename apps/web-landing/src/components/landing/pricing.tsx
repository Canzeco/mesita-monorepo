import { ArrowRight } from "lucide-react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { BUSINESS_URL, CONSUMER_URL } from "@/components/landing/urls";
import { LANDING_WORDS, type LandingLang } from "@/components/landing/words";

// 🦚 Core § 5, Revenue Streams (MESITA-4994). Rows of numbers are a table:
// restaurants first, then guests. Premier orders, it never hides or shows a
// place, and it is with a Premier tag (MESITA-6389). Guests see Free
// alone, 10 reservation requests a month (the number on Admin › System ›
// Limits, typed again in words.ts; Mesita One is off): every reservation is a
// phone call Mesita pays for.

function Pricing({ lang = "en" }: { lang?: LandingLang }) {
  const all = LANDING_WORDS[lang];
  const w = all.pricing;
  return (
    <section
      id="pricing"
      className="bg-hero border-border scroll-mt-16 border-b"
    >
      <div className="mx-auto flex w-full max-w-6xl flex-col gap-10 px-5 py-20 md:py-24">
        <div className="flex max-w-3xl flex-col gap-4">
          <p className="text-secondary text-[12px]/4 font-semibold tracking-[0.18em] uppercase">
            {w.eyebrow}
          </p>
          <h2 className="font-display text-[28px]/[34px] font-semibold tracking-tight md:text-[44px]/[48px]">
            {w.title}
          </h2>
          <p className="text-muted-foreground text-base leading-relaxed md:text-[17px]">
            {w.line}
          </p>
        </div>

        <div className="border-border bg-card shadow-ds-card rounded-ds-xl overflow-hidden border">
          <table className="w-full text-left text-[15px]">
            <thead className="sr-only">
              <tr>
                <th scope="col">{w.plan}</th>
                <th scope="col">{w.price}</th>
                <th scope="col">{w.what}</th>
              </tr>
            </thead>
            {w.groups.map(({ who, plans }) => (
              <tbody key={who} className="divide-border divide-y">
                <tr className="bg-muted/40">
                  <th
                    scope="rowgroup"
                    colSpan={3}
                    className="text-muted-foreground px-5 py-3 text-[12px]/4 font-semibold tracking-wide uppercase md:px-8"
                  >
                    {who}
                  </th>
                </tr>
                {plans.map(({ name, price, what }) => (
                  <tr key={name} className="align-top">
                    <th
                      scope="row"
                      className="px-5 py-4 font-semibold md:px-8 md:whitespace-nowrap"
                    >
                      {name}
                      {/* On a phone the description sits under the name: a
                          third column would hide behind a sideways scroll
                          (MESITA-4992). */}
                      <span className="text-muted-foreground mt-1 block text-[15px] leading-relaxed font-normal md:hidden">
                        {what}
                      </span>
                    </th>
                    <td className="px-5 py-4 text-right font-semibold whitespace-nowrap tabular-nums md:px-8 md:text-left">
                      {price}
                    </td>
                    <td className="text-muted-foreground hidden px-5 py-4 leading-relaxed md:table-cell md:px-8">
                      {what}
                    </td>
                  </tr>
                ))}
              </tbody>
            ))}
          </table>
        </div>
        <Link
          href={lang === "es" ? "/pricing?lang=es-MX" : "/pricing"}
          className="text-foreground -mt-6 text-[15px]/5 underline underline-offset-4"
        >
          {w.more}
        </Link>

        <div className="flex flex-col gap-3 sm:flex-row">
          <Button asChild size="lg" className="min-h-11 rounded-full">
            <a href={BUSINESS_URL}>
              {all.cta.claim}
              <ArrowRight />
            </a>
          </Button>
          <Button
            asChild
            size="lg"
            variant="outline"
            className="bg-background/60 min-h-11 rounded-full"
          >
            <a href={CONSUMER_URL}>{all.cta.open}</a>
          </Button>
        </div>
      </div>
    </section>
  );
}

export { Pricing };
