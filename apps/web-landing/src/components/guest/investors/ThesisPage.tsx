"use client";

import { useT } from "@/i18n/useT";
import { cn } from "@/lib/utils";
import { H2, PAGE, SMALL, WRAP } from "../pitch/look";
import { PhoneMesitaHeader } from "../BrandHeader";
import { BackToInvestors } from "./parts";
import { LEDE, PARTS, readingTime } from "./theses";

// THE THESIS (/investors/thesis): one thesis on one page (Thesis 12.0,
// MESITA-8253). The bet, its opening, the problem, three reasons, three systems,
// the two consumer apps and a conclusion, in one 680px column with no photo
// (Pato, 2026-12-29, MESITA-8129).
// /investors/strategy was part two; it comes here (next.config.ts).

const I = "guest.apps.investors";

export function ThesisPage() {
  const t = useT();
  return (
    <div className={PAGE} data-guest-investors-thesis>
      <PhoneMesitaHeader />
      <article className="pb-20 lg:pb-32">
        <header className={cn(WRAP, "pt-4 lg:pt-6")}>
          <BackToInvestors />
          <div className="mt-5 text-center lg:mt-10">
            <h1 className={H2}>{t(`${I}.thesis.title`)}</h1>
            <p className={cn(SMALL, "mt-4 lg:mt-6")}>{readingTime(t)}</p>
          </div>
        </header>
        <section
          id="thesis"
          className="scroll-mt-14 pt-12 lg:scroll-mt-16 lg:pt-20"
          data-thesis="thesis"
        >
          <div className="mx-auto w-[calc(100%-40px)] max-w-[680px] text-[18px] leading-[30px] lg:text-[19px] lg:leading-8">
            <p
              className="text-[21px] leading-8 font-medium tracking-[-0.012em] text-pretty lg:text-[23px] lg:leading-9"
              data-thesis-line
            >
              {t(`${I}.thesis.line`)}
            </p>
            {LEDE.map((p) => (
              <p key={p} className="mt-6 text-pretty lg:mt-8" data-thesis-lede>
                {t(`${I}.thesis.lede.${p}`)}
              </p>
            ))}
            {PARTS.map((part) => (
              <section key={part.id} data-thesis-part={part.id}>
                <h2 className="mt-[52px] mb-[18px] text-[27px] leading-[33px] font-bold tracking-[-0.028em] text-balance lg:mt-16 lg:text-[30px] lg:leading-9">
                  {t(`${I}.thesis.${part.id}.title`)}
                </h2>
                {part.paragraphs.map((p, i) => {
                  const key = `${I}.thesis.${part.id}`;
                  return (
                    <p
                      key={typeof p === "string" ? p : p.lead}
                      className={cn("text-pretty", i > 0 && "mt-5 lg:mt-6")}
                    >
                      {typeof p === "string" ? (
                        t(`${key}.${p}`)
                      ) : (
                        <>
                          <strong className="font-bold">
                            {t(`${key}.${p.lead}.lead`)}
                          </strong>{" "}
                          {t(`${key}.${p.lead}.text`)}
                        </>
                      )}
                    </p>
                  );
                })}
              </section>
            ))}
          </div>
        </section>
      </article>
    </div>
  );
}
