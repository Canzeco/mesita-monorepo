"use client";

import { Check, ChevronRight } from "lucide-react";
import Image from "next/image";
import { useState, type FormEvent } from "react";
import { useT } from "@/i18n/useT";
import { EFError, invokeOpenEF } from "@/lib/api/_invoke";
import { browserSupabase } from "@/lib/supabase/browser";
import { PhoneMesitaHeader } from "../BrandHeader";
import {
  STRATEGY_PARTS,
  THESIS_PARTS,
  THESIS_VALUES,
  ThesisWords,
} from "./ThesisEssay";

// /investors, FOR INVESTORS (MESITA-7543; cut to five bands in MESITA-8104,
// Pato by voice, 2026-12-28: the button to get in touch, the two theses and
// frequently asked questions, "eso es todo"). Bands run to the window's
// edges; the content stays within 1312px, centred.
//   1. Hero, dark: the line and two buttons on the left; from 1024px the
//      photo of a full restaurant fills the right, up to the window's edge.
//      Below that the photo is a strip under the text.
//   2. First thesis, white, and 3. Second thesis, grey: each whole, the same
//      keys /investors/thesis prints. From 1024px the title stays in view on
//      the left while the text scrolls on the right. No photo.
//   4. Questions, light pink: each opens in place.
//   5. Contact, the page's one Mesita-pink band: the raise, said as coming
//      ("we will soon raise", never "we are raising"; MESITA-7693), who we
//      are (MESITA-7569) and the form in a white box, sent to
//      consumer-contact-send with `topic: "investor"` (one `investor` report
//      on Admin › Reports).
// Every width holds the same words. Headings are sentences, in sentence
// case; in English only buttons are in title case.

const I = "guest.apps.investors";
const R = `${I}.raise`;
const QUESTIONS = [
  "mesita",
  "money",
  "loan",
  "capital",
  "apps",
  "raise",
] as const;

const EYEBROW =
  "text-[13px] leading-[18px] font-semibold tracking-[0.05em] uppercase";
const H2 =
  "text-[28px] leading-[34px] font-bold tracking-[-0.3px] text-balance md:text-[44px] md:leading-[50px] md:tracking-[-1.2px]";
const H3 = "text-[22px] leading-7 font-bold tracking-[-0.3px]";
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

      {/* 2 and 3. THE TWO THESES, whole. */}
      <ThesisBand id="thesis" parts={THESIS_PARTS} ground="" />
      <ThesisBand id="strategy" parts={STRATEGY_PARTS} ground="bg-ds-page" />

      {/* 4. QUESTIONS, light pink: the heading beside the list. */}
      <section
        id="questions"
        className={`${BAND} bg-ds-pink-50 flex scroll-mt-16 flex-col gap-8 lg:grid lg:grid-cols-[5fr_7fr] lg:items-start lg:gap-[72px]`}
        data-investors-questions
      >
        <h2 className={H2}>{t(`${I}.faq.title`)}</h2>
        <div className="border-ds-border border-b">
          {QUESTIONS.map((q) => (
            <details key={q} className="border-ds-border group border-t">
              <summary className="flex cursor-pointer list-none items-center justify-between gap-4 py-5 text-[17px] leading-6 font-semibold [&::-webkit-details-marker]:hidden">
                {t(`${I}.faq.${q}.q`)}
                <ChevronRight
                  aria-hidden
                  className="size-5 shrink-0 transition-transform group-open:rotate-90"
                  strokeWidth={2.4}
                />
              </summary>
              <p className="text-ds-muted pb-6 text-[17px] leading-[26px] text-pretty">
                {t(`${I}.faq.${q}.a`)}
              </p>
            </details>
          ))}
        </div>
      </section>

      {/* 5. CONTACT, the page's one Mesita-pink band: the raise beside the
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

/** One thesis, whole: the title on the left, in view while the text scrolls
 *  (1024px up; on top below that), its opening and its parts on the right. */
function ThesisBand({
  id,
  parts,
  ground,
}: {
  id: "thesis" | "strategy";
  parts: typeof THESIS_PARTS;
  ground: string;
}) {
  const t = useT();
  return (
    <section
      id={id}
      className={`${BAND} ${ground} flex scroll-mt-16 flex-col gap-6 lg:grid lg:grid-cols-[5fr_7fr] lg:items-start lg:gap-[72px]`}
      data-thesis={id}
    >
      <div className="flex flex-col gap-3 md:gap-5 lg:sticky lg:top-24">
        <p className={`${EYEBROW} text-ds-muted`}>
          {t(`${I}.essay.${id === "thesis" ? "first" : "second"}`)}
        </p>
        <h2 className={H2}>{t(`${I}.${id}.title`)}</h2>
      </div>
      <div className="flex max-w-[720px] flex-col gap-8">
        <p
          className="text-[19px] leading-[29px] font-semibold text-pretty"
          data-thesis-lede
        >
          {t(`${I}.${id}.lede`)}
        </p>
        {parts.map(({ part, titled, paragraphs }) => (
          <div
            key={part}
            className="flex flex-col gap-4"
            data-thesis-part={part}
          >
            {titled ? (
              <h3 className={H3}>{t(`${I}.${id}.${part}.title`)}</h3>
            ) : null}
            {paragraphs.map((p) => (
              <p
                key={p}
                className="text-ds-muted text-[17px] leading-[26px] text-pretty"
              >
                <ThesisWords
                  at={`${id}.${part}.${p}`}
                  text={t(`${I}.${id}.${part}.${p}`, THESIS_VALUES)}
                />
              </p>
            ))}
          </div>
        ))}
      </div>
    </section>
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
