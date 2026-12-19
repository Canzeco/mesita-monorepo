import type { Faq } from "@/components/admin-ui";
import { formatCount, formatShortDate, money } from "@/lib/format";
import type { MoneyFxRow, MoneyStatus } from "./money-rules";

// Pricing's FAQs (MESITA-5232). Everything the page used to explain beside a
// box is here, and so is what nobody edits on it: the read-only Switches card
// and the exchange rate (Pato, 2026-12-18, MESITA-7449: "what are those
// switches … that must go to FAQs"). Those answers print the server's values,
// so they cannot go stale; a value that did not load leaves its sentence out.
export function pricingFaqs(read: { status: MoneyStatus | null; fx: MoneyFxRow[] | null } | null): readonly Faq[] {
  const status = read?.status ?? null;
  const rates = (read?.fx ?? []).flatMap((r) => (r.rate === null ? [] : [r]));
  const limits = status?.guest_credit_limit ?? [];
  return [
    {
      q: "What is a voucher?",
      a: (
        <p>
          Credit a guest buys for one place, with a bonus on top: they pay the price and get the price plus the bonus.
          They can spend what they paid right away; the bonus lands 3 hours later. The place pays the bonus in food, at
          menu prices.
        </p>
      ),
    },
    {
      q: "Who decides which vouchers a place sells?",
      a: (
        <p>
          The prices and bonuses are the same at every place and are set here. Each place only switches each voucher on
          or off.
        </p>
      ),
    },
    {
      q: "When does a new price apply?",
      a: (
        <p>
          From the next purchase, everywhere. A purchase already started, and a voucher already bought, keep their own
          price.
        </p>
      ),
    },
    {
      q: "Who pays to add a place, and for Premier?",
      a: (
        <p>
          A guest pays to add a new place to Mesita. Premier is one year for one place, paid once; it never renews by
          itself. Both are in US dollars, the same in every country. Saving either one also makes its price in Stripe;
          until the add price exists there, adding a place may be refused.
        </p>
      ),
    },
    {
      q: "What does Pause buying do?",
      a: (
        <p>
          On, no voucher can be bought at any place and vouchers leave every list. Credit already bought still pays
          bills.
        </p>
      ),
    },
    {
      q: "What do Apple Pay and Google Pay do?",
      a: <p>Checkout offers each one where the guest&apos;s device has it. With both off there is no express pay.</p>,
    },
    {
      q: "What is the pay window?",
      a: (
        <p>
          How long a guest has to finish paying for a voucher, from the tap that opens the purchase. After it the
          payment is cancelled and the place gets its room back. A purchase already open keeps the minutes it started
          with.
        </p>
      ),
    },
    {
      q: "What are the guest and waiter graces?",
      a: (
        <p>
          While a bill is being paid, how long Pay Bill waits for a guest or a waiter who went silent before the ticket
          ends. They have nothing to do with the pay window.
        </p>
      ),
    },
    {
      q: "What limits how much credit a place can sell?",
      a: (
        <p>
          Its balance limit: the most prepaid balance its guests may hold at once. Places ask for one and Mesita
          approves it on Revisions › Approvals. A voucher buy that would pass it is refused.
        </p>
      ),
    },
    ...(status
      ? [
          {
            q: "Is Mesita charging its fee?",
            a: (
              <p>
                {status.collect_fee
                  ? "Yes. Mesita takes its fee from each sale."
                  : "No, not now. Every charge goes to the place whole."}{" "}
                It is switched in code, not here.
              </p>
            ),
          },
          {
            q: "How much can one guest buy?",
            a: (
              <p>
                Up to {formatCount(status.basket_max)} vouchers in one payment.
                {limits.length > 0
                  ? ` At one place they can hold up to ${limits.map((l) => money(l.cents, l.currency)).join(" · ")}: ten Big vouchers with their bonus, at today's price.`
                  : ""}
              </p>
            ),
          },
          {
            q: "Can guests gift credit?",
            a: (
              <p>
                {status.gifts_live
                  ? `Yes, ${status.gift_wait_days === 0 ? "right after buying it" : `${formatCount(status.gift_wait_days)} days after buying it`}.`
                  : "No, Gift Credits is off."}{" "}
                It is switched in code, not here.
              </p>
            ),
          },
          ...(status.bid_interest === null
            ? []
            : [
                {
                  q: "How many guests are waiting for Bids?",
                  a: (
                    <p>
                      {formatCount(status.bid_interest)}. They pressed &ldquo;Tell me when it&rsquo;s ready&rdquo; on the
                      phone.
                    </p>
                  ),
                },
              ]),
        ]
      : []),
    {
      q: "Which exchange rate does Mesita use?",
      a: (
        <p>
          The European Central Bank&apos;s newest one; nobody can edit it. A balance limit is converted at the rate of
          the day it goes live.
          {rates.length > 0
            ? ` US$1 is ${rates.map((r) => `${r.rate} ${r.quote} (${formatShortDate(`${r.rate_date}T12:00:00Z`)})`).join(" · ")}.`
            : ""}
        </p>
      ),
    },
  ];
}
