"use client";

import { Check, ChevronRight } from "lucide-react";
import Image from "next/image";
import { useState, type FormEvent } from "react";
import { useT } from "@/i18n/useT";
import { EFError, invokeOpenEF } from "@/lib/api/_invoke";
import { BID_BONUS, VOUCHERS, pct } from "@/lib/credit-terms";
import { MESITA_FEE_BPS, usd } from "@/lib/platform-prices";
import { browserSupabase } from "@/lib/supabase/browser";
import { PhoneMesitaHeader } from "../BrandHeader";
import { THESIS_PARTS, ThesisWords } from "./ThesisEssay";

// /investors, MESITA FOR INVESTORS (MESITA-7543, Pato 2026-12-20: "add a
// third section called for investors, but only visible on web"). The wide top
// bar links it after For Businesses; the phone's bottom bar leaves it out
// (nav-items.ts `wideOnly`), though the address opens on any screen.
//
// SEVEN SECTIONS, each on its own ground (MESITA-7794, Pato 2026-12-25:
// "divide each section with different background", "WE ARE SELLING"), laid
// out so no two neighbours look alike (MESITA-7797, board H of the canvas in
// designs/investors). Bands run to the window's edges; the content stays
// within 1312px, centred. The sides alternate down the page.
//   1. Hero, dark: the line and two buttons on the left (Get in Touch jumps
//      to the form, Read the Thesis to section 2); from 1024px the
//      photo of a full restaurant fills the right, up to the window's edge.
//      Below that the photo is a strip under the text.
//   2. Thesis, white: the photo of empty tables in its box beside the whole
//      thesis, version 7.0 (MESITA-8007, Pato 2026-12-25: "just write mini
//      thesis there for investors"; MESITA-8025): its title, a two-sentence
//      opening, then Why, How, What and The result, the same keys
//      /investors/thesis prints. The text is far taller than the photo, so
//      from 768px the photo starts at the top and stays in view beside it. No
//      button to a longer text, since there is none; the hero's thesis button
//      jumps here.
//   3. For restaurants, soft pink: heading left, four cards right (1280px up).
//   4. For consumers, grey: four rows under hairlines left, heading right.
//   5. Mission, wine: three panels, each leading to the next.
//   6. Revenue, light pink: the one row of four cards, the figure first.
//   7. Contact, the page's one Mesita-pink band: the raise, said as coming
//      ("we will soon raise", never "we are raising"; MESITA-7693), who we
//      are (MESITA-7569) and the form in a white box, sent to consumer-contact-send with
//      `topic: "investor"` (one `investor` report on Admin › Reports).
// The page sells: it no longer marks what is built or charged (Pato: "FUCK
// THE WHAT IS BUILD AND WHAT IS NOT PROVEN"). Headings are sentences, in
// sentence case; in English only buttons and row names are in title case.

// The fee, the prices and the five bonuses come from the price and fee twins
// (lib/platform-prices.ts and lib/credit-terms.ts, each pinned to the server
// by its test), never typed into words.
const FEE = pct(MESITA_FEE_BPS.voucher);
const BONUS = {
  small: pct(VOUCHERS.small.bonus_bps),
  medium: pct(VOUCHERS.medium.bonus_bps),
  big: pct(VOUCHERS.big.bonus_bps),
  bidSmall: pct(BID_BONUS.small_bonus_bps),
  bidBig: pct(BID_BONUS.big_bonus_bps),
};
const L = "guest.apps.listing";
const I = "guest.apps.investors";
const R = `${I}.raise`;
// Four products a side: the name is the app listing's `.title` (each listing key
// is an object; Rewards is this page's own string), the line is this page's. One word
// each. A place's four follow its one line, "Get discovered, get regulars, and get
// prepaid." (Pato, 2026-12-26, MESITA-8071): Rewards before Prepayments, Capital last.
const PLACE = [
  { key: "discovery", name: `${L}.discovery.title` },
  { key: "loyalty", name: `${I}.loyalty` },
  { key: "prepaid", name: `${L}.prepaid.title` },
  { key: "capital", name: `${L}.advance.title` },
] as const;
const GUEST = [
  { key: "discovery", name: `${L}.find.title` },
  { key: "prepaid", name: `${L}.save.title` },
  { key: "loyalty", name: `${I}.loyalty` },
  { key: "agent", name: `${L}.book.title` },
] as const;
const CHAPTERS = [
  { key: "c1", n: "I" },
  { key: "c2", n: "II" },
  { key: "c3", n: "III" },
] as const;
const EARNS = [
  { key: "spread", figure: null },
  { key: "sale", figure: FEE },
  { key: "add", figure: usd("place_create_cents") },
  { key: "premier", figure: usd("premier_pro_cents") },
] as const;

const EYEBROW =
  "text-[13px] leading-[18px] font-semibold tracking-[0.05em] uppercase";
const H2 =
  "text-[28px] leading-[34px] font-bold tracking-[-0.3px] text-balance md:text-[44px] md:leading-[50px] md:tracking-[-1.2px]";
const H3 = "text-[22px] leading-7 font-bold tracking-[-0.3px]";
// The heading beside a list (sections 3 and 4, 1280px up) is a step smaller.
const H2_SPLIT = "xl:text-[34px] xl:leading-[41px] xl:tracking-[-0.4px]";
// One band: its colour runs to the window's edges, its content does not. The
// hero uses the two halves apart (its photo touches the edge), so nothing here
// relies on one padding class beating another.
const BAND_X = "px-4 md:px-[max(2rem,calc((100%-1312px)/2))]";
const BAND_Y = "py-14 md:py-24";
const BAND = `${BAND_X} ${BAND_Y}`;
const BUTTON =
  "flex h-[50px] cursor-pointer items-center justify-center rounded-full px-7 text-[17px] font-semibold transition outline-none hover:opacity-90 focus-visible:ring-2 focus-visible:ring-offset-2";
const INK_BUTTON = `${BUTTON} bg-ds-ink text-ds-on-dark focus-visible:ring-ds-ink`;
const LABEL =
  "flex flex-col gap-2 text-[13px] leading-[18px] font-semibold text-ds-ink";
const FIELD =
  "w-full rounded-ds-md bg-ds-page px-4 text-[17px] font-normal text-ds-ink outline-none focus-visible:ring-2 focus-visible:ring-ds-ink";

export function InvestorsPage() {
  const t = useT();
  return (
    <div
      className="guest-web bg-ds-paper text-ds-ink flex min-h-full flex-col"
      data-guest-investors
    >
      <PhoneMesitaHeader />

      {/* 1. HERO, dark: the line and two buttons; the full restaurant fills
          the right from 1024px, up to the window's edge. The header carries
          the band's left padding only, so the photo needs no negative margin. */}
      <header className="bg-ds-ink text-ds-on-dark border-ds-paper/12 flex flex-col border-t lg:grid lg:min-h-[620px] lg:grid-cols-[54fr_46fr] lg:gap-x-12 lg:pl-[max(2rem,calc((100%-1312px)/2))] xl:grid-cols-[minmax(0,676px)_minmax(0,960px)] xl:justify-between">
        <div
          className={`${BAND_Y} flex max-w-[676px] flex-col items-start justify-center gap-6 px-4 md:gap-7 md:px-8 lg:px-0`}
        >
          <p className={`${EYEBROW} text-ds-pink-200`}>
            {t(`${I}.hero.eyebrow`)}
          </p>
          <h1 className="text-[34px] leading-[41px] font-bold tracking-[-0.4px] text-balance md:text-[44px] md:leading-[50px] md:tracking-[-1.2px] xl:text-[56px] xl:leading-[60px] xl:tracking-[-1.6px]">
            {t(`${I}.hero.title`)}
          </h1>
          <div className="mt-2 flex flex-wrap gap-3 max-sm:w-full max-sm:flex-col">
            <a
              href="#contact"
              className={`${BUTTON} bg-ds-tint text-ds-on-tint focus-visible:ring-ds-tint focus-visible:ring-offset-ds-ink`}
              data-investors-contact
            >
              {t(`${I}.hero.contact`)}
            </a>
            <a
              href="#thesis"
              className={`${BUTTON} bg-ds-paper/14 text-ds-on-dark focus-visible:ring-ds-paper focus-visible:ring-offset-ds-ink`}
              data-investors-thesis
            >
              {t(`${I}.hero.thesis`)}
            </a>
          </div>
        </div>
        <div className="bg-ds-ink relative aspect-[16/10] w-full overflow-hidden lg:aspect-auto lg:h-full">
          <Image
            src="/guest/investors-full-tables.webp"
            alt={t(`${I}.hero.photo`)}
            fill
            priority
            sizes="(min-width: 1024px) 46vw, 100vw"
            className="object-cover object-center"
          />
          <div
            aria-hidden
            className="from-ds-ink absolute inset-y-0 left-0 hidden w-1/5 bg-linear-to-r to-transparent lg:block"
          />
        </div>
      </header>

      {/* 2. THESIS, white: the empty room beside the whole thesis: its title,
          its opening and its four parts. */}
      <section
        id="thesis"
        className={`${BAND} flex scroll-mt-16 flex-col gap-8 md:grid md:grid-cols-[6fr_5fr] md:items-start md:gap-[72px]`}
      >
        <div className="rounded-ds-xl bg-ds-fill-strong relative order-2 aspect-[3/2] w-full overflow-hidden md:sticky md:top-24 md:order-none">
          <Image
            src="/guest/investors-empty-tables.webp"
            alt={t(`${I}.thesis.photo`)}
            fill
            sizes="(min-width: 768px) 50vw, 100vw"
            className="object-cover object-center"
          />
        </div>
        <div className="flex flex-col items-start gap-5">
          <p className={`${EYEBROW} text-ds-muted`}>
            {t(`${I}.thesis.eyebrow`)}
          </p>
          <h2 className={H2}>{t(`${I}.thesis.title`)}</h2>
          <p
            className="text-[17px] leading-[26px] font-semibold"
            data-thesis-lede
          >
            {t(`${I}.thesis.lede`)}
          </p>
          {THESIS_PARTS.map(({ part, paragraphs }) => (
            <div
              key={part}
              className="flex flex-col gap-3"
              data-thesis-part={part}
            >
              <h3 className="text-[17px] leading-[26px] font-bold">
                {t(`${I}.thesis.${part}.title`)}
              </h3>
              {paragraphs.map((p) => (
                <p key={p} className="text-ds-muted text-[17px] leading-[26px]">
                  <ThesisWords
                    at={`${part}.${p}`}
                    text={t(`${I}.thesis.${part}.${p}`)}
                  />
                </p>
              ))}
            </div>
          ))}
        </div>
      </section>

      {/* 3. FOR RESTAURANTS, soft pink: the heading beside four cards. */}
      <section
        className={`${BAND} bg-ds-pink-50 flex flex-col gap-8 md:gap-14 xl:grid xl:grid-cols-[5fr_7fr] xl:items-start xl:gap-[72px]`}
        data-investors-side="places"
      >
        <div className="flex flex-col gap-3 md:gap-5">
          <p className={`${EYEBROW} text-ds-pink-700`}>
            {t(`${I}.places.eyebrow`)}
          </p>
          <h2 className={`${H2} ${H2_SPLIT}`}>{t(`${I}.places.title`)}</h2>
        </div>
        <ul className="grid gap-4 sm:grid-cols-2 md:gap-6">
          {PLACE.map(({ key, name }) => (
            <li
              key={key}
              className="rounded-ds-xl bg-ds-paper flex flex-col gap-3 p-7 xl:p-8"
            >
              <h3 className={H3}>{t(name)}</h3>
              <p className="text-ds-muted text-[17px] leading-[26px]">
                {t(`${I}.places.${key}`, BONUS)}
              </p>
            </li>
          ))}
        </ul>
      </section>

      {/* 4. FOR CONSUMERS, grey: the mirror, and rows instead of cards, so the
          two sides do not read as one template. The heading stays first in
          the markup and moves right from 1280px. */}
      <section
        className={`${BAND} bg-ds-page flex flex-col gap-8 md:gap-14 xl:grid xl:grid-cols-[7fr_5fr] xl:items-start xl:gap-[72px]`}
        data-investors-side="guests"
      >
        <div className="flex flex-col gap-3 md:gap-5 xl:order-2">
          <p className={`${EYEBROW} text-ds-muted`}>
            {t(`${I}.guests.eyebrow`)}
          </p>
          <h2 className={`${H2} ${H2_SPLIT}`}>{t(`${I}.guests.title`)}</h2>
        </div>
        <ul className="flex flex-col">
          {GUEST.map(({ key, name }) => (
            <li
              key={key}
              className="border-ds-border flex flex-col gap-2 border-t py-6 last:border-b sm:flex-row sm:gap-8"
            >
              <h3 className={`${H3} sm:w-60 sm:shrink-0`}>{t(name)}</h3>
              <p className="text-ds-muted max-w-[640px] text-[17px] leading-[26px]">
                {t(`${I}.guests.${key}`, BONUS)}
              </p>
            </li>
          ))}
        </ul>
      </section>

      {/* 5. MISSION, wine: three panels, each leading to the next. Three
          across only from 1024px: narrower, a panel cannot hold its name. */}
      <section
        className={`${BAND} bg-ds-pink-950 text-ds-on-dark flex flex-col gap-8 md:gap-14`}
      >
        <div className="flex flex-col gap-3 md:gap-5">
          <p className={`${EYEBROW} text-ds-pink-200`}>
            {t(`${I}.mission.eyebrow`)}
          </p>
          <h2 className={H2}>{t(`${I}.mission.title`)}</h2>
          <p className="text-ds-on-dark/78 max-w-[760px] text-[17px] leading-[26px] md:text-[20px] md:leading-[30px]">
            {t(`${I}.mission.line`)}
          </p>
        </div>
        <ol className="flex flex-col gap-10 lg:grid lg:grid-cols-3 lg:gap-16">
          {CHAPTERS.map(({ key, n }, i) => (
            <li
              key={key}
              className="bg-ds-paper/8 rounded-ds-xl relative flex flex-col gap-3 p-8"
            >
              <span className={`${EYEBROW} text-ds-pink-200`}>
                {t(`${I}.mission.chapter`, { n })}
              </span>
              <h3 className={H3}>{t(`${I}.mission.${key}.name`)}</h3>
              <p className="text-ds-on-dark/78 text-[17px] leading-[26px]">
                {t(`${I}.mission.${key}.say`)}
              </p>
              {i < CHAPTERS.length - 1 && (
                <ChevronRight
                  aria-hidden
                  className="text-ds-pink-200 absolute -bottom-8 left-1/2 size-6 -translate-x-1/2 rotate-90 lg:top-1/2 lg:-right-11 lg:bottom-auto lg:left-auto lg:translate-x-0 lg:-translate-y-1/2 lg:rotate-0"
                />
              )}
            </li>
          ))}
        </ol>
      </section>

      {/* 6. REVENUE, light pink: four cards, the figure first. */}
      <section
        className={`${BAND} bg-ds-pink-100 flex flex-col gap-8 md:gap-14`}
      >
        <div className="flex flex-col gap-3 md:gap-5">
          <p className={`${EYEBROW} text-ds-pink-700`}>
            {t(`${I}.revenue.eyebrow`)}
          </p>
          <h2 className={H2}>{t(`${I}.revenue.title`)}</h2>
        </div>
        <ul className="grid gap-4 sm:grid-cols-2 md:gap-6 xl:grid-cols-4">
          {EARNS.map(({ key, figure }) => (
            <li
              key={key}
              className="rounded-ds-xl bg-ds-paper flex flex-col gap-3 p-6 md:p-7"
            >
              <span className="text-ds-tint-text mb-1 flex items-end text-[34px] leading-[41px] font-bold tracking-[-0.4px] tabular-nums sm:min-h-[82px]">
                {figure ?? t(`${I}.revenue.${key}.figure`)}
              </span>
              <h3 className={H3}>{t(`${I}.revenue.${key}.name`)}</h3>
              <p className="text-ds-muted text-[17px] leading-[26px]">
                {t(`${I}.revenue.${key}.say`)}
              </p>
            </li>
          ))}
        </ul>
      </section>

      {/* 7. CONTACT, the page's one Mesita-pink band: the raise beside the
          form, which is a white box on the pink (Pato: "box inside box, must
          look like a form"). Every word on the pink is ink. */}
      <section
        id="contact"
        className={`${BAND} bg-ds-tint flex scroll-mt-16 flex-col gap-8 md:grid md:grid-cols-2 md:items-center md:gap-[72px]`}
      >
        <div className="flex flex-col items-start gap-4 md:gap-5">
          <p className={EYEBROW}>{t(`${R}.eyebrow`)}</p>
          <h2 className="text-[34px] leading-[41px] font-bold tracking-[-0.4px] text-balance md:text-[56px] md:leading-[60px] md:tracking-[-1.6px]">
            {t(`${R}.title`)}
          </h2>
          <p className="text-[17px] leading-6 md:text-[20px] md:leading-[30px]">
            {t(`${R}.line`)}
          </p>
        </div>
        <div className="rounded-ds-xl bg-ds-paper flex flex-col gap-5 p-6 shadow-[0_24px_60px_rgb(71_7_31/0.28)] md:p-9">
          <h3 className={H3}>{t(`${R}.formTitle`)}</h3>
          <InvestorForm />
        </div>
      </section>
    </div>
  );
}

/** Name, email, fund and notes, filed as one `investor` report. It sits in
 *  the white box on the pink band: grey fields, ink labels, an ink button. The fund is
 *  optional; the notes are not, because a report keeps its note. */
function InvestorForm() {
  const t = useT();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [firm, setFirm] = useState("");
  const [notes, setNotes] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sentTo, setSentTo] = useState<string | null>(null);

  const send = async (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    const to = email.trim();
    if (!name.trim()) return setError(t(`${R}.needName`));
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to))
      return setError(t("guest.contact.badEmail"));
    if (!notes.trim()) return setError(t("guest.contact.empty"));
    setError(null);
    setBusy(true);
    try {
      await invokeOpenEF(browserSupabase(), "consumer-contact-send", {
        topic: "investor",
        name: name.trim(),
        email: to,
        firm: firm.trim(),
        message: notes.trim(),
      });
      setSentTo(to);
    } catch (err) {
      const code = err instanceof EFError ? err.code : null;
      setError(
        code === "email"
          ? t("guest.contact.badEmail")
          : code === "message"
            ? t("guest.contact.empty")
            : code === "limit"
              ? t("guest.contact.limit")
              : t("guest.contact.failed"),
      );
    } finally {
      setBusy(false);
    }
  };

  if (sentTo) {
    return (
      <div
        className="rounded-ds-lg bg-ds-page flex items-center gap-4 p-5"
        role="status"
        data-investors-sent
      >
        <span className="bg-ds-ink text-ds-on-dark flex size-11 shrink-0 items-center justify-center rounded-full">
          <Check aria-hidden className="size-6" strokeWidth={2.5} />
        </span>
        <div className="min-w-0">
          <p className="text-[17px] leading-[22px] font-semibold">
            {t(`${R}.sent`)}
          </p>
          <p className="text-ds-muted text-[15px] leading-5 break-words">
            {t(`${R}.sentLine`, { email: sentTo })}
          </p>
        </div>
      </div>
    );
  }

  return (
    <form
      onSubmit={send}
      noValidate
      className="flex flex-col gap-4"
      data-investors-form
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <label className={LABEL}>
          {t(`${R}.name`)}
          <input
            className={`${FIELD} h-[52px]`}
            value={name}
            onChange={(e) => setName(e.target.value)}
            autoComplete="name"
            maxLength={120}
            required
          />
        </label>
        <label className={LABEL}>
          {t(`${R}.email`)}
          <input
            className={`${FIELD} h-[52px]`}
            type="email"
            inputMode="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            autoComplete="email"
            maxLength={254}
            required
          />
        </label>
        <label className={`${LABEL} sm:col-span-2`}>
          {t(`${R}.firm`)}
          <input
            className={`${FIELD} h-[52px]`}
            value={firm}
            onChange={(e) => setFirm(e.target.value)}
            autoComplete="off"
            maxLength={120}
          />
        </label>
      </div>
      <label className={LABEL}>
        {t(`${R}.notes`)}
        <textarea
          className={`${FIELD} min-h-[116px] resize-none py-3.5 leading-[22px]`}
          rows={4}
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          maxLength={850}
          required
        />
      </label>
      {error ? (
        <p
          role="alert"
          className="rounded-ds-md bg-ds-status-red text-ds-status-red-ink px-4 py-3 text-[15px] font-semibold"
        >
          {error}
        </p>
      ) : null}
      <div className="flex">
        <button
          type="submit"
          disabled={busy}
          className={`${INK_BUTTON} w-full disabled:opacity-60`}
          data-investors-send
        >
          {busy ? t(`${R}.sending`) : t(`${R}.send`)}
        </button>
      </div>
    </form>
  );
}
