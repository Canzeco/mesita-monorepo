import type { Faq } from "@/components/admin-ui";
import { hoursAndMinutes } from "./catalog";

/** When a reservation still not confirmed ends: the Give up number as it is
 *  saved, never a literal (MESITA-5641). `null` = the config did not load, so
 *  the sentence names the knob and states no number. */
export function giveUpSentence(expireBeforeMinutes: number | null): string {
  if (expireBeforeMinutes === null) {
    return "A reservation still not confirmed the Give up number of minutes before its time ends as Expired and the guest is told.";
  }
  if (expireBeforeMinutes === 0) {
    return "A reservation still not confirmed at its time (the Give up number is 0) ends as Expired and the guest is told.";
  }
  return `A reservation still not confirmed ${hoursAndMinutes(expireBeforeMinutes)} before its time (the Give up number) ends as Expired and the guest is told.`;
}

// Reservations' FAQs (MESITA-5232).
export const reservationsFaqs = (expireBeforeMinutes: number | null): readonly Faq[] => [
  {
    q: "How does a reservation get booked?",
    a: (
      <p>
        A guest asks for a table. Mesita&apos;s voice agent (on ElevenLabs) phones the place, asks for it, and
        the ticket shows the answer. Every ticket is on Manage › Reservations.
      </p>
    ),
  },
  {
    q: "Who does the agent call?",
    a: (
      <p>
        It depends on the mode under Testing. Test number: it calls the test number, never the place.
        Guest&apos;s phone: it calls the guest who booked, never the place. Production: it calls the real
        business. Stay on a test mode until a real run.
      </p>
    ),
  },
  {
    q: "What happens when the place does not answer?",
    a: (
      <p>
        The agent calls again 5 minutes later. After that it waits until 30 minutes after the place opens, then
        calls every 30 minutes while the place is open, up to Calls per reservation.{" "}
        {giveUpSentence(expireBeforeMinutes)}
      </p>
    ),
  },
  {
    q: "What does a call cost?",
    a: (
      <p>
        Call cost shows what one minute costs on ElevenLabs, averaged over the last 30 days, and what an average
        call comes to.
      </p>
    ),
  },
];
