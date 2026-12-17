import type { Faq } from "@/components/admin-ui";

// Models' FAQs (MESITA-5232).
export const MODELS_FAQS: readonly Faq[] = [
  {
    q: "What can I change here?",
    a: (
      <>
        <p>
          Two things: the model <strong>Discovery chat</strong> answers with, and the preset the Enricher&apos;s{" "}
          <strong>web search</strong> runs. Every other AI job runs a model fixed in code, so it has no row.
        </p>
      </>
    ),
  },
  {
    q: "What is each job?",
    a: (
      <>
        <p>
          <strong>Discovery chat</strong> answers guests in Home › Chat.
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
        Rebuild.
      </p>
    ),
  },
  {
    q: "Does a change cost more?",
    a: (
      <p>
        It can. Discovery chat pays its model for every message, so a pricier Discovery chat model costs more per chat.
        The web-search preset changes how the Enricher searches, not the estimates on Configurations › Creation and
        Updation: those do not read it.
      </p>
    ),
  },
];
