import type { Faq } from "@/components/admin-ui";
import type { ReservationRules } from "./actions";

// Reservations' FAQs (MESITA-5232). They name a setting on the page and
// never state its number, which would go stale on a save (MESITA-5641).
const CALL_FAQS: readonly Faq[] = [
  {
    q: "How does a reservation get booked?",
    a: (
      <p>
        A guest asks for a table. Mesita&apos;s voice agent (on ElevenLabs) phones the place, asks for it, and
        the ticket shows the answer. Every ticket is on Activity › Reservations.
      </p>
    ),
  },
  {
    q: "Who does the agent call?",
    a: (
      <p>
        Test number: it calls the test number, never the place.
        Guest&apos;s phone: it calls the guest who booked, or the test number if that guest has no phone, never the place. The place: it calls the real
        business. Stay on one of the first two until a real run.
      </p>
    ),
  },
  {
    q: "What does stopping the calls do?",
    a: (
      <p>
        Every call Mesita makes waits, to places and to guests, and goes out within a minute of turning it back on.
        People who call Mesita still reach the agent.
      </p>
    ),
  },
  {
    q: "When does a call end?",
    a: (
      <p>
        After 30 seconds of silence, or at Longest call. A call a place makes to Mesita ends at 5 minutes. One number can
        call Mesita only so many times a day; past that the agent says one line and hangs up.
      </p>
    ),
  },
  {
    q: "What happens when the place does not answer?",
    a: (
      <p>
        Calls per reservation is the most one booking gets, when the place is closed at the first call; an open place gets one
        fewer. If the place is open, the agent calls once more after Minutes between calls. If it is closed, it calls
        again after it opens, and once more after Minutes between calls. An answering machine, a phone
        menu, a silent line or a hold where nobody comes back counts as no answer. If nobody ever answers, the
        guest reads Cancelled and that the place did not answer. After two
        calls, a reservation still not confirmed at Give up ends and the guest is told.
      </p>
    ),
  },
  {
    q: "What does each limit count?",
    a: (
      <p>
        The reservations a guest makes in a calendar month, where a change counts as one. The calls one phone number
        makes to Mesita&apos;s line in a day. The calls Mesita makes to one place in a day, bookings and notices
        together. Off, the first two refuse nobody.
      </p>
    ),
  },
  {
    q: "What does a call cost?",
    a: (
      <p>
        Analysis › Cost shows what one minute costs on ElevenLabs, averaged over the last 30 days, and what an
        average call comes to.
      </p>
    ),
  },
];

const clock = (minute: number) => `${String(Math.floor(minute / 60)).padStart(2, "0")}:${String(minute % 60).padStart(2, "0")}`;

/** The rules no setting changes, printed from the server's own constants
 *  (MESITA-7327, a card until MESITA-7449), then the questions. */
export function reservationsFaqs(
  read: {
    rules: ReservationRules;
    /** Stored, and changed by no box: how long after opening a closed place is called again. */
    afterOpeningMinutes: number;
  } | null,
): readonly Faq[] {
  if (!read) return CALL_FAQS;
  const { rules, afterOpeningMinutes } = read;
  return [
    ...CALL_FAQS,
    {
      q: "Why was a booking refused?",
      a: (
        <>
          <ul className="list-disc space-y-ds-xs pl-ds-xl">
            <li>The largest party is {rules.max_party_size} people.</li>
            <li>A table can be booked {rules.horizon_months === 1 ? "one month" : `${rules.horizon_months} months`} ahead.</li>
            <li>No tables between 00:00 and {clock(rules.no_reservations_before_minute)}, on the place&apos;s clock.</li>
            <li>The last table is {rules.last_table_minutes} minutes before closing.</li>
            <li>The guest used up their month (Limits).</li>
          </ul>
          <p>All but the last are the same in every app and fixed in code.</p>
        </>
      ),
    },
    {
      q: "When is a closed place called again?",
      a: <p>{afterOpeningMinutes} minutes after it opens.</p>,
    },
  ];
}
