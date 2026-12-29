import { ChevronDown } from "lucide-react";
import { useT } from "@/i18n/useT";
import { VOUCHERS, creditOf, mxn, pct } from "@/lib/credit-terms";
import { MESITA_FEE_BPS, usd } from "@/lib/platform-prices";
import { H3 } from "./pitch/look";
import { openContact } from "./shell/contact";

// THE QUESTIONS of For Consumers, For Businesses and For Investors
// (MESITA-8118; Pato: "más elaboradas ... pon más, y con más info"), in named
// groups, each opening in place; the first is open (MESITA-8114). Every price and percent in an answer is a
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

export function Faq({ page }: { page: Page }) {
  const t = useT();
  const Q =
    page === "investors"
      ? "guest.apps.investors.faq"
      : `guest.apps.listing.faq.${page}`;
  // On /investors/questions the page's title is the h1; elsewhere the groups
  // sit under the section's h2.
  const Heading = page === "investors" ? "h2" : "h3";
  return (
    <div className="flex flex-col gap-11 lg:gap-14">
      {FAQ[page].map((group, g) => (
        <div key={group.key}>
          <Heading className={H3}>{t(`${Q}.groups.${group.key}`)}</Heading>
          <div className="border-ds-separator mt-3 border-t">
            {group.questions.map((q, i) => (
              <details
                key={q}
                open={g === 0 && i === 0}
                className="border-ds-separator group border-b"
              >
                <summary className="focus-visible:ring-ds-ink rounded-ds-xs flex cursor-pointer list-none items-start justify-between gap-6 py-[18px] text-[18px] leading-[26px] font-semibold tracking-[-0.01em] outline-none focus-visible:ring-2 lg:py-5 lg:pr-2 lg:text-[19px] lg:leading-7 [&::-webkit-details-marker]:hidden">
                  {t(`${Q}.${q}.q`)}
                  <ChevronDown
                    aria-hidden
                    className="text-ds-muted mt-[3px] size-5 shrink-0 transition-transform group-open:rotate-180 motion-reduce:transition-none lg:mt-1"
                    strokeWidth={2.4}
                  />
                </summary>
                <p className="text-ds-muted pr-4 pb-[26px] text-pretty lg:pr-12">
                  {t(`${Q}.${q}.a`, NUMBERS)}
                  {q === "raise" ? (
                    <>
                      {" "}
                      <button
                        type="button"
                        onClick={openContact}
                        className="text-ds-ink focus-visible:ring-ds-ink rounded-ds-xs cursor-pointer font-semibold underline underline-offset-[3px] outline-none focus-visible:ring-2"
                      >
                        {t(`${Q}.raise.link`)}
                      </button>{" "}
                      {t(`${Q}.raise.after`)}
                    </>
                  ) : null}
                </p>
              </details>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}
