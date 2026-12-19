import type { Faq } from "@/components/admin-ui";
import type { MoneyStatus } from "../payments/money-rules";
import { flagLabel } from "./FeaturesCard";

// Etcetera's FAQs (MESITA-7374): what its cards used to explain beside each
// row (MESITA-7449). `flags` carry the server's own description of each one.
export function etceteraFaqs(flags: MoneyStatus["flags"]): readonly Faq[] {
  const described = flags.filter((f) => f.about);
  return [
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
    {
      q: "Can I switch a feature here?",
      a: <p>No. Features are read-only here; each one changes by a database migration.</p>,
    },
    ...(described.length > 0
      ? [
          {
            q: "What does each feature do?",
            a: (
              <ul className="space-y-1">
                {described.map((f) => (
                  <li key={f.name}>
                    <strong>{flagLabel(f.name)}:</strong> {f.about}
                  </li>
                ))}
              </ul>
            ),
          },
        ]
      : []),
    {
      q: "Where does each checkout line show?",
      a: (
        <ul className="space-y-1">
          <li>
            <strong>No-refund statement</strong> and <strong>Invoice line:</strong> guests read them on Buy Credits, a
            place&apos;s vouchers and the Credit screen.
          </li>
          <li>
            <strong>Owner&apos;s refund line:</strong> an owner reads it on a voucher sale in Mesita Business, where a
            refund would be.
          </li>
          <li>
            <strong>No-refund line for places:</strong> the checkout to add a place, and the Upgrade page for Premier.
          </li>
        </ul>
      ),
    },
    {
      q: "What can a checkout line hold?",
      a: (
        <p>
          One line, with no line breaks and no hidden characters. If one line breaks a rule, nothing is saved and the box
          says why. A saved line shows from the next read.
        </p>
      ),
    },
  ];
}
