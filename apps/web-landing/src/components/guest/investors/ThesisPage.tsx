"use client";

import Image from "next/image";
import { useT } from "@/i18n/useT";
import { cn } from "@/lib/utils";
import { H2, PAGE, PICTURE, PICTURE_SIZES, SMALL, WRAP } from "../pitch/look";
import { PhoneHeader } from "../pitch/PhoneHeader";
import { BackToInvestors } from "./parts";
import { paragraph, PARTS, readingTime, THESES, type ThesisId } from "./theses";

// THE THESIS (/investors/thesis): one page, part one above part two
// (MESITA-8127). Each part is its photo, its number, its title and its text in
// one 680px column. /investors/strategy goes to part two (next.config.ts).

const I = "guest.apps.investors";

// The two ways a place is prepaid are names, the same in both languages. Each
// is bold in the paragraph that introduces it and plain after that.
const INTRODUCES: Record<string, string> = {
  "thesis.product.p4": "Consumer Prepayments",
  "thesis.product.p5": "Mesita Capital Prepayments",
};

/** One paragraph's words. The text is plain, so an admin override stays
 *  plain; the page makes the name bold, the first time the paragraph says
 *  it. */
function Words({ at, text }: { at: string; text: string }) {
  const name = INTRODUCES[at];
  const i = name ? text.indexOf(name) : -1;
  if (!name || i < 0) return <>{text}</>;
  return (
    <>
      {text.slice(0, i)}
      <strong className="font-semibold">{name}</strong>
      {text.slice(i + name.length)}
    </>
  );
}

/** A part's heading; a crusade's number stands over it, in grey. */
function Heading({ text, numbered }: { text: string; numbered: boolean }) {
  const end = numbered ? text.indexOf(". ") : -1;
  return (
    <h3 className="mt-[52px] mb-[18px] text-[27px] leading-[33px] font-bold tracking-[-0.028em] text-balance lg:mt-16 lg:text-[30px] lg:leading-9">
      {end < 0 ? (
        text
      ) : (
        <>
          <span className="text-ds-muted block">{text.slice(0, end + 1)}</span>{" "}
          {text.slice(end + 2)}
        </>
      )}
    </h3>
  );
}

export function ThesisPage() {
  const t = useT();
  return (
    <div className={PAGE} data-guest-investors-thesis>
      <PhoneHeader />
      <article className="pb-20 lg:pb-32">
        <header className={cn(WRAP, "pt-4 lg:pt-6")}>
          <BackToInvestors />
          <div className="mt-5 text-center lg:mt-10">
            <h1 className={H2}>{t(`${I}.essay.title`)}</h1>
            <p className={cn(SMALL, "mt-4 lg:mt-6")}>{readingTime(t)}</p>
          </div>
        </header>
        {PARTS.map((id) => (
          <PartOf key={id} id={id} />
        ))}
      </article>
    </div>
  );
}

/** One part of the thesis. */
function PartOf({ id }: { id: ThesisId }) {
  const t = useT();
  const { parts, photo, order } = THESES[id];
  const first = id === PARTS[0];
  return (
    <section
      id={id}
      className={cn(
        "scroll-mt-14 lg:scroll-mt-16",
        first ? "pt-8 lg:pt-14" : "pt-20 lg:pt-28",
      )}
      data-thesis={id}
    >
      <div className={cn(WRAP, PICTURE)}>
        <Image
          src={photo}
          alt=""
          fill
          priority={first}
          sizes={PICTURE_SIZES}
          className="object-cover object-[50%_65%]"
        />
      </div>
      <div className="mx-auto mt-11 w-[calc(100%-40px)] max-w-[680px] text-[18px] leading-[30px] lg:mt-[72px] lg:text-[19px] lg:leading-8">
        <h2 className="mb-6 text-[32px] leading-[36px] font-bold tracking-[-0.035em] text-balance lg:mb-8 lg:text-[42px] lg:leading-[46px]">
          <span className="text-ds-muted block">
            {t(`${I}.essay.${order}`)}
          </span>{" "}
          {t(`${I}.${id}.title`)}
        </h2>
        <p
          className="text-[21px] leading-8 font-medium tracking-[-0.012em] text-pretty lg:text-[23px] lg:leading-9"
          data-thesis-lede
        >
          {t(`${I}.${id}.lede`)}
        </p>
        {parts.map(({ part, heading, paragraphs }) => (
          <section
            key={part}
            className={heading === "none" ? "mt-[22px]" : undefined}
            data-thesis-part={part}
          >
            {heading === "none" ? null : (
              <Heading
                text={t(`${I}.${id}.${part}.title`)}
                numbered={heading === "numbered"}
              />
            )}
            {paragraphs.map((p) => (
              <p key={p} className="mt-[22px] text-pretty first-of-type:mt-0">
                <Words
                  at={`${id}.${part}.${p}`}
                  text={paragraph(t, id, part, p)}
                />
              </p>
            ))}
          </section>
        ))}
      </div>
    </section>
  );
}
