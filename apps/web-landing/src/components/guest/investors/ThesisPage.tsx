"use client";

import Image from "next/image";
import Link from "next/link";
import { useT } from "@/i18n/useT";
import { cn } from "@/lib/utils";
import {
  H2,
  PAGE,
  PICTURE,
  PICTURE_SIZES,
  SMALL,
  WRAP,
} from "../pitch/look";
import { PhoneHeader } from "../pitch/PhoneHeader";
import { BackToInvestors, OldAnchor } from "./parts";
import { paragraph, THESES, thesisFacts, type ThesisId } from "./theses";

// ONE THESIS ON ITS OWN PAGE (MESITA-8114): /investors/thesis is the first,
// /investors/strategy the second. The title over a photo, the text in one
// 680px column, then the other thesis.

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
    <h2 className="mt-[52px] mb-[18px] text-[27px] leading-[33px] font-bold tracking-[-0.028em] text-balance lg:mt-16 lg:text-[30px] lg:leading-9">
      {end < 0 ? (
        text
      ) : (
        <>
          <span className="text-ds-muted block">{text.slice(0, end + 1)}</span>{" "}
          {text.slice(end + 2)}
        </>
      )}
    </h2>
  );
}

export function ThesisPage({ id }: { id: ThesisId }) {
  const t = useT();
  const { parts, photo, next } = THESES[id];
  const { order, time } = thesisFacts(t, id);
  return (
    <div className={PAGE} data-guest-investors-thesis={id}>
      <PhoneHeader />
      {id === "thesis" ? (
        <OldAnchor anchor="#strategy" to={THESES.strategy.href} />
      ) : null}
      <article>
        <header className={cn(WRAP, "pt-4 lg:pt-6")}>
          <BackToInvestors />
          <div className="mx-auto mt-5 max-w-[940px] text-center lg:mt-10">
            <h1 className={H2}>{t(`${I}.${id}.title`)}</h1>
            <p className={cn(SMALL, "mt-4 lg:mt-6")}>
              {order} · {time}
            </p>
          </div>
          <div className={cn(PICTURE, "mt-8 lg:mt-14")}>
            <Image
              src={photo}
              alt=""
              fill
              priority
              sizes={PICTURE_SIZES}
              className="object-cover object-[50%_65%]"
            />
          </div>
        </header>
        <div className="mx-auto mt-11 w-[calc(100%-40px)] max-w-[680px] text-[18px] leading-[30px] lg:mt-[72px] lg:text-[19px] lg:leading-8">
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
      </article>
      <NextThesis id={next} />
    </div>
  );
}

function NextThesis({ id }: { id: ThesisId }) {
  const t = useT();
  const { href, photo } = THESES[id];
  return (
    <div className={cn(WRAP, "mt-[72px] mb-20 lg:mt-28 lg:mb-32")}>
      <Link
        href={href}
        className="bg-ds-page focus-visible:ring-ds-ink hover:bg-ds-fill grid items-center overflow-hidden rounded-[28px] outline-none focus-visible:ring-2 focus-visible:ring-offset-2 lg:grid-cols-2 lg:rounded-[36px]"
      >
        <span className="relative block min-h-[220px] self-stretch lg:min-h-[360px]">
          <Image
            src={photo}
            alt=""
            fill
            sizes="(min-width: 1024px) 600px, 100vw"
            className="object-cover object-[50%_65%]"
          />
        </span>
        <span className="block p-[26px] lg:p-14">
          <span className={cn(SMALL, "block")}>{t(`${I}.essay.next`)}</span>
          <span className="mt-3 block text-[26px] leading-8 font-bold tracking-[-0.028em] text-balance lg:text-[30px] lg:leading-9">
            {t(`${I}.${id}.title`)}
          </span>
        </span>
      </Link>
    </div>
  );
}
