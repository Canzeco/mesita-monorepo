"use client";

import Image from "next/image";
import Link from "next/link";
import { useT } from "@/i18n/useT";
import { cn } from "@/lib/utils";
import {
  GREY_BUTTON,
  H2,
  INK_BUTTON,
  LEAD,
  PAGE,
  PINK_BUTTON,
  SMALL,
  WRAP,
} from "../pitch/look";
import { openContact } from "../shell/contact";
import { OldAnchor } from "./parts";
import { THESES, thesisFacts, type ThesisId } from "./theses";

// /investors, FOR INVESTORS (MESITA-7543; three sections since MESITA-8114,
// designs/three-pages): what Mesita is with two buttons over a full
// restaurant, then the first thesis and the second, each its title, its
// opening and a photo that lead to its own page. The questions are at
// /investors/questions; writing to Mesita is a window
// (InvestorContactDialog).

const I = "guest.apps.investors";
/** A wide photo with round corners: near a square on a phone, 2:1 from lg. */
export const PICTURE =
  "relative block aspect-[1.15] overflow-hidden rounded-[28px] lg:aspect-[2] lg:rounded-[36px]";
export const PICTURE_SIZES = "(min-width: 1024px) 1200px, 170vw";
/** Two across a 375px phone in Spanish; English is longer, so it stacks at
 *  one width. */
const HERO_BUTTON =
  "max-lg:px-[15px] max-lg:py-[15px] max-lg:text-[16px] max-sm:grow";

export function InvestorsPage() {
  const t = useT();
  return (
    <div className={PAGE} data-guest-investors>
      <OldAnchor anchor="#questions" to="/investors/questions" />
      <header className={cn(WRAP, "pt-8 lg:pt-16")}>
        <h1 className="text-[clamp(38px,4.9vw,70px)] leading-[1.04] font-bold tracking-[-0.04em] text-balance">
          {t(`${I}.hero.title`)}
        </h1>
        <div className="mt-6 mb-9 flex flex-wrap gap-2 lg:mt-9 lg:mb-16 lg:gap-3">
          <button
            type="button"
            onClick={openContact}
            className={cn(PINK_BUTTON, HERO_BUTTON)}
            data-investors-contact
          >
            {t(`${I}.hero.contact`)}
          </button>
          <Link
            href="/investors/questions"
            className={cn(GREY_BUTTON, HERO_BUTTON)}
          >
            {t(`${I}.hero.questions`)}
          </Link>
        </div>
        <div className={PICTURE}>
          <Image
            src="/guest/pages/investors-hero.webp"
            alt={t(`${I}.hero.photo`)}
            fill
            priority
            sizes={PICTURE_SIZES}
            className="object-cover object-[55%_50%] lg:object-center"
          />
        </div>
      </header>
      <ThesisTeaser id="thesis" />
      <ThesisTeaser id="strategy" />
    </div>
  );
}

/** One thesis on /investors: its title, its opening, the way in, its photo. */
function ThesisTeaser({ id }: { id: ThesisId }) {
  const t = useT();
  const { href, photo } = THESES[id];
  const { order, time } = thesisFacts(t, id);
  return (
    <section
      id={id}
      className={cn(
        WRAP,
        "scroll-mt-0 pt-[88px] last:pb-[88px] lg:pt-36 lg:last:pb-36",
      )}
      data-thesis={id}
    >
      <div className="mb-9 grid gap-[18px] lg:mb-14 lg:grid-cols-[7fr_5fr] lg:gap-20">
        <h2 className={H2}>{t(`${I}.${id}.title`)}</h2>
        <div>
          <p className={cn(LEAD, "lg:mt-1")}>{t(`${I}.${id}.lede`)}</p>
          <div className="mt-7 flex items-center gap-[22px]">
            <Link
              href={href}
              aria-label={`${t(`${I}.hero.thesis`)}: ${order}`}
              className={INK_BUTTON}
            >
              {t(`${I}.hero.thesis`)}
            </Link>
            <p className={SMALL}>
              {order}
              <br />
              {time}
            </p>
          </div>
        </div>
      </div>
      <Link href={href} tabIndex={-1} aria-hidden className={PICTURE}>
        <Image
          src={photo}
          alt=""
          fill
          sizes={PICTURE_SIZES}
          className="object-cover object-[50%_65%]"
        />
      </Link>
    </section>
  );
}
