"use client";

// Objects › Stripes (MESITA-7756): one row per place's Stripe account, in the
// one Objects table, the ones that need someone first (the server's order).
// Read-only: the owner connects and finishes it in Mesita Business.

import { StripeLogoIcon } from "@phosphor-icons/react";
import { COMMERCE_STATE } from "@/app/(app)/commerces/state";
import { Chip } from "@/components/admin-ui";
import { ObjectTable, type ObjectColumn } from "@/components/ObjectTable";
import { PlaceName } from "@/components/PlaceName";
import { formatShortDate } from "@/lib/format";
import type { StripeAccount, StripeStage } from "./actions";

// The words of docs/places/place-states.md, as Mesita Business shows them.
const STAGE: Record<StripeStage, { label: string; tone: "success" | "warning" | "neutral" }> = {
  onboarding: { label: "Onboarding", tone: "neutral" },
  in_review: { label: "In review", tone: "neutral" },
  connected: { label: "Connected", tone: "success" },
  action_needed: { label: "Action needed", tone: "warning" },
  payouts_paused: { label: "Payouts paused", tone: "warning" },
  restricted: { label: "Restricted", tone: "warning" },
  confirm: { label: "New owner", tone: "warning" },
};

const COLUMNS: readonly ObjectColumn<StripeAccount>[] = [
  { label: "Place", cell: (s) => <PlaceName id={s.placeId}>{s.place}</PlaceName> },
  { label: "State", cell: (s) => <Chip tone={STAGE[s.stage].tone}>{STAGE[s.stage].label}</Chip> },
  { label: "Stripe asks for", numeric: true, cell: (s) => s.missing || null },
  { label: "Charges cards", cell: (s) => (s.chargesEnabled ? "Yes" : "No") },
  { label: "Payouts", cell: (s) => (s.payoutsEnabled ? "On" : "Off") },
  { label: "Commerce", cell: (s) => (s.commerce ? COMMERCE_STATE[s.commerce].label : null) },
  { label: "Country", cell: (s) => s.country },
  { label: "Created", cell: (s) => formatShortDate(s.createdAt) },
  { label: "Stripe account", cell: (s) => s.accountId },
];

const words = (s: StripeAccount) => [s.place, STAGE[s.stage].label, s.accountId];

export function StripesClient({ stripes, loadError }: { stripes: StripeAccount[]; loadError: string | null }) {
  return (
    <ObjectTable
      icon={<StripeLogoIcon aria-hidden />}
      title="Stripes"
      rows={stripes}
      rowKey={(s) => s.placeId}
      columns={COLUMNS}
      words={words}
      placeholder="Place, state or Stripe account"
      empty="No place has a Stripe account yet. A place gets one when its owner presses Connect Stripe."
      loadError={loadError}
    />
  );
}
