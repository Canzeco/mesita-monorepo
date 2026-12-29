"use client";

import { Check, Phone } from "lucide-react";
import Image from "next/image";
import { useT } from "@/i18n/useT";
import { VOUCHERS, creditOf, mxn } from "@/lib/credit-terms";
import { cn } from "@/lib/utils";

// THE PICTURES BESIDE EACH PRODUCT (MESITA-8114), drawn with examples: "your
// café", never a real place. The credit on a card is what a voucher on sale
// today gives (lib/credit-terms.ts), so a new price redraws it. People are
// initials, never faces.

const S = "guest.apps.listing.scenes";

// Three places' cards. A place's card wears the place's own colour, so these
// are examples and not tokens.
const CAFE = "bg-[#1d4a3a] text-ds-on-dark";
const TAQUERIA = "bg-[#a8482c] text-ds-on-dark";
const BAR = "bg-[#2b2340] text-ds-on-dark";

const CARD =
  "flex justify-between rounded-3xl px-5 py-[18px] text-[17px] leading-6 font-semibold h-40 lg:h-[200px] lg:rounded-[32px] lg:px-[30px] lg:py-[26px] lg:text-[20px]";

/** Discounts: three cards stacked, the front one with its credit. */
export function CreditCards() {
  const t = useT();
  return (
    <div className="[&>div]:drop-shadow-[0_36px_44px_rgba(26,7,8,0.2)]">
      <div className={cn(CARD, BAR, "mx-[9%]")}>
        <span>{t(`${S}.bar`)}</span>
        <span>{mxn(creditOf(VOUCHERS.small))}</span>
      </div>
      <div
        className={cn(CARD, TAQUERIA, "mx-[4.5%] -mt-[102px] lg:-mt-[122px]")}
      >
        <span>{t(`${S}.taqueria`)}</span>
        <span>{mxn(creditOf(VOUCHERS.medium))}</span>
      </div>
      <div
        className={cn(
          CAFE,
          "relative -mt-[102px] flex aspect-[1.5] flex-col justify-between rounded-3xl p-[22px] lg:-mt-[122px] lg:aspect-[1.62] lg:rounded-[32px] lg:p-8",
        )}
      >
        <div className="flex items-center gap-2.5 text-[19px] font-semibold tracking-[-0.012em] lg:gap-3.5 lg:text-[22px]">
          <span className="relative size-11 overflow-hidden rounded-full lg:size-14">
            <Image
              src="/guest/pages/discovery-place.webp"
              alt=""
              fill
              sizes="112px"
              className="object-cover"
            />
          </span>
          {t(`${S}.cafe`)}
        </div>
        <div>
          <p className="text-ds-on-dark/80 text-[16px] leading-6 lg:text-[18px]">
            {t(`${S}.credit`)}
          </p>
          <p className="text-[min(54px,calc((100vw-84px)/4.95))] leading-[1.08] font-bold tracking-[-0.05em] lg:text-[clamp(54px,6.4vw,88px)]">
            {mxn(creditOf(VOUCHERS.big))}
          </p>
        </div>
      </div>
    </div>
  );
}

/** A person, by their initial. */
function Person({ letter, className }: { letter: string; className: string }) {
  return (
    <span
      className={cn(
        "text-ds-ink flex shrink-0 items-center justify-center rounded-full font-semibold",
        className,
      )}
    >
      {letter}
    </span>
  );
}

const PARTY = [
  ["A", "bg-ds-place-card-pink"],
  ["L", "bg-ds-place-card-green"],
  ["S", "bg-ds-place-card-yellow"],
  ["M", "bg-ds-place-card-blue"],
] as const;

/** The call's sound, each bar's height in percent. */
const WAVE = [
  14, 39, 52, 58, 49, 30, 19, 14, 16, 27, 51, 60, 73, 59, 42, 15, 46, 75, 80,
  83, 66, 37, 21, 20, 23, 17, 22, 32, 38, 32, 15, 44, 62, 88, 84, 85, 58, 23,
  27, 44, 59, 47, 36, 20, 14, 14,
];

/** A pill that laps over the box above it. */
const LAP =
  "relative -mt-14 mx-3 flex flex-wrap items-center gap-3 rounded-3xl p-[18px] lg:mx-8 lg:flex-nowrap lg:gap-4 lg:rounded-[28px] lg:p-6";
const LAP_TITLE =
  "text-[19px] leading-6 font-semibold lg:text-[22px] lg:leading-7";
const LAP_LINE =
  "text-[15px] leading-5 text-balance lg:text-[17px] lg:leading-6";
const TICK =
  "flex size-11 shrink-0 items-center justify-center rounded-full lg:size-[52px]";

/** Reservations: Mesita's call to a place, then the confirmed table. */
export function TableCall() {
  const t = useT();
  return (
    <>
      <div className="bg-ds-ink text-ds-on-dark rounded-[28px] px-[22px] pt-[22px] pb-[84px] lg:rounded-[32px] lg:px-8 lg:pt-[30px] lg:pb-24">
        <div className="flex items-center gap-3 lg:gap-4">
          <span className="bg-ds-paper text-ds-ink flex size-12 shrink-0 items-center justify-center rounded-full lg:size-14">
            <Phone className="size-[26px]" strokeWidth={1.9} />
          </span>
          <div className="flex-1">
            <p className="text-[22px] leading-7 font-semibold">
              {t(`${S}.taqueria`)}
            </p>
            <p className="text-ds-on-dark-muted leading-6">
              {t(`${S}.calling`)}
            </p>
          </div>
          <span className="text-ds-on-dark-muted">0:24</span>
        </div>
        <div className="mt-6 flex h-[104px] items-center justify-between lg:mt-[34px] lg:h-[150px]">
          {WAVE.map((height, i) => (
            <span
              key={i}
              className="bg-ds-paper w-[3px] animate-[call-wave_1.1s_ease-in-out_infinite_alternate] rounded-full motion-reduce:animate-none max-lg:nth-[3n]:hidden lg:w-[5px]"
              style={{
                height: `${height}%`,
                animationDelay: `${-((i * 137) % 1100)}ms`,
              }}
            />
          ))}
        </div>
      </div>
      <div
        className={cn(
          LAP,
          "bg-ds-paper shadow-[0_0_0_1px_rgba(26,7,8,0.05),0_30px_60px_-20px_rgba(26,7,8,0.32)]",
        )}
      >
        <span className={cn(TICK, CAFE)}>
          <Check className="size-[26px]" strokeWidth={2.6} />
        </span>
        <div className="min-w-0 flex-1">
          <p className={LAP_TITLE}>{t(`${S}.confirmed`)}</p>
          <p className={cn(LAP_LINE, "text-ds-muted max-lg:text-[14px]")}>
            {t(`${S}.when`)}
          </p>
        </div>
        <div className="flex basis-full pl-14 lg:basis-auto lg:pr-3 lg:pl-0">
          {PARTY.map(([letter, tint]) => (
            <Person
              key={letter}
              letter={letter}
              className={cn(
                tint,
                "border-ds-paper -mr-3 size-[38px] border-[3px] text-[15px] lg:size-11",
              )}
            />
          ))}
        </div>
      </div>
    </>
  );
}

/** Example dishes, in pesos cents. */
const DISHES = [
  ["dish1", 55_00],
  ["dish2", 45_00],
  ["dish3", 140_00],
] as const;

/** Discovery, for a place: its profile, with photo, hours and menu. */
export function PlaceProfile() {
  const t = useT();
  return (
    <div className="bg-ds-paper overflow-hidden rounded-[32px] shadow-[0_0_0_1px_rgba(26,7,8,0.05),0_50px_90px_-36px_rgba(26,7,8,0.4)]">
      <div className="relative aspect-[1.75]">
        <Image
          src="/guest/pages/business-place.webp"
          alt=""
          fill
          sizes="(min-width: 1024px) 640px, 520px"
          className="object-cover"
        />
      </div>
      <div className="px-[22px] pt-5 pb-2.5 text-[17px] leading-6 lg:px-8 lg:pt-[26px] lg:pb-[18px] lg:text-[18px]">
        <div className="mb-3 flex flex-col lg:mb-3.5 lg:flex-row lg:items-baseline lg:justify-between lg:gap-4">
          <p className="text-[30px] leading-9 font-semibold tracking-[-0.03em]">
            {t(`${S}.place`)}
          </p>
          <p className="text-ds-muted">{t(`${S}.hours`)}</p>
        </div>
        {DISHES.map(([dish, cents]) => (
          <p
            key={dish}
            className="border-ds-separator flex justify-between border-t py-3.5"
          >
            <span>{t(`${S}.${dish}`)}</span>
            <span className="font-semibold">{mxn(cents)}</span>
          </p>
        ))}
      </div>
    </div>
  );
}

/** Prepayments: what a customer pays, landing in the place's own account. */
export function Prepayment() {
  const t = useT();
  const paid = mxn(VOUCHERS.big.price_cents);
  return (
    <>
      <div className="bg-ds-page rounded-[28px] px-[22px] pt-[22px] pb-[26px] lg:rounded-[32px] lg:px-8 lg:pt-8 lg:pb-2">
        <div className="flex items-center gap-3 lg:gap-4">
          <Person
            letter="A"
            className="bg-ds-place-card-pink size-[52px] text-[20px] lg:size-16 lg:text-[24px]"
          />
          <div>
            <p className="text-[22px] leading-7 font-semibold">Ana</p>
            <p className="text-ds-muted leading-6">{t(`${S}.paid`)}</p>
          </div>
        </div>
        <p className="mt-10 mb-14 text-[min(60px,calc((100vw-84px)/4.85))] leading-none font-bold tracking-[-0.055em] lg:mt-16 lg:mb-[72px] lg:text-[clamp(56px,7.4vw,104px)]">
          {paid}
        </p>
      </div>
      <div className={cn(LAP, CAFE, "-mt-10")}>
        <span className={cn(TICK, "bg-ds-paper text-[#1d4a3a]")}>
          <Check className="size-[26px]" strokeWidth={2.6} />
        </span>
        <div className="min-w-0 flex-1">
          <p className={LAP_TITLE}>{t(`${S}.account`)}</p>
          <p className={cn(LAP_LINE, "text-ds-on-dark/80")}>
            {t(`${S}.received`)}
          </p>
        </div>
        <span className="hidden text-[22px] font-bold tracking-[-0.02em] lg:block">
          +{paid}
        </span>
      </div>
    </>
  );
}

/** An example of what Mesita would pay a place, in pesos cents. */
const CAPITAL_CENTS = 10_000_00;

/** Capital: a kitchen, and what Mesita pays for its food today. */
export function CapitalKitchen() {
  const t = useT();
  return (
    <div className="relative aspect-[0.86] overflow-hidden rounded-[28px] sm:aspect-[1.4] lg:aspect-[2] lg:rounded-[36px]">
      <Image
        src="/guest/pages/capital.webp"
        alt=""
        fill
        sizes="(min-width: 1280px) 1200px, (min-width: 640px) 100vw, 180vw"
        className="object-cover object-[74%_50%]"
      />
      <div
        className={cn(
          CAFE,
          "absolute inset-x-4 bottom-4 flex h-[168px] flex-col justify-between rounded-[22px] px-[22px] py-5 shadow-[0_24px_60px_rgba(0,0,0,0.45)] sm:right-auto sm:w-[400px] lg:bottom-8 lg:left-8 lg:h-[248px] lg:rounded-[28px] lg:px-[30px] lg:py-7",
        )}
      >
        <div className="flex items-center justify-between">
          <span className="h-[22px] w-[95px] bg-current [mask:url(/brand/wordmark-white.svg)_left/contain_no-repeat]" />
          <span className="text-ds-on-dark/80">{t(`${S}.today`)}</span>
        </div>
        <div>
          <p className="text-ds-on-dark/80 leading-6 lg:text-[18px]">
            {t(`${S}.foodDrinks`)}
          </p>
          <p className="text-[min(50px,calc((100vw-116px)/5.35))] leading-[1.1] font-bold tracking-[-0.05em] lg:text-[60px]">
            {mxn(CAPITAL_CENTS)}
          </p>
        </div>
      </div>
    </div>
  );
}
