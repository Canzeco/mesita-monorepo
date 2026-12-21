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
// Design A (MESITA-7566, Pato: "far cleaner", "Build A"), in the Mesita design
// system's sizes (34 / 17 / 15 / 13) and colours. Left, the dark card (Pato:
// "i love the left black box"): How Mesita earns, four streams, each figure
// in a fixed column with its name and one line beside it. Right: one muted
// eyebrow (Pre-seed · Delaware C-Corp), the title, one line, a link to the
// thesis (Pato: "don't even explain this here", only the link), and the form, labels over the fields, sent to
// consumer-contact-send with `topic: "investor"` (one `investor` report on
// Admin › Reports). Send is the page's one pink thing. The white runs to the window's edges; the
// two halves stay within 1312px, centred (MESITA-7568). A phone stacks them.

// The figures come from the price and fee twins (lib/platform-prices.ts,
// pinned to the server by platform-prices.test.ts), never typed into words.
const EARNS = [
  { key: "fee", figure: pct(MESITA_FEE_BPS.voucher), soon: false },
  { key: "bids", figure: pct(MESITA_FEE_BPS.bid), soon: true },
  { key: "add", figure: usd("place_create_cents"), soon: false },
  { key: "premier", figure: usd("premier_pro_cents"), soon: false },
] as const;

const EYEBROW = "text-[13px] leading-[18px] font-semibold tracking-[0.05em] text-[#5d5d5d] uppercase";
const LABEL = "flex flex-col gap-2 text-[13px] leading-[18px] font-semibold text-[#5d5d5d]";
const FIELD =
  "w-full rounded-xl border border-[#dbdbdb] bg-white px-4 text-[17px] font-normal text-[#1a0708] outline-none focus-visible:border-[#e10069] focus-visible:ring-2 focus-visible:ring-[#e10069]/30";

const I = "guest.apps.investors";
const R = `${I}.raise`;

export function InvestorsPage() {
  const t = useT();
  return (
    <main
      className="guest-web flex min-h-full flex-col bg-white pb-24 text-[#1a0708] md:grid md:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] md:gap-8 md:px-[max(2rem,calc((100%-1312px)/2))] md:py-8 lg:min-h-[calc(100dvh-4rem)]"
      data-guest-investors
    >
      <PhoneMesitaHeader className="md:hidden" />

      {/* HOW MESITA EARNS: the dark card. */}
      <section className="mx-4 mt-4 flex flex-col justify-center rounded-[22px] bg-[#1a0708] p-6 text-white md:m-0 md:p-10">
        <h2 className="mb-2 text-[13px] leading-[18px] font-semibold tracking-[0.05em] text-[#ffccd6] uppercase">
          {t(`${I}.earns`)}
        </h2>
        <ul className="flex flex-col">
          {EARNS.map(({ key, figure, soon }, i) => (
            <li
              key={key}
              className={`grid gap-x-5 gap-y-1 py-5 sm:grid-cols-[140px_minmax(0,1fr)] md:py-6 ${i ? "border-t border-white/12" : ""}`}
            >
              <span className="text-[34px] leading-[41px] font-bold tracking-[-0.4px] tabular-nums">{figure}</span>
              <span className="flex flex-col gap-1">
                <span className="text-[17px] leading-[22px] font-semibold">
                  {t(`${I}.${key}.name`)}
                  {soon ? (
                    <span className="ml-2 inline-block h-5 rounded-full bg-[#47071f] px-2 align-[2px] text-[12px] leading-5 font-semibold text-[#ffccd6]">
                      {t(`${I}.bids.soon`)}
                    </span>
                  ) : null}
                </span>
                <span className="text-[15px] leading-5 text-white/72">{t(`${I}.${key}.say`)}</span>
              </span>
            </li>
          ))}
        </ul>
      </section>

      <div className="flex flex-col gap-8 px-4 pt-8 md:justify-center md:p-0 md:py-2">
        <div>
          <p className={`${EYEBROW} mb-2`}>
            {t(`${R}.preSeed`)} · {t(`${R}.delaware`)}
          </p>
          <h1 className="text-[34px] leading-[41px] font-bold tracking-[-0.4px] text-balance">{t(`${R}.title`)}</h1>
          <p className="mt-2 text-[17px] leading-[22px] text-[#5d5d5d]">{t(`${R}.line`)}</p>
          <Link
            href="/investors/thesis"
            className="mt-4 inline-block text-[17px] leading-[22px] font-semibold text-[#e10069] hover:text-[#bb0056]"
            data-investors-thesis
          >
            {t(`${I}.essay.read`)} →
          </Link>
        </div>
        <InvestorForm />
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
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to)) return setError(t("guest.contact.badEmail"));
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
      <div className="flex items-center gap-4 rounded-[16px] bg-[#f2f2f2] p-5" role="status" data-investors-sent>
        <span className="flex size-11 shrink-0 items-center justify-center rounded-full bg-[#fb2b7b] text-[#1a0708]">
          <Check aria-hidden className="size-6" strokeWidth={2.5} />
        </span>
        <div className="min-w-0">
          <p className="text-[17px] leading-[22px] font-semibold">{t(`${R}.sent`)}</p>
          <p className="text-[15px] leading-5 break-words text-[#5d5d5d]">{t(`${R}.sentLine`, { email: sentTo })}</p>
        </div>
      </div>
    );
  }

  return (
    <form onSubmit={send} noValidate className="flex flex-col gap-4" data-investors-form>
      <div className="grid gap-3 sm:grid-cols-3">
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
        <label className={LABEL}>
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
        <p role="alert" className="text-[15px] font-semibold text-[#b3131f]">
          {error}
        </p>
      ) : null}
      <div className="flex justify-end">
        <button
          type="submit"
          disabled={busy}
          className="flex h-[50px] cursor-pointer items-center justify-center rounded-full bg-[#fb2b7b] px-8 text-[17px] font-semibold text-[#1a0708] transition outline-none hover:bg-[#e10069] focus-visible:ring-2 focus-visible:ring-[#e10069] focus-visible:ring-offset-2 disabled:opacity-60 max-sm:w-full"
          data-investors-send
        >
          {busy ? t(`${R}.sending`) : t(`${R}.send`)}
        </button>
      </div>
    </form>
  );
}
