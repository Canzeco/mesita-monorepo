import type { Faq } from "@/components/admin-ui";

// Capabilities' FAQs (MESITA-7700). They say what a switch does and never
// its state, which would go stale on a save (MESITA-5641).
export const CAPABILITIES_FAQS: readonly Faq[] = [
  {
    q: "What does a switch do?",
    a: (
      <p>
        It hides a whole product for all of Mesita, never for one place: the guest app, mesita.ai, the Business app and
        the staff page stop showing it, and the server refuses its requests. Nothing is deleted. Turning the switch back
        on brings everything back as it was. A change is live from the next request, with no deploy.
      </p>
    ),
  },
  {
    q: "What does Reservations off hide?",
    a: (
      <p>
        The Reserve button on cards and on every place, the reserve page, and Me › Reservations for guests; Activity ›
        Reservations and the reservations box on Profile for places. No new reservation is taken and none is changed. A
        table already booked stays booked: the place still expects the guest, and the guest can still cancel it from its
        ticket link or by calling the place.
      </p>
    ),
  },
  {
    q: "What does Payments off hide?",
    a: (
      <p>
        The phone&apos;s Pay tab, so the bar reads Home · Search · Me; Buy, Bid and Gift Credits and Pay Bill everywhere;
        the percent and bonus buttons on cards and on places; Commerce, Bids and the money pages of Activity in the
        Business app; and the bill on the staff page, which says payments are off. No purchase, bid, gift or bill can be
        started.
      </p>
    ),
  },
  {
    q: "What happens to money already in flight while Payments is off?",
    a: (
      <p>
        It keeps settling. Balances, debts, payouts, Stripe&apos;s notices and the scheduled jobs are untouched: a
        payment already taken lands, a bid already sent can still be cancelled or run out, and a place is still paid.
      </p>
    ),
  },
  {
    q: "What does a guest who holds credits see while Payments is off?",
    a: (
      <p>
        Nothing about credits. The balance is kept, and it cannot be seen, spent, gifted or added to until the switch is
        back on. Then it is there again, unchanged; credits never expire.
      </p>
    ),
  },
  {
    q: "What does Premier off hide?",
    a: (
      <p>
        The Premier page in the Business app, the Upgrade row and page for guests, every Premier seal and mention, and
        the Premier option when a place is added. Discovery ranks every list as if no place were Premier: no Premier
        slot, no multiplier. A year a place already paid for is untouched and keeps counting down; it works again when
        the switch is back on.
      </p>
    ),
  },
  {
    q: "What does Rewards do?",
    a: (
      <p>
        Nothing yet. Rewards, a visits card for the phone&apos;s wallet, is designed and not built. The switch is stored
        so its pages read it from their first day.
      </p>
    ),
  },
  {
    q: "Is this the same as Pause buying or Stop all calls?",
    a: (
      <p>
        No. Pause buying (Pricing) and Stop all calls (Reservations) hold one action back and keep the product on
        screen. A capability removes the product from every screen.
      </p>
    ),
  },
];
