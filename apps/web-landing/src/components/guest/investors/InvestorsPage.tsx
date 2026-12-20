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
// Left, the dark plum card (Pato: "i love the left black box"): how Mesita
// earns, four streams, each its figure, its name and one plain sentence
// (MESITA-7547: "a bit clearer explanation for each of the four revenue
// streams"). Right (MESITA-7547: "we are raising … not overexplaining but
// contact data, and send to Revisions in the admin page, not direct email"):
// two facts (pre-seed, Delaware C-Corp), "We're raising our seed round.", one
// line, and a form, name, email, firm and notes, sent to
// consumer-contact-send with `topic: "investor"`, which files one report,
// category `investor`, on Admin › Reports (Investors). Between the line and
// the form, Our thesis: Discovery and Pricing, the two core value
// propositions, dynamic pricing being why Prepaid Discounts exist. In a window
// at least 1280 by 760 the page is the window under the top bar and never
// scrolls (MESITA-7549, 7551); anything smaller scrolls, so the form is never cut.

// The figures come from the price and fee twins (lib/platform-prices.ts,
// pinned to the server by platform-prices.test.ts), never typed into words.
const EARNS = [
  { key: "fee", figure: pct(MESITA_FEE_BPS.voucher) },
  { key: "bids", figure: pct(MESITA_FEE_BPS.bid) },
  { key: "add", figure: usd("place_create_cents") },
  { key: "premier", figure: usd("premier_pro_cents") },
] as const;

const FIELD =
  "w-full rounded-xl border border-[#dcdcd8] bg-white px-4 text-base text-[#171717] outline-none placeholder:text-[#8a8a8a] focus-visible:border-[#ff5c97] focus-visible:ring-2 focus-visible:ring-[#ff5c97]/30";

const R = "guest.apps.investors.raise";
const T = "guest.apps.investors.thesis";

export function InvestorsPage() {
  const t = useT();
  return (
    <main
      className="guest-web flex min-h-full flex-col bg-white pb-24 text-[#141414] md:grid md:grid-cols-[minmax(0,0.8fr)_minmax(0,1fr)] md:gap-8 md:p-6 md:pb-24 lg:min-h-[calc(100dvh-4rem)] lg:gap-12 xl:[@media(min-height:760px)]:h-[calc(100dvh-4rem)] xl:[@media(min-height:760px)]:overflow-hidden lg:p-8 lg:pb-8 lg:pr-14 xl:gap-16 xl:pr-[72px]"
      data-guest-investors
    >
      <PhoneMesitaHeader className="md:hidden" />

      {/* HOW MESITA EARNS: the photo's place, a dark plum card. */}
      <section className="mx-4 mt-4 flex flex-col justify-center rounded-[26px] bg-[#191116] px-6 py-7 text-white md:m-0 md:rounded-[28px] md:px-10 md:py-10 lg:min-h-0 lg:px-12 lg:py-8">
        <p className="text-[13px] font-semibold tracking-[0.08em] text-[#ff9dc0] uppercase md:text-sm">
          {t("guest.apps.investors.earns")}
        </p>
        <ul className="mt-4 flex flex-col md:mt-6">
          {EARNS.map(({ key, figure }, i) => (
            <li
              key={key}
              className={`flex flex-col gap-1.5 py-4 md:py-5 lg:py-4 lg:[@media(max-height:820px)]:py-3 ${i ? "border-t border-[#3a2a33]" : ""}`}
            >
              <span className="flex items-baseline gap-3">
                <span className="text-[30px] leading-none font-extrabold tracking-[-0.04em] md:text-[40px] xl:text-[46px] lg:[@media(max-height:820px)]:text-[36px]">
                  {figure}
                </span>
                <span className="text-[16px] leading-5 font-bold text-[#ff9dc0] md:text-[19px]">
                  {t(`guest.apps.investors.${key}.name`)}
                </span>
              </span>
              <span className="text-[14px] leading-[1.45] text-[#bfb3ba] md:text-[15.5px] xl:text-[16.5px]">
                {t(`guest.apps.investors.${key}.say`)}
              </span>
            </li>
          ))}
        </ul>
      </section>

      <div className="flex flex-col gap-5 px-5 pt-7 md:justify-center md:gap-6 md:p-0 lg:min-h-0 lg:gap-4 lg:[@media(max-height:820px)]:gap-3">
        <div className="flex flex-wrap gap-2">
          {(["preSeed", "delaware"] as const).map((k) => (
            <span
              key={k}
              className="flex h-8 items-center rounded-full bg-[#fde4ee] px-3.5 text-[13.5px] font-semibold text-[#191116] md:h-9 md:text-[15px] lg:[@media(max-height:820px)]:h-7 lg:[@media(max-height:820px)]:text-[13.5px]"
            >
              {t(`${R}.${k}`)}
            </span>
          ))}
        </div>
        <h1 className="text-[34px] leading-[1.02] font-bold tracking-[-0.04em] text-balance text-[#191116] md:text-[44px] lg:text-[44px] xl:text-[52px] lg:[@media(max-height:940px)]:text-[42px] lg:[@media(max-height:820px)]:text-[36px]">
          {t(`${R}.title`)}
        </h1>
        <p className="max-w-[560px] text-[16px] leading-[1.45] text-pretty text-[#3a3238] md:text-[17px] lg:[@media(max-height:820px)]:text-[15.5px]">{t(`${R}.line`)}</p>
        <Thesis />
        <InvestorForm />
      </div>

    </main>
  );
}

/** OUR THESIS, VISION, WHY NOW (MESITA-7547, 7550, Pato: "Discovery and Pricing, the two core value
 *  propositions, everything else is secondary"; "dynamic pricing one of the
 *  core of why prepaid discount"), in the right column so the page fits one
 *  screen (MESITA-7549: "this should not be scrollable"). */
function Thesis() {
  const t = useT();
  const row = "grid gap-1 border-t border-[#e6e3e7] py-3 sm:grid-cols-[92px_minmax(0,1fr)] sm:gap-4 lg:[@media(max-height:820px)]:py-2";
  const label = "pt-0.5 text-[12px] font-semibold tracking-[0.08em] text-[#6b6068] uppercase";
  const say = "text-[14px] leading-[1.45] text-pretty text-[#3a3238] md:text-[14.5px] lg:[@media(max-height:820px)]:text-[13.5px] lg:[@media(max-height:820px)]:leading-[1.4]";
  return (
    <section className="border-b border-[#e6e3e7]" data-investors-thesis>
      {/* MESITA-7551, Pato: "Use the E + A + C mix": the category claim over
          the belief, then today's two products, then the vision in three acts. */}
      <div className={row}>
        <p className={label}>{t(`${T}.label`)}</p>
        <div>
          <p className="text-[15px] leading-snug font-bold text-[#191116] md:text-[16px]">{t(`${T}.intro`)}</p>
          <p className={`${say} mt-1`}>
            {t(`${T}.belief`)}{" "}
            <Link href="/investors/thesis" className="font-semibold whitespace-nowrap text-[#191116] underline underline-offset-2 hover:text-[#ff5c97]">
              {t("guest.apps.investors.essay.read")}
            </Link>
          </p>
        </div>
      </div>
      <div className={row}>
        <p className={label}>{t(`${T}.today`)}</p>
        <div className="grid gap-2 sm:grid-cols-2 sm:gap-5">
          {(["discovery", "pricing"] as const).map((k, i) => (
            <p key={k} className={say}>
              <span className="font-bold text-[#191116]">
                <span className="text-[#ff5c97]">0{i + 1}</span> {t(`${T}.${k}.name`)}.
              </span>{" "}
              {t(`${T}.${k}.say`)}
            </p>
          ))}
        </div>
      </div>
      {(["vision", "whyNow"] as const).map((k) => (
        <div key={k} className={row}>
          <p className={label}>{t(`${T}.${k}.name`)}</p>
          <p className={say}>{t(`${T}.${k}.say`)}</p>
        </div>
      ))}
    </section>
  );
}

/** Name, email, firm and notes, filed as one `investor` report. */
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
      <div className="flex items-center gap-4 rounded-2xl bg-[#f6f3f5] p-5" role="status" data-investors-sent>
        <span className="flex size-11 shrink-0 items-center justify-center rounded-full bg-[#ff5c97] text-[#191116]">
          <Check aria-hidden className="size-6" strokeWidth={2.8} />
        </span>
        <div className="min-w-0">
          <p className="text-[18px] leading-6 font-bold">{t(`${R}.sent`)}</p>
          <p className="text-[15px] leading-[21px] break-words text-[#5c5c5c]">{t(`${R}.sentLine`, { email: sentTo })}</p>
        </div>
      </div>
    );
  }

  return (
    <form onSubmit={send} noValidate className="flex max-w-[720px] flex-col gap-3" data-investors-form>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <input
          className={`${FIELD} h-12`}
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder={t(`${R}.name`)}
          aria-label={t(`${R}.name`)}
          autoComplete="name"
          maxLength={120}
          required
        />
        <input
          className={`${FIELD} h-12`}
          type="email"
          inputMode="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          placeholder={t(`${R}.email`)}
          aria-label={t(`${R}.email`)}
          autoComplete="email"
          maxLength={254}
          required
        />
        <input
          className={`${FIELD} h-12`}
          value={firm}
          onChange={(e) => setFirm(e.target.value)}
          placeholder={t(`${R}.firm`)}
          aria-label={t(`${R}.firm`)}
          autoComplete="off"
          maxLength={120}
        />
      </div>
      {error ? (
        <p role="alert" className="text-[14px] font-semibold text-[#b3131f]">
          {error}
        </p>
      ) : null}
      <div className="flex flex-col gap-3 lg:flex-row lg:items-end">
        <textarea
          className={`${FIELD} min-h-[112px] resize-none py-3 lg:min-h-[72px] lg:flex-1 lg:[@media(max-height:820px)]:min-h-[56px] lg:[@media(max-height:820px)]:py-2 leading-[22px]`}
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          placeholder={t(`${R}.notes`)}
          aria-label={t(`${R}.notes`)}
          maxLength={850}
          required
        />
        <button
          type="submit"
          disabled={busy}
          className="flex h-12 cursor-pointer items-center justify-center self-start rounded-full bg-[#191116] px-9 lg:shrink-0 lg:self-end text-base font-bold text-white transition outline-none hover:opacity-90 focus-visible:ring-2 focus-visible:ring-[#141414] focus-visible:ring-offset-2 disabled:opacity-60 max-sm:w-full max-sm:self-stretch md:h-[50px] md:text-lg"
          data-investors-send
        >
          {busy ? t(`${R}.sending`) : t(`${R}.send`)}
        </button>
      </div>
    </form>
  );
}
