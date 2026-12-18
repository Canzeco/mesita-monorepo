import type { Faq } from "@/components/admin-ui";

// Reservations' FAQs (MESITA-5232). They name the Give up setting and never
// state its number, which would go stale on a save (MESITA-5641).
export const RESERVATIONS_FAQS: readonly Faq[] = [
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
        guest reads Cancelled and that the place did not answer. After two
        calls, a reservation still not confirmed the Give up number of minutes before its time ends and the
        guest is told.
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
