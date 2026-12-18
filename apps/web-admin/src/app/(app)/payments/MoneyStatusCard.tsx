import { ToggleLeft } from "lucide-react";
import { Chip, Notice, SectionCard } from "@/components/admin-ui";
import { formatCount, humanizeCode, money } from "@/lib/format";
import type { MoneyStatus } from "./money-rules";

// What is on, read-only (MESITA-7322). Everything here changes by a
// migration, never from the console (MESITA-6253): the fee switch, the gift
// switches, the two purchase caps, every feature flag, and how many guests
// asked to hear when Bids opens. The server sends each value; the card holds
// no copy of any of them.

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

function OnOff({ on }: { on: boolean }) {
  return on ? (
    <Chip tone="success" dot>
      On
    </Chip>
  ) : (
    <Chip>Off</Chip>
  );
}

function Row({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <div className="grid grid-cols-1 gap-1 py-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center sm:gap-6">
      <div className="min-w-0">
        <p className="text-sm font-medium">{label}</p>
        {hint ? <p className="text-muted-foreground type-label leading-relaxed">{hint}</p> : null}
      </div>
      <div className="text-sm tabular-nums">{children}</div>
    </div>
  );
}

export function MoneyStatusCard({ status, loadError }: { status: MoneyStatus | null; loadError: string | null }) {
  return (
    <SectionCard
      id="switches"
      icon={<ToggleLeft />}
      title="Switches"
      subtitle="Each of these changes by a database migration, not from this page."
      readOnly
    >
      {!status ? (
        <Notice tone={loadError ? "error" : "warning"} className="mt-4">
          {loadError ? `Couldn't load the switches: ${loadError}` : "The server sent no switches. Reload in a few minutes."}
        </Notice>
      ) : (
        <div className="divide-border mt-2 divide-y">
          <Row label="Mesita's fee is charged" hint="Off, every charge goes to the place whole and no fee is taken.">
            <OnOff on={status.collect_fee} />
          </Row>
          <Row label="Gift Credits" hint="Whether a guest can send live credit to a friend.">
            <OnOff on={status.gifts_live} />
          </Row>
          <Row label="Wait before bought credit can be gifted">
            {status.gift_wait_days === 0 ? "None" : `${formatCount(status.gift_wait_days)} days`}
          </Row>
          <Row label="Most vouchers in one payment">{formatCount(status.basket_max)}</Row>
          <Row label="Most credit one guest may hold at one place" hint="Ten Big vouchers with their bonus, at today's price.">
            {status.guest_credit_limit && status.guest_credit_limit.length > 0
              ? status.guest_credit_limit.map((l) => money(l.cents, l.currency)).join(" · ")
              : "Unavailable"}
          </Row>
          <Row label="Guests waiting for Bids" hint="Pressed “Tell me when it’s ready” on the phone.">
            {status.bid_interest === null ? "Unavailable" : formatCount(status.bid_interest)}
          </Row>
          {status.flags.map((f) => (
            <Row key={f.name} label={FLAG_LABEL[f.name] ?? humanizeCode(f.name)} hint={f.about}>
              <OnOff on={f.on} />
            </Row>
          ))}
        </div>
      )}
    </SectionCard>
  );
}
