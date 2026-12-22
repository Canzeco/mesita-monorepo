"use client";

import { Check, Compass, Phone, Tag } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { useState, type FormEvent } from "react";
import { useT } from "@/i18n/useT";
import { EFError, invokeOpenEF } from "@/lib/api/_invoke";
import { VOUCHERS, mxn, pct } from "@/lib/credit-terms";
import { MESITA_FEE_BPS, usd } from "@/lib/platform-prices";
import { browserSupabase } from "@/lib/supabase/browser";
import { PhoneMesitaHeader } from "../BrandHeader";

// /investors, MESITA FOR INVESTORS (MESITA-7543, Pato 2026-12-20: "add a
// third section called for investors, but only visible on web"). The wide top
// bar links it after For Businesses; the phone's bottom bar leaves it out
// (nav-items.ts `wideOnly`), though the address opens on any screen.
//
// SIX MODULES, top to bottom (MESITA-7681, Pato 2026-12-22: "dale más
// modularidad a la página", "un poco más de contexto de Mesita", and the form
// in a box of its own colour, "como alguna caja rosa"). Bands run to the
// window's edges, white and grey in turn; the content stays within 1312px,
// centred (MESITA-7568).
//   1. The thesis: the one slogan of the page, one sentence that says what
//      happens, and two buttons, Read the thesis and Get in touch (which
//      jumps to the form, so nobody scrolls to find it). It is the pink
//      band (Pato, 2026-12-22, MESITA-7692: "estás usando el rosa hasta
//      abajo, igual y lo puedes usar arriba"), every word on it ink.
//   2. Why empty tables: a photo of a dining room with every table set and
//      empty, beside the cost argument, on grey. The photo is this page's
//      own, never one another page already shows (Pato, MESITA-7682).
//   3. What Mesita does: three cards, named as the app listing names them.
//   4. How a prepayment works: four steps, on grey.
//   5. How Mesita earns: the dark card (Pato: "i love the left black box"),
//      four rows. Mesita Resale leads ("lo más importante es el resale") and
//      wears "Not built yet", because it is not in the product.
//   6. The raise, said as coming ("we will soon raise", never "we are
//      raising"), one line of who we are (MESITA-7569: Canzeco Inc, a pre-seed
//      Delaware C-Corp), and the form, sent to consumer-contact-send with
//      `topic: "investor"` (one `investor` report on Admin › Reports).
// The thesis band is the page's one pink thing, so every button is ink, the
// send button too, and the form's box is grey. The words are precise, never marketing (MESITA-7680): the
// thesis line is the only slogan.

// The fee, the prices and the two vouchers come from the price and fee twins
// (lib/platform-prices.ts and lib/credit-terms.ts, each pinned to the server
// by its test), never typed into words. Resale has no twin: nothing on the
// server sets it yet, so its "2 for 1" is a word in the catalog, beside the
// badge.
const FEE = pct(MESITA_FEE_BPS.voucher);
const SMALL = pct(VOUCHERS.small.bonus_bps);
const BIG = pct(VOUCHERS.big.bonus_bps);
const EARNS = [
  { key: "resale", figure: null, unbuilt: true },
  { key: "sale", figure: FEE, unbuilt: false },
  { key: "add", figure: usd("place_create_cents"), unbuilt: false },
  { key: "premier", figure: usd("premier_pro_cents"), unbuilt: false },
] as const;
// The three products, with the names and marks of the app listing.
const DOES = [
  { key: "discovery", title: "find", Icon: Compass },
  { key: "prepaid", title: "save", Icon: Tag },
  { key: "agent", title: "book", Icon: Phone },
] as const;
const STEPS = ["s1", "s2", "s3", "s4"] as const;

const EYEBROW =
  "text-[13px] leading-[18px] font-semibold tracking-[0.05em] uppercase";
const H2 =
  "text-[28px] leading-[34px] font-bold tracking-[-0.3px] text-balance md:text-[34px] md:leading-[41px] md:tracking-[-0.4px]";
// One band: its colour runs to the window's edges, its content does not.
const BAND =
  "px-4 py-12 md:px-[max(2rem,calc((100%-1312px)/2))] md:py-[72px]";
const INK_BUTTON =
  "bg-ds-ink text-ds-on-dark focus-visible:ring-ds-ink flex h-[50px] cursor-pointer items-center justify-center rounded-full px-7 text-[17px] font-semibold transition outline-none hover:opacity-90 focus-visible:ring-2 focus-visible:ring-offset-2";
const LABEL =
  "flex flex-col gap-2 text-[13px] leading-[18px] font-semibold text-ds-ink";
const FIELD =
  "w-full rounded-ds-md bg-ds-paper px-4 text-[17px] font-normal text-ds-ink outline-none focus-visible:ring-2 focus-visible:ring-ds-ink";

const I = "guest.apps.investors";
const R = `${I}.raise`;
const L = "guest.apps.listing";

export function InvestorsPage() {
  const t = useT();
  return (
    <main
      className="guest-web bg-ds-paper text-ds-ink flex min-h-full flex-col pb-24 md:pb-0"
      data-guest-investors
    >
      <PhoneMesitaHeader className="md:hidden" />

      {/* 1. THE THESIS, the page's one pink band: the line, what happens,
          and the two ways on. Every word on it is ink. */}
      <header
        className={`${BAND} bg-ds-tint flex flex-col items-start gap-4 md:gap-5`}
      >
        <p className={EYEBROW}>{t(`${I}.thesis.eyebrow`)}</p>
        <h1 className="max-w-[900px] text-[34px] leading-[41px] font-bold tracking-[-0.4px] text-balance md:text-[56px] md:leading-[60px] md:tracking-[-1.5px]">
          {t(`${I}.thesis.line`)}
        </h1>
        <p className="max-w-[760px] text-[17px] leading-6 md:text-[20px] md:leading-7">
          {t(`${I}.thesis.say`)}
        </p>
        <div className="flex flex-wrap gap-3 pt-2 max-sm:w-full max-sm:flex-col">
          <Link
            href="/investors/thesis"
            className={INK_BUTTON}
            data-investors-thesis
          >
            {t(`${I}.thesis.read`)}
          </Link>
          <a
            href="#contact"
            className="border-ds-ink text-ds-ink hover:bg-ds-ink/10 focus-visible:ring-ds-ink flex h-[50px] items-center justify-center rounded-full border px-7 text-[17px] font-semibold transition outline-none focus-visible:ring-2 focus-visible:ring-offset-2"
            data-investors-contact
          >
            {t(`${R}.send`)}
          </a>
        </div>
      </header>

      {/* 2. WHY EMPTY TABLES: the photo beside the cost argument. */}
      <section
        className={`${BAND} bg-ds-fill flex flex-col gap-8 md:grid md:grid-cols-[5fr_6fr] md:items-center md:gap-16`}
      >
        <div className="rounded-ds-xl relative aspect-[5/3] w-full overflow-hidden">
          <Image
            src="/guest/investors-empty-tables.webp"
            alt={t(`${I}.why.photo`)}
            fill
            sizes="(min-width: 768px) 45vw, 100vw"
            className="object-cover object-center"
          />
        </div>
        <div className="flex flex-col gap-4">
          <p className={`${EYEBROW} text-ds-muted`}>{t(`${I}.why.eyebrow`)}</p>
          <h2 className={H2}>{t(`${I}.why.title`)}</h2>
          <p className="text-[17px] leading-[26px]">{t(`${I}.why.p1`)}</p>
          <p className="text-[17px] leading-[26px]">{t(`${I}.why.p2`)}</p>
        </div>
      </section>

      {/* 3. WHAT MESITA DOES: three products, three cards. */}
      <section className={`${BAND} flex flex-col gap-8`}>
        <div className="flex flex-col gap-2">
          <p className={`${EYEBROW} text-ds-muted`}>{t(`${I}.does.eyebrow`)}</p>
          <h2 className={H2}>{t(`${I}.does.title`)}</h2>
        </div>
        <ul className="grid gap-4 md:grid-cols-3 md:gap-6">
          {DOES.map(({ key, title, Icon }) => (
            <li
              key={key}
              className="rounded-ds-xl border-ds-border flex flex-col gap-3 border p-6 md:p-7"
            >
              <span className="rounded-ds-md bg-ds-fill flex size-12 items-center justify-center">
                <Icon aria-hidden className="size-6" strokeWidth={2} />
              </span>
              <h3 className="mt-2 text-[22px] leading-7 font-bold tracking-[-0.3px]">
                {t(`${L}.${title}.title`)}
              </h3>
              <p className="text-ds-muted text-[17px] leading-6">
                {t(`${I}.does.${key}`, { small: SMALL, big: BIG })}
              </p>
            </li>
          ))}
        </ul>
      </section>

      {/* 4. HOW A PREPAYMENT WORKS: four steps. */}
      <section className={`${BAND} bg-ds-fill flex flex-col gap-8`}>
        <div className="flex flex-col gap-2">
          <p className={`${EYEBROW} text-ds-muted`}>
            {t(`${I}.steps.eyebrow`)}
          </p>
          <h2 className={H2}>{t(`${I}.steps.title`)}</h2>
        </div>
        <ol className="grid gap-8 sm:grid-cols-2 md:gap-6 lg:grid-cols-4">
          {STEPS.map((key, i) => (
            <li
              key={key}
              className="border-ds-ink flex flex-col gap-2 border-t-2 pt-5"
            >
              <span className={`${EYEBROW} text-ds-muted`}>
                {t(`${I}.steps.step`, { n: i + 1 })}
              </span>
              <h3 className="text-[20px] leading-[25px] font-bold tracking-[-0.2px]">
                {t(`${I}.steps.${key}.name`)}
              </h3>
              <p className="text-ds-muted text-[15px] leading-[21px]">
                {t(`${I}.steps.${key}.say`, {
                  smallPrice: mxn(VOUCHERS.small.price_cents),
                  smallBonus: SMALL,
                  bigPrice: mxn(VOUCHERS.big.price_cents),
                  bigBonus: BIG,
                })}
              </p>
            </li>
          ))}
        </ol>
      </section>

      {/* 5. HOW MESITA EARNS: the dark card. */}
      <div className={BAND}>
        <section className="rounded-ds-xl bg-ds-ink text-ds-on-dark flex flex-col p-6 md:p-10">
          <h2 className={`${EYEBROW} text-ds-pink-200 mb-2`}>
            {t(`${I}.earns`)}
          </h2>
          <ul className="flex flex-col">
            {EARNS.map(({ key, figure, unbuilt }, i) => (
              <li
                key={key}
                className={`grid gap-x-8 gap-y-1 py-5 sm:grid-cols-[200px_minmax(0,1fr)] md:py-6 ${i ? "border-ds-paper/12 border-t" : ""}`}
              >
                <span className="text-[34px] leading-[41px] font-bold tracking-[-0.4px] tabular-nums">
                  {figure ?? t(`${I}.${key}.figure`)}
                </span>
                <span className="flex max-w-[760px] flex-col gap-1">
                  <span className="flex flex-wrap items-center gap-2">
                    <span className="text-[17px] leading-[22px] font-semibold">
                      {t(`${I}.${key}.name`)}
                    </span>
                    {unbuilt ? (
                      <span
                        className="bg-ds-paper/12 text-ds-on-dark/72 flex h-6 items-center rounded-full px-2 text-[13px] leading-[18px] font-semibold"
                        data-investors-unbuilt
                      >
                        {t(`${I}.${key}.badge`)}
                      </span>
                    ) : null}
                  </span>
                  <span className="text-ds-on-dark/72 text-[15px] leading-5 md:text-[17px] md:leading-6">
                    {t(`${I}.${key}.say`, { fee: FEE })}
                  </span>
                </span>
              </li>
            ))}
          </ul>
        </section>
      </div>

      {/* 6. THE RAISE: coming, and the form, in a grey box. */}
      <div
        id="contact"
        className={`${BAND} scroll-mt-4 pt-0 md:pt-0 md:pb-24`}
      >
        <section className="rounded-ds-xl bg-ds-fill text-ds-ink flex flex-col gap-8 p-6 md:grid md:grid-cols-[5fr_6fr] md:items-start md:gap-14 md:p-12">
          <div className="flex flex-col gap-3">
            <h2 className={H2}>{t(`${R}.title`)}</h2>
            <p className="text-[17px] leading-6">{t(`${R}.line`)}</p>
          </div>
          <InvestorForm />
        </section>
      </div>
    </main>
  );
}

/** Name, email, fund and notes, filed as one `investor` report. It sits on
 *  the grey box: white fields, ink labels, an ink button. */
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
        className="rounded-ds-lg bg-ds-paper flex items-center gap-4 p-5"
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
            className={`${FIELD} h-12`}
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
            className={`${FIELD} h-12`}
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
            className={`${FIELD} h-12`}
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
          className={`${FIELD} min-h-[90px] resize-none py-3 leading-[22px]`}
          rows={3}
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          maxLength={850}
          required
        />
      </label>
      {error ? (
        <p
          role="alert"
          className="rounded-ds-md bg-ds-paper text-ds-danger px-4 py-3 text-[15px] font-semibold"
        >
          {error}
        </p>
      ) : null}
      <div className="flex justify-end">
        <button
          type="submit"
          disabled={busy}
          className={`${INK_BUTTON} disabled:opacity-60 max-sm:w-full`}
          data-investors-send
        >
          {busy ? t(`${R}.sending`) : t(`${R}.send`)}
        </button>
      </div>
    </form>
  );
}
