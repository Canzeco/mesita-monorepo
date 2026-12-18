"use client";

// Objects › Commerces' list (MESITA-7368): the search box and the accounts it
// leaves. The list is whole, so the search runs here, as Managers' does. One
// row per Commerce account; it stacks below md, so nothing scrolls sideways.

import { useMemo, useState } from "react";
import { Chip, EmptyState, FOCUS_RING_CLASS, SearchField } from "@/components/admin-ui";
import { PlaceDoor } from "@/components/PlaceDoor";
import { businessPlaceHref } from "@/lib/business-url";
import { formatCount, formatShortDate, money } from "@/lib/format";
import type { Commerce, CommerceStatus } from "./actions";

const STATE: Record<CommerceStatus, { label: string; tone: "success" | "warning" | "neutral" }> = {
  open: { label: "Open", tone: "success" },
  payment_due: { label: "Payment due", tone: "warning" },
  in_collection: { label: "In collection", tone: "warning" },
  clearing: { label: "Payment clearing", tone: "neutral" },
  settled: { label: "Settled", tone: "neutral" },
};

/** The account's dates and debt, one fact a line. */
function facts(c: Commerce): { label: string; value: string }[] {
  const out = [{ label: "Opened", value: formatShortDate(c.openedAt) }];
  if (c.terminatedAt) {
    out.push({
      label: "Ended",
      value: `${formatShortDate(c.terminatedAt)}${c.terminatedRole ? ` by ${c.terminatedRole === "owner" ? "the owner" : "Mesita"}` : ""}`,
    });
  }
  if (c.owedCents != null && c.owedCurrency) {
    out.push({ label: c.status === "settled" ? "Owed" : "Owes", value: money(c.owedCents, c.owedCurrency) });
  }
  if (c.settledAt) out.push({ label: "Settled", value: formatShortDate(c.settledAt) });
  if (c.notRecoveredAt) out.push({ label: "Not recovered", value: formatShortDate(c.notRecoveredAt) });
  return out;
}

function stripeLine(c: Commerce): string {
  if (!c.stripe) return c.number < c.of ? "The place's Stripe account shows on its newest account." : "No Stripe account in this mode.";
  const s = c.stripe;
  if (!s.detailsSubmitted) return "Stripe sign-up not finished";
  return [s.chargesEnabled ? "Charges cards" : "Cannot charge cards", s.payoutsEnabled ? "payouts on" : "payouts off"].join(" · ");
}

function matches(c: Commerce, needle: string): boolean {
  return [c.place, `#${c.number}`, STATE[c.status].label, c.stripe?.accountId]
    .filter(Boolean)
    .join(" ")
    .toLowerCase()
    .includes(needle);
}

export function CommercesClient({ commerces }: { commerces: Commerce[] }) {
  const [q, setQ] = useState("");
  const needle = q.trim().toLowerCase();
  const shown = useMemo(() => (needle ? commerces.filter((c) => matches(c, needle)) : commerces), [commerces, needle]);
  return (
    <div className="mt-4 flex flex-col gap-4">
      <SearchField label="Search" value={q} onChange={setQ} placeholder="Place, state or Stripe account" />
      {shown.length === 0 ? (
        <EmptyState>
          {needle ? "No Commerce account matches that search." : "No place has a Commerce account yet. A place's first one opens when it connects Stripe."}
        </EmptyState>
      ) : (
        <>
          {needle ? (
            <p className="type-label text-muted-foreground" aria-live="polite">
              {formatCount(shown.length)} of {formatCount(commerces.length)} shown
            </p>
          ) : null}
          <ul className="divide-border border-border divide-y border-t" data-admin-commerces>
            {shown.map((c) => (
              <li key={c.id} className="grid grid-cols-1 gap-3 py-4 md:grid-cols-[minmax(0,2fr)_minmax(0,2fr)_minmax(0,3fr)] md:gap-6">
                <div className="flex min-w-0 flex-col items-start gap-1.5">
                  <PlaceDoor
                    href={businessPlaceHref(c.placeId, "admin")}
                    className={`text-foreground w-fit min-w-0 rounded-sm font-semibold break-words underline-offset-2 hover:underline ${FOCUS_RING_CLASS}`}
                  >
                    {c.place}
                  </PlaceDoor>
                  <p className="type-label text-muted-foreground">
                    Commerce account {c.number}
                    {c.of > 1 ? ` of ${c.of}` : ""}
                  </p>
                  <Chip tone={STATE[c.status].tone} dot={c.status === "open"}>
                    {STATE[c.status].label}
                  </Chip>
                </div>
                <dl className="grid h-fit grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-0.5 text-sm">
                  {facts(c).map((f) => (
                    <div key={f.label} className="contents">
                      <dt className="text-muted-foreground">{f.label}</dt>
                      <dd className="text-foreground min-w-0 tabular-nums">{f.value}</dd>
                    </div>
                  ))}
                </dl>
                <div className="border-border bg-muted/30 flex h-fit min-w-0 flex-col gap-1 rounded-xl border px-3 py-2.5">
                  <p className="type-eyebrow text-muted-foreground">Stripe</p>
                  {c.stripe ? <p className="text-foreground font-mono text-sm [overflow-wrap:anywhere]">{c.stripe.accountId}</p> : null}
                  <p className="type-label text-muted-foreground">{stripeLine(c)}</p>
                </div>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}
