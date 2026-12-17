import type { Faq } from "@/components/admin-ui";

// Models' FAQs (MESITA-5232).
export const MODELS_FAQS: readonly Faq[] = [
  {
    q: "What can I change here?",
    a: (
      <>
        <p>
          One thing: the preset the Enricher&apos;s <strong>web search</strong> runs, which finds a place&apos;s
          links and press. Every other AI job runs a model fixed in code, so it has no row.
        </p>
      </>
    ),
  },
  {
    q: "When does a change apply?",
    a: (
      <p>
        From the next run. Places that were already enriched keep what the old model wrote until their next
        Rebuild.
      </p>
    ),
  },
  {
    q: "Does a change cost more?",
    a: (
      <p>
        It can: a deeper preset costs more per place. The estimates on Configurations › Creation and Updation do
        not read the preset.
      </p>
    ),
  },
];
