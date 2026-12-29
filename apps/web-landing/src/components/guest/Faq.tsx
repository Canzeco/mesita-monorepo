import { ChevronDown } from "lucide-react";
import { useT } from "@/i18n/useT";
import { VOUCHERS, creditOf, mxn, pct } from "@/lib/credit-terms";
import { MESITA_FEE_BPS, usd } from "@/lib/platform-prices";
import { openContact } from "./shell/contact";

// THE QUESTIONS of the Mesita page (MESITA-8123; Pato: "una sola lista ...
// 20 preguntas ... muy largas"): customers' first, then a place's, then
// Mesita's own. Each opens in place and the first one is open. Every price
// and percent in an answer is a variable filled from the config twins here,
// never typed into the words.

const F = "guest.mesita.faq";

const QUESTIONS = [
  "mesita",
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
  "close",
  "capital",
  "earn",
  "raise",
] as const;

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

export function Faq() {
  const t = useT();
  return (
    <div className="border-ds-separator border-t">
      {QUESTIONS.map((q, i) => (
        <details
          key={q}
          open={i === 0}
          className="border-ds-separator group border-b"
        >
          <summary className="focus-visible:ring-ds-ink rounded-ds-xs flex cursor-pointer list-none items-start justify-between gap-6 py-[18px] text-[18px] leading-[26px] font-semibold tracking-[-0.01em] outline-none focus-visible:ring-2 lg:py-5 lg:pr-2 lg:text-[19px] lg:leading-7 [&::-webkit-details-marker]:hidden">
            {t(`${F}.${q}.q`)}
            <ChevronDown
              aria-hidden
              className="text-ds-muted mt-[3px] size-5 shrink-0 transition-transform group-open:rotate-180 motion-reduce:transition-none lg:mt-1"
              strokeWidth={2.4}
            />
          </summary>
          <p className="text-ds-muted pr-4 pb-[26px] text-pretty lg:pr-12">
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
