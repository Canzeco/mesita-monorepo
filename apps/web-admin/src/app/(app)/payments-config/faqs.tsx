import type { Faq } from "@/components/admin-ui";

// Offers' FAQs (MESITA-5232).
export const OFFERS_FAQS: readonly Faq[] = [
  {
    q: "What is a voucher?",
    a: (
      <p>
        Credit a guest buys for one place, with a bonus on top. The guest can spend what they paid right away;
        the bonus lands 3 hours later. The bonus is paid in food, at menu prices.
      </p>
    ),
  },
  {
    q: "Who decides which vouchers a place sells?",
    a: (
      <p>
        The rates are the same at every place and are set here. Each place switches each voucher on or off for
        itself. The prices change only in code.
      </p>
    ),
  },
  {
    q: "What is the Credits Limit?",
    a: (
      <p>
        The most credit a place may owe its guests at once. A voucher buy that would pass it is refused. There is
        a default per currency, and a place can have its own limit.
      </p>
    ),
  },
  {
    q: "Is there cashback?",
    a: <p>Not in the MVP. It is off.</p>,
  },
];
