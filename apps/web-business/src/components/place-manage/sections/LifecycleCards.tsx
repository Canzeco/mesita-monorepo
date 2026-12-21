"use client";

// Admin › States › Lifecycle (MESITA-7564, Pato 2026-12-20: "shows yes all the
// states but illustrates like the workflow of the place state and commerce
// account and profile and all that"). The same facts as the List, drawn as
// roads: each road's steps in order, the step this place is on in black, and
// the states off the road (pauses, exits) under it. Read-only. The roads
// follow docs/diagrams/place.mmd and commerce-account.mmd.
//
// A road whose read is still running says "…", one that failed says "?",
// and neither marks a step: never a false place on the road.

import type { AdminPlace } from "../actions";
import { SectionCard } from "@/components/ui/manage";
import { cn } from "@/lib/utils";
import { moneyPlaceStates, ownedState, type StripeState } from "./place-states";
import { STRIPE_DETAIL, VOUCHERS_PAUSED } from "./PlaceStateRows";
import { type Read, usePlaceStateReads } from "./use-place-state-reads";

type Step = { key: string; label: string; line: string };

/** Where the place is on a road: a step's key, or still reading, or unknown. */
type Now = string | "reading" | "failed";

const nowOf = <T,>(read: Read<T>, key: (v: T) => string): Now =>
  read === undefined ? "reading" : read === null ? "failed" : key(read);

// ── The roads ──────────────────────────────────────────────────────────────

const LIFE: Step[] = [
  { key: "building", label: "Building", line: "Added from Google; the first build runs, hidden." },
  { key: "live", label: "Live", line: "Guests see it." },
  { key: "owned", label: "Owned", line: "Someone proved they run it." },
  { key: "signed", label: "Commerce signed", line: "The owner accepted the Commerce terms." },
  { key: "stripe", label: "Stripe connected", line: "It takes cards and is paid out." },
  { key: "selling", label: "Sells", line: "Guests buy its vouchers." },
];
const LIFE_SIDE: Step[] = [
  { key: "disabled", label: "Disabled", line: "Hidden: Google said it closed, or a person hid it." },
  { key: "closed", label: "Closed", line: "Mesita closed it: hidden, sells nothing. Reads Disabled here." },
  { key: "deleted", label: "Deleted", line: "Archived for good; only a place that never signed." },
];

const PROFILE: Step[] = [
  { key: "building", label: "Building", line: "The first build runs; guests can't see it yet." },
  { key: "live", label: "Live", line: "Guests see it on Mesita." },
];
const PROFILE_SIDE: Step[] = [
  { key: "rebuilding", label: "Rebuilding", line: "A build runs; the profile changes when it ends." },
  ...LIFE_SIDE,
];

const OWNERSHIP: Step[] = [
  { key: "unclaimed", label: "Unclaimed", line: "Nobody has claimed it." },
  { key: "pending", label: "Claim pending", line: "Someone asked; Mesita decides." },
  { key: "owned", label: "Owned", line: "Claimed and verified." },
];

const STRIPE: Step[] = (["None", "Onboarding", "In review", "Connected"] as StripeState[]).map((s) => ({
  key: s,
  label: s,
  line: STRIPE_DETAIL[s],
}));
const STRIPE_SIDE: Step[] = (["Action needed", "Payouts paused", "Restricted", "New owner"] as StripeState[]).map((s) => ({
  key: s,
  label: s,
  line: STRIPE_DETAIL[s],
}));

const COMMERCE: Step[] = [
  { key: "unsigned", label: "Not signed", line: "No Commerce account yet." },
  { key: "signed", label: "Signed", line: "Setting up: Stripe, a balance limit and a voucher switched on." },
  { key: "selling", label: "Active", line: "It sells vouchers." },
];
const COMMERCE_SIDE: Step[] = [
  { key: "paused", label: "Paused", line: "It sold and cannot now: Stripe, a new owner, the guarantor or Mesita." },
  { key: "terminated", label: "Terminated", line: "Ended for good; built and off until the contract text is published." },
];

const PREMIER: Step[] = [
  { key: "off", label: "No plan", line: "Ranked like any place." },
  { key: "on", label: "Premier", line: "A year of Premier: guests see its tag." },
];

/** The place's roads, from the place row and the three reads the List uses. */
export function LifecycleCards({ place }: { place: AdminPlace }) {
  const { owner, claims, payments } = usePlaceStateReads(place.id);

  const state = typeof place.state === "string" ? place.state : null;
  const profileNow: Now =
    state === null ? "failed" : state === "building" ? "building" : state === "active" ? "live" : state === "archived" ? "deleted" : "disabled";
  const rebuilding = place.content_state === "generating";

  const ownedRead: Read<"owned" | "pending" | "unclaimed"> =
    owner === null || (owner === false && claims === null)
      ? null
      : owner === undefined || (owner === false && claims === undefined)
        ? undefined
        : ownedState(Boolean(owner), (claims ?? 0) > 0);
  const ownershipNow = nowOf(ownedRead, (v) => v);

  const p = payments;
  const m = p ? moneyPlaceStates({ account: p.account, settings: p.settings, contract: p.contract ?? null, reservations: null }) : null;
  const stripeNow = nowOf(p, () => m!.stripe.chip);
  const signed = p?.contract?.signed === true;
  const selling = p?.vouchers_on_sale === true;
  // Paused: signed and taking cards once, and something now stops the sale.
  const paused = signed && !selling && ["new_owner", "guarantor", "paused", "limit"].includes(p?.vouchers_paused ?? "");
  const commerceNow = nowOf(p, () => (paused ? "paused" : selling ? "selling" : signed ? "signed" : "unsigned"));
  const commerceWhy = p && signed && !selling ? (VOUCHERS_PAUSED[p.vouchers_paused ?? ""] ?? "Signed, and not selling yet.") : null;

  const premierTier = typeof place.boost_tier === "number" ? place.boost_tier : null;
  const premierNow: Now = premierTier == null ? "failed" : premierTier > 0 ? "on" : "off";

  // The whole life: the furthest step reached with every step before it.
  const reached = [
    state !== null,
    state === "active",
    ownedRead === "owned",
    signed,
    m?.stripe.on === true,
    selling,
  ];
  const firstMissing = reached.findIndex((r) => !r);
  const furthest = firstMissing === -1 ? LIFE.length - 1 : firstMissing - 1;
  const lifeNow: Now =
    profileNow === "disabled" || profileNow === "deleted" ? profileNow : profileNow === "failed" || furthest < 0 ? "failed" : LIFE[furthest].key;

  return (
    <SectionCard title="Lifecycle" subtitle="Each road a place travels, in order. The black step is where this place is now; the states off the road sit under it.">
      <div className="mt-5 flex flex-col">
        <Road title="The whole life" steps={LIFE} side={LIFE_SIDE} now={lifeNow} />
        <Road title="Profile" steps={PROFILE} side={PROFILE_SIDE} now={profileNow} also={rebuilding ? "rebuilding" : null} />
        <Road title="Ownership" steps={OWNERSHIP} now={ownershipNow} />
        <Road title="Stripe Account" steps={STRIPE} side={STRIPE_SIDE} now={stripeNow} />
        <Road title="Commerce account" steps={COMMERCE} side={COMMERCE_SIDE} now={commerceNow} note={commerceWhy} />
        <Road title="Premier" steps={PREMIER} now={premierNow} />
      </div>
    </SectionCard>
  );
}

// ── One road ───────────────────────────────────────────────────────────────

/** One road: its steps as a track (across from `lg`, down below it), the
 *  step the place is on in black with a ring, the ones behind it filled, the
 *  ones ahead hollow. `also`: a side state that holds at the same time (a
 *  Rebuild runs on a live place). */
function Road({
  title,
  steps,
  side = [],
  now,
  also = null,
  note = null,
}: {
  title: string;
  steps: Step[];
  side?: Step[];
  now: Now;
  also?: string | null;
  note?: string | null;
}) {
  const at = steps.findIndex((s) => s.key === now);
  const offRoad = side.find((s) => s.key === now);
  const chip =
    now === "reading" ? "…" : now === "failed" ? "?" : [...steps, ...side].find((s) => s.key === now)?.label ?? "?";

  return (
    <div className="border-border/60 border-b py-5 first:pt-0 last:border-b-0 last:pb-0">
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <h3 className="text-foreground type-body font-semibold">{title}</h3>
          {note ? <p className="text-foreground/70 mt-1 type-label font-medium">{note}</p> : null}
        </div>
        <span
          className="bg-foreground text-paper inline-flex shrink-0 items-center rounded-full px-2.5 py-1 type-label font-semibold"
          aria-label={`${title}: ${chip}`}
        >
          {chip}
        </span>
      </div>

      <ol className="mt-4 flex flex-col lg:grid lg:auto-cols-fr lg:grid-flow-col" aria-label={title}>
        {steps.map((s, i) => {
          const current = i === at;
          const behind = at >= 0 && i < at;
          const last = i === steps.length - 1;
          return (
            <li key={s.key} aria-current={current ? "step" : undefined} className="relative flex gap-3 pb-5 last:pb-0 lg:flex-col lg:gap-2.5 lg:pr-4 lg:pb-0">
              {!last ? (
                <span
                  aria-hidden
                  className={cn(
                    "absolute top-6 bottom-0 left-[11px] w-0.5 lg:top-[11px] lg:right-0 lg:bottom-auto lg:left-6 lg:h-0.5 lg:w-auto",
                    behind ? "bg-foreground" : "bg-border",
                  )}
                />
              ) : null}
              <span
                aria-hidden
                className={cn(
                  "relative z-10 inline-flex size-6 shrink-0 items-center justify-center rounded-full type-meta font-semibold tabular-nums",
                  current
                    ? "bg-foreground text-paper ring-foreground/15 ring-4"
                    : behind
                      ? "bg-foreground text-paper"
                      : "border-border bg-card text-muted-foreground border-2",
                )}
              >
                {i + 1}
              </span>
              <div className="min-w-0 pt-0.5 lg:pt-0">
                <p className={cn("type-label font-semibold", current || behind ? "text-foreground" : "text-muted-foreground")}>
                  {s.label}
                  {current ? <span className="sr-only"> (now)</span> : null}
                </p>
                <p className="text-muted-foreground mt-0.5 type-meta leading-snug">{s.line}</p>
              </div>
            </li>
          );
        })}
      </ol>

      {side.length > 0 ? (
        <div className="mt-4 flex flex-wrap gap-2" aria-label={`${title}: off the road`}>
          {side.map((s) => {
            const on = s.key === offRoad?.key || s.key === also;
            return (
              <span
                key={s.key}
                title={s.line}
                aria-current={on ? "step" : undefined}
                className={cn(
                  "inline-flex items-center rounded-full px-3 py-1 type-meta font-semibold",
                  on ? "bg-foreground text-paper" : "border-border text-muted-foreground border border-dashed",
                )}
              >
                {s.label}
              </span>
            );
          })}
        </div>
      ) : null}
    </div>
  );
}
