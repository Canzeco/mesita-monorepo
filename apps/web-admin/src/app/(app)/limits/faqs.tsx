import type { Faq } from "@/components/admin-ui";

export const LIMITS_FAQS: readonly Faq[] = [
  {
    q: "What is a limit?",
    a: (
      <p>
        How often an action may happen inside its window. Past the number the app refuses the action. Switching a limit
        off stops it refusing anything.
      </p>
    ),
  },
  { q: "When does a new number apply?", a: <p>From the next action.</p> },
];
