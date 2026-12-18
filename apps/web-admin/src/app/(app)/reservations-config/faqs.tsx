import type { Faq } from "@/components/admin-ui";
import { hoursAndMinutes } from "./catalog";

/** When a reservation still not confirmed after two calls ends: the Give up number as it is
 *  saved, never a literal (MESITA-5641). `null` = the config did not load, so
 *  the sentence names the knob and states no number. */
export function giveUpSentence(expireBeforeMinutes: number | null): string {
  if (expireBeforeMinutes === null) {
    return "After two calls, a reservation still not confirmed the Give up number of minutes before its time ends and the guest is told.";
  }
  if (expireBeforeMinutes === 0) {
    return "After two calls, a reservation still not confirmed at its time (the Give up number is 0) ends and the guest is told.";
  }
  return `After two calls, a reservation still not confirmed ${hoursAndMinutes(expireBeforeMinutes)} before its time (the Give up number) ends and the guest is told.`;
}

// Reservations' FAQs (MESITA-5232).
export const reservationsFaqs = (expireBeforeMinutes: number | null): readonly Faq[] => [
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
        It depends on the mode under Testing. Test number: it calls the test number, never the place.
        Guest&apos;s phone: it calls the guest who booked, or the test number if that guest has no phone, never the place. Production: it calls the real
        business. Stay on a test mode until a real run.
      </p>
    ),
  },
  {
    q: "What happens when the place does not answer?",
    a: (
      <p>
        If the place is open, the agent calls once more after Minutes between calls. If it is closed, it calls
        again at Minutes after opening, and once more after Minutes between calls. An answering machine, a phone
        menu, a silent line or a hold where nobody comes back counts as no answer. If nobody ever answers, the
        guest reads Cancelled and that the place did not answer.{" "}
        {giveUpSentence(expireBeforeMinutes)}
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
