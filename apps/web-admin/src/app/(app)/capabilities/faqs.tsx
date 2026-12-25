import type { Faq } from "@/components/admin-ui";

// Capabilities' FAQs (MESITA-7700). They say what a switch does and never
// its state, which would go stale on a save (MESITA-5641).
export const CAPABILITIES_FAQS: readonly Faq[] = [
  {
    q: "What does a switch do?",
    a: (
      <p>
        It hides a whole product for all of Mesita, never for one place: the guest app, mesita.ai, the Business app and
        the staff page stop showing it. Only the screens change. Everything behind them keeps running as it does today,
        and nothing is deleted. Turning the switch back on brings every screen back. A change is live from the next
        request, with no deploy.
      </p>
    ),
  },
  {
    q: "What does Reservations off hide?",
    a: (
      <p>
        The Reserve button on cards and on every place, the reserve page, and Me › Reservations for guests; Activity ›
        Reservations and the reservations box on Profile for places. No new reservation is taken. A table already
        booked stays booked and runs its course: the place still expects the guest.
      </p>
    ),
  },
  {
    q: "What does Payments off hide?",
    a: (
      <p>
        The phone&apos;s Pay tab, and only that tab; Buy, Bid and Gift Credits and Pay Bill everywhere; the percent and
        bonus buttons on cards and on places; Payments, Bids and the money pages of Activity in the Business app; and
        the bill on the staff page, which says payments are off. No new purchase, bid, gift or bill can be started.
      </p>
    ),
  },
  {
    q: "Does a switch that is off pause anything?",
    a: (
      <p>
        No. Balances, debts, payouts, Stripe&apos;s notices, the scheduled jobs, reservations already booked and a paid
        Premier year all keep running exactly as when the switch is on. The one thing the server refuses is starting
        something new: a purchase, a bid, a bill or a reservation, because an older copy of the app may still show the
        button.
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
        The Premier page in the Business app, the Upgrade row and page for guests, and every Premier seal and mention.
        Only that. A place that paid keeps its place in Discovery, and its year keeps counting down.
      </p>
    ),
  },
  {
    q: "What does Card show?",
    a: (
      <p>
        A row in the Business menu, between Payments and Premier, and one page that says Card is not available yet.
        Card is a place&apos;s own Mesita card, designed and not built, so no place can ask for one.
      </p>
    ),
  },
  {
    q: "What does Rewards do?",
    a: (
      <p>
        A free visits card a place gives its guests. On, every place sees Rewards in its menu and turns its own card on
        there. Off, no one gets a card and no visit counts, but a full card is still owed. A few test places can have it
        while the switch is off.
      </p>
    ),
  },
  {
    q: "What are the Rewards test places?",
    a: (
      <p>
        Up to 20 places where Rewards works while its switch is off, so it can be tried on real phones first. Search a
        place by its name, add it, and Save. The list only ever opens Rewards: with the switch on it changes nothing.
        Taking a place off stops new cards and new visits there; a full card is still owed. To end a trial, tell the
        place and its members, wait 30 days, then take it off.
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
