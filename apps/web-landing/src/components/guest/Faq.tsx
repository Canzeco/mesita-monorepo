import { ChevronRight } from "lucide-react";
import { useT } from "@/i18n/useT";
import { VOUCHERS, mxn, pct } from "@/lib/credit-terms";
import { MESITA_FEE_BPS, usd } from "@/lib/platform-prices";

// THE QUESTIONS of For Consumers, For Businesses and For Investors
// (MESITA-8118; Pato: "más elaboradas ... pon más, y con más info"), in named
// groups, each opening in place. Every price and percent in an answer is a
// variable filled from the config twins here, never typed into the words.

type Page = "consumer" | "business" | "investors";
type Group = { key: string; questions: readonly string[] };

const FAQ: Record<Page, readonly Group[]> = {
  consumer: [
    { key: "credit", questions: ["why", "bonus", "where", "expire", "gift"] },
    { key: "money", questions: ["cost", "refund"] },
    { key: "apps", questions: ["which", "reserve", "account"] },
  ],
  business: [
    { key: "start", questions: ["why", "how", "cost", "team", "apps"] },
    { key: "money", questions: ["paid", "when", "owe", "refund", "capital"] },
  ],
  investors: [
    { key: "company", questions: ["mesita", "apps", "start"] },
    { key: "business", questions: ["earn", "money", "close"] },
    { key: "capital", questions: ["loan", "capital", "raise"] },
  ],
};

const total = (v: { price_cents: number; bonus_bps: number }) =>
  mxn(v.price_cents + (v.price_cents * v.bonus_bps) / 10_000);

const NUMBERS = {
  small: mxn(VOUCHERS.small.price_cents),
  smallPct: pct(VOUCHERS.small.bonus_bps),
  medium: mxn(VOUCHERS.medium.price_cents),
  mediumPct: pct(VOUCHERS.medium.bonus_bps),
  big: mxn(VOUCHERS.big.price_cents),
  bigPct: pct(VOUCHERS.big.bonus_bps),
  bigTotal: total(VOUCHERS.big),
  create: usd("place_create_cents"),
  fee: pct(MESITA_FEE_BPS.voucher),
};

export function Faq({ page }: { page: Page }) {
  const t = useT();
  const Q =
    page === "investors"
      ? "guest.apps.investors.faq"
      : `guest.apps.listing.faq.${page}`;
  return (
    <div className="flex flex-col gap-10">
      {FAQ[page].map((group) => (
        <div key={group.key}>
          <h3 className="text-ds-ink pb-3 text-[20px] leading-[26px] font-bold">
            {t(`${Q}.groups.${group.key}`)}
          </h3>
          <div className="border-ds-separator border-b">
            {group.questions.map((q) => (
              <details key={q} className="border-ds-separator group border-t">
                <summary className="flex cursor-pointer list-none items-center justify-between gap-4 py-5 text-[17px] leading-6 font-semibold [&::-webkit-details-marker]:hidden">
                  {t(`${Q}.${q}.q`)}
                  <ChevronRight
                    aria-hidden
                    className="size-5 shrink-0 transition-transform group-open:rotate-90"
                    strokeWidth={2.4}
                  />
                </summary>
                <p className="text-ds-muted pb-6 text-[17px] leading-[26px] text-pretty">
                  {t(`${Q}.${q}.a`, NUMBERS)}
                </p>
              </details>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}
