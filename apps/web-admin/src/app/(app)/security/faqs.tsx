import type { Faq } from "@/components/admin-ui";
import type { MoneyStatus } from "../payments/money-rules";
import { flagLabel } from "./FeaturesCard";

// Etcetera's FAQs (MESITA-7374): what its cards used to explain beside each
// row (MESITA-7449). `flags` carry the server's own description of each one.
export function etceteraFaqs(flags: MoneyStatus["flags"]): readonly Faq[] {
  const described = flags.filter((f) => f.about);
  return [
    {
      q: "Can I switch a feature here?",
      a: <p>No. Features are read-only here; each one changes by a database migration.</p>,
    },
    ...(described.length > 0
      ? [
          {
            q: "What does each feature do?",
            a: (
              <ul className="space-y-ds-xs">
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
  ];
}
