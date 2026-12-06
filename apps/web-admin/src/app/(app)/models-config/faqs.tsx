import type { Faq } from "@/components/admin-ui";

// Models' FAQs (MESITA-5232).
export const MODELS_FAQS: readonly Faq[] = [
  {
    q: "What can I change here?",
    a: (
      <>
        <p>
          Two things: the model <strong>Discovery chat</strong> answers with, and the preset the Enricher&apos;s{" "}
          <strong>web search</strong> runs. Enricher writing and photos run one fixed model; the page names it and its
          price, with nothing to pick.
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
