import { ToggleLeft } from "lucide-react";
import { Chip, Notice, SectionCard } from "@/components/admin-ui";
import { humanizeCode } from "@/lib/format";
import type { MoneyStatus } from "../payments/money-rules";

// Settings › Etcetera › Features (MESITA-7374, Pato, 2026-12-18: "why do I
// have settings like language there? Move it into Etcetera, Prices is for
// prices"). Every feature flag, read-only: each changes by a migration, never
// from the console (MESITA-6253). The server sends each one with its own
// description; the card holds no copy of any value.

/** A flag's name in the console's words; a flag this map has not learned
 *  shows its stored name. */
const FLAG_LABEL: Record<string, string> = {
  genesis_premier_plans: "Premier plans",
  genesis_partners: "Referrals",
  claim_calls_live: "Claim calls to the place",
  business_language: "Business app language",
  guest_language: "Guest app language",
  realtime: "Live updates",
  bill_realtime: "Pay Bill live updates",
  instagram_verification: "Instagram verification",
  bids: "Bids",
  credit_requests: "Credit requests",
  global_payouts: "Payouts to people",
  commerce_terminate: "Terminate a Commerce account",
};

export function FeaturesCard({ flags, loadError }: { flags: MoneyStatus["flags"] | null; loadError: string | null }) {
  return (
    <SectionCard
      id="features"
      icon={<ToggleLeft />}
      title="Features"
      subtitle="What is switched on across the apps. Each changes by a database migration, not from this page."
      readOnly
    >
      {!flags ? (
        <Notice tone={loadError ? "error" : "warning"} className="mt-4">
          {loadError ? `Couldn't load the features: ${loadError}` : "The server sent no features. Reload in a few minutes."}
        </Notice>
      ) : (
        <div className="divide-border mt-2 divide-y">
          {flags.map((f) => (
            <div key={f.name} className="grid grid-cols-1 gap-1 py-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center sm:gap-6">
              <div className="min-w-0">
                <p className="text-sm font-medium">{FLAG_LABEL[f.name] ?? humanizeCode(f.name)}</p>
                {f.about ? <p className="text-muted-foreground type-label leading-relaxed">{f.about}</p> : null}
              </div>
              {f.on ? (
                <Chip tone="success" dot>
                  On
                </Chip>
              ) : (
                <Chip>Off</Chip>
              )}
            </div>
          ))}
        </div>
      )}
    </SectionCard>
  );
}
