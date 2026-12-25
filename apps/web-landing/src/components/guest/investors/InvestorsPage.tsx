"use client";

import { Check } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { useState, type FormEvent } from "react";
import { useT } from "@/i18n/useT";
import { EFError, invokeOpenEF } from "@/lib/api/_invoke";
import { BID_BONUS, VOUCHERS, pct } from "@/lib/credit-terms";
import { MESITA_FEE_BPS, usd } from "@/lib/platform-prices";
import { browserSupabase } from "@/lib/supabase/browser";
import { PhoneMesitaHeader } from "../BrandHeader";

// /investors, MESITA FOR INVESTORS (MESITA-7543, Pato 2026-12-20: "add a
// third section called for investors, but only visible on web"). The wide top
// bar links it after For Businesses; the phone's bottom bar leaves it out
// (nav-items.ts `wideOnly`), though the address opens on any screen.
//
// SEVEN SECTIONS, each on its own ground (MESITA-7794, Pato 2026-12-25, from
// board G of the canvas in designs/investors: "divide each section with
// different background", "WE ARE SELLING"). Bands run to the window's edges;
// the content stays within 1312px, centred.
//   1. Hero, dark: the line without "app" and nothing under it, two buttons,
//      and a photo of a full restaurant (this page's own).
//   2. Thesis, white: the photo of empty tables, "Empty Tables Become Cash
//      and Customers.", the cost argument, and a second way to the essay
//      (Pato: "Thesis two buttons, two sections, even if redundant").
//   3. For restaurants, soft pink: one line and four cards.
//   4. For consumers, grey: one line and four cards.
//   5. Mission, wine: three chapters, Discovery, Presales, Capital.
//   6. Revenue, light pink: four cards, the figure first.
//   7. Contact, the page's one Mesita-pink band: the raise, said as coming
//      ("we will soon raise", never "we are raising"; MESITA-7693), who we
//      are (MESITA-7569) and the form in a white box, sent to consumer-contact-send with
//      `topic: "investor"` (one `investor` report on Admin › Reports).
// The page sells: it no longer marks what is built or charged (Pato: "FUCK
// THE WHAT IS BUILD AND WHAT IS NOT PROVEN"). Headings are sentences, in
// sentence case; in English only buttons and row names are in title case.

// The fee, the prices and the four bonuses come from the price and fee twins
// (lib/platform-prices.ts and lib/credit-terms.ts, each pinned to the server
// by its test), never typed into words.
const FEE = pct(MESITA_FEE_BPS.voucher);
const BONUS = {
  small: pct(VOUCHERS.small.bonus_bps),
  big: pct(VOUCHERS.big.bonus_bps),
  bidSmall: pct(BID_BONUS.small_bonus_bps),
  bidBig: pct(BID_BONUS.big_bonus_bps),
};
const L = "guest.apps.listing";
const I = "guest.apps.investors";
const R = `${I}.raise`;
// Four products a side: the name is the app listing's `.title` (each listing key
// is an object; Loyalty Cards is this page's own string), the line is this page's.
const PLACE = [
  { key: "discovery", name: `${L}.discovery.title` },
  { key: "loyalty", name: `${I}.loyalty` },
  { key: "prepaid", name: `${L}.prepaid.title` },
  { key: "capital", name: `${L}.advance.title` },
] as const;
const GUEST = [
  { key: "discovery", name: `${L}.find.title` },
  { key: "loyalty", name: `${I}.loyalty` },
  { key: "prepaid", name: `${L}.save.title` },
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
// One band: its colour runs to the window's edges, its content does not.
const BAND = "px-4 py-14 md:px-[max(2rem,calc((100%-1312px)/2))] md:py-[120px]";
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
    <main
      className="guest-web bg-ds-paper text-ds-ink flex min-h-full flex-col pb-24 md:pb-0"
      data-guest-investors
    >
      <PhoneMesitaHeader className="md:hidden" />

      {/* 1. HERO, dark: the line, two buttons, a full restaurant. */}
      <header
        className={`${BAND} bg-ds-ink text-ds-on-dark border-ds-paper/12 flex flex-col gap-10 border-t md:grid md:grid-cols-[6fr_5fr] md:items-center md:gap-[72px]`}
      >
        <div className="flex flex-col items-start gap-6 md:gap-7">
          <p className={`${EYEBROW} text-ds-pink-200`}>
            {t(`${I}.hero.eyebrow`)}
          </p>
          <h1 className="text-[34px] leading-[41px] font-bold tracking-[-0.4px] text-balance md:text-[60px] md:leading-[64px] md:tracking-[-2px]">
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
            <Link
              href="/investors/thesis"
              className={`${BUTTON} bg-ds-paper/14 text-ds-on-dark focus-visible:ring-ds-paper focus-visible:ring-offset-ds-ink`}
              data-investors-thesis
            >
              {t(`${I}.hero.thesis`)}
            </Link>
          </div>
        </div>
        <div className="rounded-ds-xl bg-ds-pink-950 relative aspect-[4/3] w-full overflow-hidden">
          <Image
            src="/guest/investors-full-tables.webp"
            alt={t(`${I}.hero.photo`)}
            fill
            priority
            sizes="(min-width: 768px) 42vw, 100vw"
            className="object-cover object-center"
          />
        </div>
      </header>

      {/* 2. THESIS, white: the empty room beside the line and the reason. */}
      <section
        className={`${BAND} flex flex-col gap-8 md:grid md:grid-cols-[6fr_5fr] md:items-center md:gap-[72px]`}
      >
        <div className="rounded-ds-xl bg-ds-fill-strong relative aspect-[3/2] w-full overflow-hidden">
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
          <p className="text-ds-muted text-[17px] leading-[26px] md:text-[20px] md:leading-[30px]">
            {t(`${I}.thesis.p1`)}
          </p>
          <p className="text-ds-muted text-[17px] leading-[26px] md:text-[20px] md:leading-[30px]">
            {t(`${I}.thesis.p2`)}
          </p>
          <Link
            href="/investors/thesis"
            className={`${INK_BUTTON} mt-2 max-sm:w-full`}
            data-investors-thesis-full
          >
            {t(`${I}.thesis.readFull`)}
          </Link>
        </div>
      </section>

      {/* 3. FOR RESTAURANTS, soft pink. 4. FOR CONSUMERS, grey. */}
      {(
        [
          ["places", PLACE, "bg-ds-pink-50", "text-ds-pink-700"],
          ["guests", GUEST, "bg-ds-page", "text-ds-muted"],
        ] as const
      ).map(([side, rows, ground, label]) => (
        <section
          key={side}
          className={`${BAND} ${ground} flex flex-col gap-8 md:gap-14`}
          data-investors-side={side}
        >
          <div className="flex flex-col gap-3 md:gap-5">
            <p className={`${EYEBROW} ${label}`}>{t(`${I}.${side}.eyebrow`)}</p>
            <h2 className={H2}>{t(`${I}.${side}.title`)}</h2>
          </div>
          <ul className="grid gap-4 sm:grid-cols-2 md:gap-6 lg:grid-cols-4">
            {rows.map(({ key, name }) => (
              <li
                key={key}
                className="rounded-ds-xl bg-ds-paper flex flex-col gap-3 p-6 md:p-7"
              >
                <h3 className={H3}>{t(name)}</h3>
                <p className="text-ds-muted text-[17px] leading-6">
                  {t(`${I}.${side}.${key}`, BONUS)}
                </p>
              </li>
            ))}
          </ul>
        </section>
      ))}

      {/* 5. MISSION, wine: three chapters. */}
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
        <ol className="grid gap-8 md:grid-cols-3 md:gap-12">
          {CHAPTERS.map(({ key, n }) => (
            <li
              key={key}
              className="border-ds-paper/35 flex flex-col gap-3 border-t pt-5"
            >
              <span className="text-ds-pink-200 text-[17px] leading-[22px] font-semibold">
                {t(`${I}.mission.chapter`, { n })}
              </span>
              <h3 className={H3}>{t(`${I}.mission.${key}.name`)}</h3>
              <p className="text-ds-on-dark/78 text-[17px] leading-6">
                {t(`${I}.mission.${key}.say`)}
              </p>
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
        <ul className="grid gap-4 sm:grid-cols-2 md:gap-6 lg:grid-cols-4">
          {EARNS.map(({ key, figure }) => (
            <li
              key={key}
              className="rounded-ds-xl bg-ds-paper flex flex-col gap-3 p-6 md:p-7"
            >
              <span className="text-ds-tint-text mb-3 text-[34px] leading-[41px] font-bold tracking-[-0.4px] tabular-nums md:mb-5 md:text-[44px] md:leading-[50px] md:tracking-[-1.2px]">
                {figure ?? t(`${I}.revenue.${key}.figure`)}
              </span>
              <h3 className={H3}>{t(`${I}.revenue.${key}.name`)}</h3>
              <p className="text-ds-muted text-[17px] leading-6">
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
    </main>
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
