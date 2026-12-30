"use client";

// Objects › Partner Accounts (MESITA-8171): one row per place in the one
// Objects table, the ones that need someone first (the server's order). A
// place's ended accounts are its history, in its own row. Read-only: acting on
// an account is on Revisions › Approvals, and the owner fixes Stripe in Mesita
// Business.

import { HandshakeIcon } from "@phosphor-icons/react";
import { Chip, type ChipTone } from "@/components/admin-ui";
import { ObjectTable, type ObjectColumn } from "@/components/ObjectTable";
import { PlaceName } from "@/components/PlaceName";
import { formatShortDate, money } from "@/lib/format";
import { PARTNER_STATE, PAUSED_BY } from "@/lib/partner-state";
import type { Partner, PartnerAccount, StripeStage } from "./actions";

// The words of docs/places/place-states.md, as Mesita Business shows them.
const STAGE: Record<StripeStage, { label: string; tone: ChipTone }> = {
  onboarding: { label: "Onboarding", tone: "neutral" },
  in_review: { label: "In review", tone: "neutral" },
  connected: { label: "Connected", tone: "success" },
  action_needed: { label: "Action needed", tone: "warning" },
  payouts_paused: { label: "Payouts paused", tone: "warning" },
  restricted: { label: "Restricted", tone: "warning" },
  confirm: { label: "New owner", tone: "warning" },
};

const NO_ACCOUNT = "No Partner account";

const owed = (a: PartnerAccount) => (a.owedCents != null && a.owedCurrency ? money(a.owedCents, a.owedCurrency) : null);

/** "Ended Jan 3, 2027 by the owner", or null while it is open. */
const ended = (a: PartnerAccount) =>
  a.terminatedAt
    ? `Ended ${formatShortDate(a.terminatedAt)}${a.terminatedRole ? ` by ${a.terminatedRole === "owner" ? "the owner" : "Mesita"}` : ""}`
    : null;

/** "Owed MX$1,200, paid Jan 20, 2027": a debt that is over. */
const paid = (a: PartnerAccount) =>
  a.status === "settled" && a.owedCents && owed(a) ? `Owed ${owed(a)}${a.settledAt ? `, paid ${formatShortDate(a.settledAt)}` : ""}` : null;

/** What stands beside the state: why it is paused, or how it ended. */
function detail(p: Partner): string | null {
  if (p.pausedBy) return PAUSED_BY[p.pausedBy];
  if (!p.account) return null;
  const a = p.account;
  return [ended(a), paid(a), a.notRecoveredAt ? `Not recovered, ${formatShortDate(a.notRecoveredAt)}` : null].filter(Boolean).join(". ") || null;
}

/** "Account 1: Settled. Ended Jan 3, 2027 by the owner. Owed MX$1,200, paid Jan 20, 2027". */
function historyLine(a: PartnerAccount): string {
  const state = a.status === "open" ? "" : `: ${PARTNER_STATE[a.status].label}`;
  return [`Account ${a.number}${state}`, ended(a), paid(a)].filter(Boolean).join(". ");
}

const COLUMNS: readonly ObjectColumn<Partner>[] = [
  { label: "Place", cell: (p) => <PlaceName id={p.placeId}>{p.place}</PlaceName> },
  {
    label: "State",
    wrap: true,
    cell: (p) => {
      if (!p.state) return NO_ACCOUNT;
      const why = detail(p);
      return (
        <span className="flex flex-wrap items-center gap-ds-sm">
          <Chip tone={PARTNER_STATE[p.state].tone}>{PARTNER_STATE[p.state].label}</Chip>
          {why ? <span className="text-ds-muted">{why}</span> : null}
        </span>
      );
    },
  },
  { label: "Stripe", cell: (p) => (p.stripe ? <Chip tone={STAGE[p.stripe.stage].tone}>{STAGE[p.stripe.stage].label}</Chip> : null) },
  { label: "Stripe asks for", numeric: true, cell: (p) => p.stripe?.missing || null },
  { label: "Country", cell: (p) => p.stripe?.country },
  { label: "Owes", numeric: true, cell: (p) => (p.account && p.state !== "settled" ? owed(p.account) : null) },
  { label: "Opened", cell: (p) => (p.account ? formatShortDate(p.account.openedAt) : null) },
  {
    label: "Earlier accounts",
    wrap: true,
    cell: (p) => (p.history.length ? p.history.map((a) => <div key={a.id}>{historyLine(a)}</div>) : null),
  },
  { label: "Stripe account", cell: (p) => p.stripe?.accountId },
];

const words = (p: Partner) => [
  p.place,
  p.state ? PARTNER_STATE[p.state].label : NO_ACCOUNT,
  p.pausedBy ? PAUSED_BY[p.pausedBy] : null,
  p.stripe ? STAGE[p.stripe.stage].label : null,
  p.stripe?.accountId,
];

export function PartnerAccountsClient({ partners, loadError }: { partners: Partner[]; loadError: string | null }) {
  return (
    <ObjectTable
      icon={<HandshakeIcon aria-hidden />}
      title="Partner Accounts"
      rows={partners}
      rowKey={(p) => p.placeId}
      columns={COLUMNS}
      words={words}
      placeholder="Place, state or Stripe account"
      empty="No place has a Partner account yet. A place opens one when its owner signs the Partner agreement."
      loadError={loadError}
    />
  );
}
