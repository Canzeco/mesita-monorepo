"use client";

import { useT } from "@/i18n/useT";
import { cn } from "@/lib/utils";
import { H2, PAGE, SMALL, WRAP } from "../pitch/look";
import { PhoneMesitaHeader } from "../BrandHeader";
import { BackToInvestors } from "./parts";
import { paragraph, PARTS, readingTime } from "./theses";

// THE THESIS (/investors/thesis): one thesis on one page (Thesis 9.0,
// MESITA-8143). What Mesita is stands in grey over the thesis's title, then
// its text in one 680px column, with no photo (Pato, 2026-12-29, MESITA-8129).
// /investors/strategy was part two; it comes here (next.config.ts).

const I = "guest.apps.investors";

/** One paragraph's words. The text is plain, so an admin override stays
 *  plain; where the paragraph opens on a name, the page makes that first
 *  sentence bold. */
function Words({ text, named }: { text: string; named: boolean }) {
  const end = named ? text.indexOf(". ") : -1;
  if (end < 0) return <>{text}</>;
  return (
    <>
      <strong className="font-semibold">{text.slice(0, end + 1)}</strong>
      {text.slice(end + 1)}
    </>
  );
}

export function ThesisPage() {
  const t = useT();
  return (
    <div className={PAGE} data-guest-investors-thesis>
      <PhoneMesitaHeader />
      <article className="pb-20 lg:pb-32">
        <header className={cn(WRAP, "pt-4 lg:pt-6")}>
          <BackToInvestors />
          <div className="mt-5 text-center lg:mt-10">
            <h1 className={H2}>{t(`${I}.essay.title`)}</h1>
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
              className="text-ds-muted mb-6 text-pretty lg:mb-8"
              data-thesis-line
            >
              {t(`${I}.essay.line`)}
            </p>
            <h2 className="mb-6 text-[32px] leading-[36px] font-bold tracking-[-0.035em] text-balance lg:mb-8 lg:text-[42px] lg:leading-[46px]">
              {t(`${I}.thesis.title`)}
            </h2>
            <p
              className="text-[21px] leading-8 font-medium tracking-[-0.012em] text-pretty lg:text-[23px] lg:leading-9"
              data-thesis-lede
            >
              {t(`${I}.thesis.lede`)}
            </p>
            {PARTS.map(({ part, paragraphs, named }) => (
              <section key={part} data-thesis-part={part}>
                <h3 className="mt-[52px] mb-[18px] text-[27px] leading-[33px] font-bold tracking-[-0.028em] text-balance lg:mt-16 lg:text-[30px] lg:leading-9">
                  {t(`${I}.thesis.${part}.title`)}
                </h3>
                {paragraphs.map((p) => (
                  <p
                    key={p}
                    className="mt-[22px] text-pretty first-of-type:mt-0"
                  >
                    <Words
                      text={paragraph(t, part, p)}
                      named={named?.includes(p) ?? false}
                    />
                  </p>
                ))}
              </section>
            ))}
          </div>
        </section>
      </article>
    </div>
  );
}
