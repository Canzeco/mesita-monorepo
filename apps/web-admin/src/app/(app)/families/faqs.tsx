import type { Faq } from "@/components/admin-ui";

// Categories' FAQs (MESITA-5232).
export const CATEGORIES_FAQS: readonly Faq[] = [
  {
    q: "What is a Mesita Family?",
    a: (
      <p>
        One of the twenty-five kinds of place Mesita sorts by, such as the chips guests tap on Home. Each place
        has one or more families. Click one to read what it means.
      </p>
    ),
  },
  {
    q: "How does a place get its families?",
    a: (
      <p>
        The Description step reads the place and picks its families from this list, within the Limits. The
        meaning written for each family is what the model reads, so a clearer meaning means better picks. An
        owner or admin can also set them by hand in the Business app.
      </p>
    ),
  },
  {
    q: "What do the Limits do?",
    a: <p>They are how much the AI keeps per place: at Create, at each Enrich, and the most ever.</p>,
  },
  {
    q: "What do Allowed and Not allowed mean for Google categories?",
    a: (
      <p>
        Allowed categories can come onto Mesita. A place whose main Google category is not allowed is refused
        by Create, unless Settings › Places › Creation lets other places in.
      </p>
    ),
  },
  {
    q: "What are Mesita Tags?",
    a: (
      <p>
        Finer labels than families that describe a place. They do not decide whether a place can come onto
        Mesita.
      </p>
    ),
  },
];
