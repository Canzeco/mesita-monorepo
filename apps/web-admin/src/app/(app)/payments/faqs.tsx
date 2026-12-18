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
        The rates and the prices are the same at every place and are set here. Each place switches each voucher
        on or off for itself.
      </p>
    ),
  },
  {
    q: "What limits how much prepaid balance a place can sell?",
    a: (
      <p>
        Its balance limit: the most prepaid balance its guests may hold at once. Places ask for one and Mesita approves it
        on Revisions › Approvals. A voucher buy that would pass it is refused.
      </p>
    ),
  },
];
