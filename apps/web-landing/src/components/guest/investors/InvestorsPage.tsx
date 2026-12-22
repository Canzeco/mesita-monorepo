"use client";

import { Check } from "lucide-react";
import Link from "next/link";
import { useState, type FormEvent } from "react";
import { useT } from "@/i18n/useT";
import { EFError, invokeOpenEF } from "@/lib/api/_invoke";
import { pct } from "@/lib/credit-terms";
import { MESITA_FEE_BPS, usd } from "@/lib/platform-prices";
import { browserSupabase } from "@/lib/supabase/browser";
import { PhoneMesitaHeader } from "../BrandHeader";

// /investors, MESITA FOR INVESTORS (MESITA-7543, Pato 2026-12-20: "add a
// third section called for investors, but only visible on web"). The wide top
// bar links it after For Businesses; the phone's bottom bar leaves it out
// (nav-items.ts `wideOnly`), though the address opens on any screen.
//
// Thesis first, Resale first (MESITA-7670, Pato 2026-12-22). The page explains
// nothing ("la idea es que no expliques ahí"): on top the thesis in one line
// and a link to the whole of it. Under it, two halves. Left, the dark card
// (Pato: "i love the left black box"): How Mesita earns, four rows, each
// figure in a fixed column with its name and one line beside it. Mesita Resale
// leads ("lo más importante es el resale") and wears "Not built yet", because
// it is not in the product; then the one fee on every sale, Add a place and
// Premier. Right, the raise, said as coming ("we will soon raise", never "we
// are raising"), one line of who we are (MESITA-7569: Canzeco Inc, a pre-seed
// Delaware C-Corp), and the form, labels over the fields, sent to
// consumer-contact-send with `topic: "investor"` (one `investor` report on
// Admin › Reports). Get in touch is the page's one pink thing. The white runs
// to the window's edges; the content stays within 1312px, centred
// (MESITA-7568). A phone stacks it: thesis, card, form.

// The fee and the prices come from the price and fee twins
// (lib/platform-prices.ts, pinned to the server by platform-prices.test.ts),
// never typed into words. Resale has no twin: nothing on the server sets it
// yet, so its "2 for 1" is a word in the catalog, beside the badge.
const FEE = pct(MESITA_FEE_BPS.voucher);
const EARNS = [
  { key: "resale", figure: null, unbuilt: true },
  { key: "sale", figure: FEE, unbuilt: false },
  { key: "add", figure: usd("place_create_cents"), unbuilt: false },
  { key: "premier", figure: usd("premier_pro_cents"), unbuilt: false },
] as const;

const EYEBROW =
  "text-[13px] leading-[18px] font-semibold tracking-[0.05em] uppercase";
const LABEL =
  "flex flex-col gap-2 text-[13px] leading-[18px] font-semibold text-ds-muted";
const FIELD =
  "w-full rounded-ds-md border border-ds-border bg-ds-paper px-4 text-[17px] font-normal text-ds-ink outline-none focus-visible:border-ds-tint-text focus-visible:ring-2 focus-visible:ring-ds-tint-text/30";

const I = "guest.apps.investors";
const R = `${I}.raise`;

export function InvestorsPage() {
  const t = useT();
  return (
    <main
      className="guest-web bg-ds-paper text-ds-ink flex min-h-full flex-col pb-24 md:px-[max(2rem,calc((100%-1312px)/2))] md:pb-16"
      data-guest-investors
    >
      <PhoneMesitaHeader className="md:hidden" />

      {/* THE THESIS: one line, and the way to the whole of it. */}
      <header className="flex flex-col items-start gap-4 px-4 pt-8 md:px-0 md:pt-16">
        <p className={`${EYEBROW} text-ds-muted`}>{t(`${I}.thesis.eyebrow`)}</p>
        <h1 className="max-w-[900px] text-[34px] leading-[41px] font-bold tracking-[-0.4px] text-balance md:text-[56px] md:leading-[60px] md:tracking-[-1.5px]">
          {t(`${I}.thesis.line`)}
        </h1>
        <Link
          href="/investors/thesis"
          className="text-ds-tint-text hover:text-ds-pink-700 flex min-h-11 items-center text-[17px] leading-[22px] font-semibold"
          data-investors-thesis
        >
          {t(`${I}.essay.read`)} →
        </Link>
      </header>

      <div className="mt-6 flex flex-col gap-8 md:mt-10 md:grid md:grid-cols-2 md:items-start">
        {/* HOW MESITA EARNS: the dark card. */}
        <section className="rounded-ds-xl bg-ds-ink text-ds-on-dark mx-4 flex flex-col p-6 md:m-0 md:p-8">
          <h2 className={`${EYEBROW} text-ds-pink-200 mb-2`}>
            {t(`${I}.earns`)}
          </h2>
          <ul className="flex flex-col">
            {EARNS.map(({ key, figure, unbuilt }, i) => (
              <li
                key={key}
                className={`grid gap-x-5 gap-y-1 py-5 sm:grid-cols-[140px_minmax(0,1fr)] md:py-6 ${i ? "border-ds-paper/12 border-t" : ""}`}
              >
                <span className="text-[34px] leading-[41px] font-bold tracking-[-0.4px] tabular-nums">
                  {figure ?? t(`${I}.${key}.figure`)}
                </span>
                <span className="flex flex-col gap-1">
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
                  <span className="text-ds-on-dark/72 text-[15px] leading-5">
                    {t(`${I}.${key}.say`, { fee: FEE })}
                  </span>
                </span>
              </li>
            ))}
          </ul>
        </section>

        {/* THE RAISE: coming, and how to reach us. */}
        <div className="flex flex-col gap-6 px-4 md:px-0">
          <div>
            <h2 className="text-[28px] leading-[34px] font-bold tracking-[-0.3px] text-balance">
              {t(`${R}.title`)}
            </h2>
            <p className="text-ds-muted mt-2 text-[17px] leading-[22px]">
              {t(`${R}.line`)}
            </p>
          </div>
          <InvestorForm />
        </div>
      </div>
    </main>
  );
}

/** Name, email, fund and notes, filed as one `investor` report. */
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
        className="rounded-ds-lg bg-ds-fill flex items-center gap-4 p-5"
        role="status"
        data-investors-sent
      >
        <span className="bg-ds-tint text-ds-ink flex size-11 shrink-0 items-center justify-center rounded-full">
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
        <p role="alert" className="text-ds-danger text-[15px] font-semibold">
          {error}
        </p>
      ) : null}
      <div className="flex justify-end">
        <button
          type="submit"
          disabled={busy}
          className="bg-ds-tint text-ds-ink hover:bg-ds-pink-600 focus-visible:ring-ds-tint-text flex h-[50px] cursor-pointer items-center justify-center rounded-full px-8 text-[17px] font-semibold transition outline-none focus-visible:ring-2 focus-visible:ring-offset-2 disabled:opacity-60 max-sm:w-full"
          data-investors-send
        >
          {busy ? t(`${R}.sending`) : t(`${R}.send`)}
        </button>
      </div>
    </form>
  );
}
