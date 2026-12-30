import { ChevronDown } from "lucide-react";
import { useT } from "@/i18n/useT";
import { VOUCHERS, creditOf, mxn, pct } from "@/lib/credit-terms";
import { MESITA_FEE_BPS, usd } from "@/lib/platform-prices";
import { openContact } from "./shell/contact";

// THE QUESTIONS (MESITA-8123), at the foot of Products and of About
// (MESITA-8156; Pato, 2026-12-30: both pages have them "abajo"). Products
// answers whoever uses one, customers first, then places; About answers for
// the company. No question is on both. Each opens in place; all start
// closed. Every price and percent in an answer is a variable filled from the
// config twins here, never typed into the words.

const F = "guest.mesita.faq";

const QUESTIONS = {
  products: [
    "web",
    "account",
    "why",
    "bonus",
    "where",
    "expire",
    "gift",
    "refund",
    "cost",
    "gain",
    "start",
    "placeCost",
    "paid",
    "team",
    "owe",
  ],
  about: ["mesita", "earn", "capital", "close", "raise"],
} as const;

const NUMBERS = {
  small: mxn(VOUCHERS.small.price_cents),
  smallPct: pct(VOUCHERS.small.bonus_bps),
  medium: mxn(VOUCHERS.medium.price_cents),
  mediumPct: pct(VOUCHERS.medium.bonus_bps),
  big: mxn(VOUCHERS.big.price_cents),
  bigPct: pct(VOUCHERS.big.bonus_bps),
  bigTotal: mxn(creditOf(VOUCHERS.big)),
  create: usd("place_create_cents"),
  fee: pct(MESITA_FEE_BPS.voucher),
};

export function Faq({ of }: { of: keyof typeof QUESTIONS }) {
  const t = useT();
  return (
    <div className="border-ds-separator border-t">
      {QUESTIONS[of].map((q) => (
        <details key={q} className="border-ds-separator group border-b">
          <summary className="focus-visible:ring-ds-ink rounded-ds-xs flex cursor-pointer list-none items-center justify-between gap-4 py-4 text-[17px] leading-[22px] font-semibold outline-none focus-visible:ring-2 [&::-webkit-details-marker]:hidden">
            {t(`${F}.${q}.q`)}
            <ChevronDown
              aria-hidden
              className="text-ds-faint size-5 shrink-0 transition-transform group-open:rotate-180 motion-reduce:transition-none"
              strokeWidth={2.5}
            />
          </summary>
          <p className="text-ds-muted pr-8 pb-5 leading-[26px] text-pretty">
            {t(`${F}.${q}.a`, NUMBERS)}
            {q === "raise" ? (
              <>
                {" "}
                <button
                  type="button"
                  onClick={() => openContact("investor")}
                  className="text-ds-ink focus-visible:ring-ds-ink rounded-ds-xs cursor-pointer font-semibold underline underline-offset-[3px] outline-none focus-visible:ring-2"
                >
                  {t(`${F}.raise.link`)}
                </button>{" "}
                {t(`${F}.raise.after`)}
              </>
            ) : null}
          </p>
        </details>
      ))}
    </div>
  );
}
