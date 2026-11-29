import type { Faq } from "@/components/admin-ui";

// Reservations' FAQs (MESITA-5232).
export const RESERVATIONS_FAQS: readonly Faq[] = [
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
        In Testing it calls the test number, never the place. In Production it calls the real business. Stay on
        Testing until a real run.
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
