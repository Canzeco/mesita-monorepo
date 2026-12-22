import { ToggleLeft } from "lucide-react";
import { Chip, Notice, SectionCard } from "@/components/admin-ui";
import { humanizeCode } from "@/lib/format";
import type { MoneyStatus } from "../payments/money-rules";

// Settings › Etcetera › Features (MESITA-7374, Pato, 2026-12-18: "why do I
// have settings like language there? Move it into Etcetera, Prices is for
// prices"). Every feature flag, read-only: each changes by a migration, never
// from the console (MESITA-6253). What each one does is the page's FAQ, in the
// server's own words (MESITA-7449); the card holds no copy of any value.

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
  global_payouts: "Payouts to people",
  commerce_terminate: "Terminate a Commerce account",
  place_signal_notice: "Tell owners about guests' reports",
  special_vouchers: "Special vouchers",
};

export const flagLabel = (name: string) => FLAG_LABEL[name] ?? humanizeCode(name);

export function FeaturesCard({ flags, loadError }: { flags: MoneyStatus["flags"] | null; loadError: string | null }) {
  return (
    <SectionCard
      id="features"
      icon={<ToggleLeft />}
      title="Features"
      readOnly
    >
      {!flags ? (
        <Notice tone={loadError ? "error" : "warning"} className="mt-ds-lg">
          {loadError ? `Couldn't load the features: ${loadError}` : "The server sent no features. Reload in a few minutes."}
        </Notice>
      ) : (
        <div className="divide-ds-separator mt-ds-sm divide-y">
          {flags.map((f) => (
            <div key={f.name} className="grid grid-cols-1 gap-ds-xs py-ds-md sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center sm:gap-ds-2xl">
              <p className="min-w-0 text-ds-subhead font-semibold">{flagLabel(f.name)}</p>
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
