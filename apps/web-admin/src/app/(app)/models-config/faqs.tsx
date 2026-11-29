import type { Faq } from "@/components/admin-ui";

// Models' FAQs (MESITA-5232).
export const MODELS_FAQS: readonly Faq[] = [
  {
    q: "What is each job?",
    a: (
      <>
        <p>
          <strong>Discovery chat</strong> answers guests in Home › Chat.
        </p>
        <p>
          <strong>Enricher writing</strong> writes each place&apos;s description and ranks its photos.
        </p>
        <p>
          <strong>Enricher photos</strong> reads each photo while a place is enriched.
        </p>
        <p>
          <strong>Enricher web search</strong> finds a place&apos;s links and press.
        </p>
      </>
    ),
  },
  {
    q: "When does a change apply?",
    a: (
      <p>
        From the next run. Places that were already enriched keep what the old model wrote until their next
        Deep Enrich.
      </p>
    ),
  },
  {
    q: "Does a bigger model cost more?",
    a: (
      <p>
        Yes. Every Create and Deep Enrich pays for the model it uses, so a bigger model raises the estimates on
        Configurations › Creation and Updation.
      </p>
    ),
  },
];
