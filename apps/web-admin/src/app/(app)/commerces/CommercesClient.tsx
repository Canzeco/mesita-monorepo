"use client";

// Objects › Commerces (MESITA-7368): one row per Commerce account, in the one
// Objects table. A place that has had two reads twice. Read-only: acting on
// one is on Revisions › Activations.

import { CurrencyDollarIcon } from "@phosphor-icons/react";
import { Chip } from "@/components/admin-ui";
import { ObjectTable, type ObjectColumn } from "@/components/ObjectTable";
import { PlaceName } from "@/components/PlaceName";
import { formatShortDate, money } from "@/lib/format";
import type { Commerce, CommerceStatus } from "./actions";

const STATE: Record<CommerceStatus, { label: string; tone: "success" | "warning" | "neutral" }> = {
  open: { label: "Open", tone: "success" },
  payment_due: { label: "Payment due", tone: "warning" },
  in_collection: { label: "In collection", tone: "warning" },
  clearing: { label: "Payment clearing", tone: "neutral" },
  settled: { label: "Settled", tone: "neutral" },
};

/** "Charges cards · payouts on"; the connection is the place's, so only its
 *  newest account says it. */
function stripeWord(c: Commerce): string | null {
  const s = c.stripe;
  if (!s) return null;
  if (!s.detailsSubmitted) return "Sign-up not finished";
  return `${s.chargesEnabled ? "Charges cards" : "Cannot charge cards"} · payouts ${s.payoutsEnabled ? "on" : "off"}`;
}

const COLUMNS: readonly ObjectColumn<Commerce>[] = [
  { label: "Place", cell: (c) => <PlaceName id={c.placeId}>{c.place}</PlaceName> },
  { label: "Account", cell: (c) => `${c.number}${c.of > 1 ? ` of ${c.of}` : ""}` },
  { label: "State", cell: (c) => <Chip tone={STATE[c.status].tone}>{STATE[c.status].label}</Chip> },
  { label: "Opened", cell: (c) => formatShortDate(c.openedAt) },
  {
    label: "Ended",
    cell: (c) =>
      c.terminatedAt
        ? `${formatShortDate(c.terminatedAt)}${c.terminatedRole ? ` by ${c.terminatedRole === "owner" ? "the owner" : "Mesita"}` : ""}`
        : null,
  },
  { label: "Owed", numeric: true, cell: (c) => (c.owedCents != null && c.owedCurrency ? money(c.owedCents, c.owedCurrency) : null) },
  {
    label: "Paid back",
    cell: (c) => (c.settledAt ? formatShortDate(c.settledAt) : c.notRecoveredAt ? `Not recovered ${formatShortDate(c.notRecoveredAt)}` : null),
  },
  { label: "Stripe account", cell: (c) => c.stripe?.accountId },
  { label: "Stripe", cell: stripeWord },
];

const words = (c: Commerce) => [c.place, STATE[c.status].label, c.stripe?.accountId];

export function CommercesClient({ commerces, loadError }: { commerces: Commerce[]; loadError: string | null }) {
  return (
    <ObjectTable
      icon={<CurrencyDollarIcon aria-hidden />}
      title="Commerces"
      rows={commerces}
      rowKey={(c) => c.id}
      columns={COLUMNS}
      words={words}
      placeholder="Place, state or Stripe account"
      empty="No place has a Commerce account yet. A place's first one opens when it connects Stripe."
      loadError={loadError}
    />
  );
}
