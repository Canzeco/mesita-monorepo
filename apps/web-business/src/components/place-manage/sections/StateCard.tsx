"use client";

// Profile States — what comes from Google or Mesita (Pato, 2026-10-13,
// MESITA-2176; Selected died and Boost became Premier in MESITA-2925; Owned
// moved to Place States, MESITA-3588, docs/atlas/place-states.md):
//
//   Building · Pulsing · Rebuilding · Built · Premier · Disabled
//
// The same list as web-admin's (MESITA-6926): Create runs the whole build
// while the place is hidden (Building), a Rebuild replaces the profile only
// when it finishes (Rebuilding), and Built is a build that landed. Premier is the paid tier
// (`places.boost_tier`), read-only here. Disabled is read-only too: Enable
// and Disable are buttons in Special actions (MESITA-3159).
//
// What the business decides (Owned, Stripe, Reservations and
// the payment states) is Place States, PlaceStatesCard.tsx (MESITA-3588).
//
// This file renders Profile States. `StateRow` is the shared row shape.
//
//   Building   places.state = building — the first build runs, guests
//              can't see the place yet.
//   Pulsing    Google pulse — Google OPERATIONAL (not Crenup 1. Pulse)
//   Rebuilding a live run: `content_state = generating` (wire key `enriching`).
//   Built      a build landed — `enriched_at` set (wire key `enriched`,
//              MESITA-2154). A yes/no, not the 0–8 high-water; a build that
//              failed and fell back to the quick profile is no.
//   Disabled   places.state is not active — the operator's off switch
//
// OPERATING is Google's, not ours (MESITA-1239). It answers "does this business
// still exist and trade", which is a different question from Disabled ("can a
// guest reach it on Mesita") — a place can be OPERATIONAL in Google and
// disabled here, or enabled here and long dead. Since MESITA-4233 (Pato,
// 2026-11-17) Pulsing off IS a gate, one way: Google's CLOSED_* disables the
// place in the database (trigger pulsing_off_disables_the_place); Google
// saying OPERATIONAL again does not re-enable it — Enable is the operator's.
//
// NAMING (Pato, 2026-08-22 · renamed 2026-09-05, MESITA-1541). This box is
// State, and CRENUP names something else entirely: the enrichment machinery.
// One word, one meaning.
//
// It used to be Status, which collided with the old `projects.status`
// (lead/active/paused/archived) — and the collision was handled by each row's
// detail line naming the column value rather than by renaming the box. That
// compromise is over: the house word is STATE, and `status` survives only
// inside a payload we did not author (HTTP, Stripe, Google). MESITA-1542
// renamed the columns too, so `place.state` / `content_state` /
// `business_state` below mirror the schema exactly — one word, one meaning.

import { CheckCircleIcon } from "@phosphor-icons/react/dist/ssr";
import type { AdminPlace } from "../actions";
import { listedFromState } from "../place-header-state";
import { day } from "@/lib/format";
import { isEnrichedPlace } from "@/lib/place-enriched";
import { SectionCard } from "@/components/ui/manage";
import { premierTierChip, stateBoolChip } from "@/lib/state-vocabulary";
// States box (Pato, 2026-08-25): bools. Chips never repeat the row name.
//
//   Disabled   a guest cannot reach the place AT ALL. places.state = active
//              is what the consumer RLS policy places_select_public_visible
//              gates on — its content_state leg allows every label, so state
//              alone decides. Disabled is not a RUNG — nothing progresses
//              through it — but it is not a constant either: Disable writes
//              `paused` and every guest surface stops resolving it. Read it
//              from `state`, never from a merged overview `listed` flag that
//              can go stale after that write.


export function StateCard({ place }: { place: AdminPlace }) {
  // The pipeline facts ride on the super-admin overview payload. An
  // absent key means an older payload, not a "no": misreporting a real
  // place is worse than admitting the read failed.
  const listedFromRow = listedFromState(place.state);
  const listed: boolean | "unknown" =
    listedFromRow !== "unknown"
      ? listedFromRow
      : typeof place.listed === "boolean"
        ? place.listed
        : "unknown";
  const placeState = typeof place.state === "string" ? place.state : null;

  const building: boolean | "unknown" = placeState ? placeState === "building" : "unknown";
  const buildingDetail =
    building === "unknown"
      ? "Couldn't read the place's state."
      : building
        ? "The first build is running; guests can't see the place yet."
        : "Built and live — the first build ended.";
  const rebuilding = place.content_state === "generating";
  const rebuildingDetail = rebuilding
    ? "A Rebuild is running. Nothing is saved until it finishes."
    : "No run is in progress.";

  // Disabled is Listed turned over: true when the place is switched off.
  const disabled: boolean | "unknown" = listed === "unknown" ? "unknown" : !listed;

  const disabledDetail =
    disabled === "unknown"
      ? "Couldn't read the place's state."
      : placeState === "active"
        ? "Enabled — on every consumer surface, and in the discovery pool."
        : placeState
          ? `${placeState} — no guest surface resolves this place; the RLS policy stops the read.`
          : "No state on the row.";

  // ── Operating (MESITA-1239) — Google's word on the business itself.
  //
  // Three Google values plus silence, collapsed onto the row's tri-state:
  // OPERATIONAL is a yes, either CLOSED_* is a no, and an absent value is
  // "unknown" rather than a false no — the same rule Created and Disabled follow.
  // The chip is the bool; CLOSED_* wording stays in the detail line.
  const bizStatus = typeof place.business_state === "string"
    ? place.business_state
    : null;
  const operating: boolean | "unknown" = bizStatus === null
    ? "unknown"
    : bizStatus === "OPERATIONAL";
  // A liveness claim with no date reads as current however old it is, so the
  // row says when Google last told us.
  const operatingSeen = typeof place.business_state_at === "string"
    ? day(place.business_state_at)
    : null;
  const operatingDetail = bizStatus === null
    ? "Google has not reported a business status for this listing yet."
    : bizStatus === "OPERATIONAL"
      ? `Open and trading${operatingSeen ? ` (seen ${operatingSeen})` : ""}. Pulse can refresh this from Google.`
      : bizStatus === "CLOSED_TEMPORARILY"
        ? `Temporary close${operatingSeen ? ` (seen ${operatingSeen})` : ""} — a refurb or a seasonal break.`
        : `Permanently closed${operatingSeen ? ` (seen ${operatingSeen})` : ""}. Inactive.`;
  // Pulsing off disables the place (MESITA-4233); the detail says so.
  const pulsingOffNote = bizStatus !== null && bizStatus !== "OPERATIONAL"
    ? " Pulsing off disables the place on Mesita."
    : "";

  const enriched = isEnrichedPlace(place);
  const enrichedAt =
    typeof place.enriched_at === "string" && place.enriched_at.trim() !== ""
      ? place.enriched_at.slice(0, 10)
      : null;
  const enrichedDetail = enriched
    ? "A build completed" + (enrichedAt ? ` ${enrichedAt}.` : ".")
    : "No build has completed: the place shows its quick profile. Rebuild runs it again.";
  // Premier (MESITA-2925, was Boost — MESITA-2789, shown here since
  // MESITA-2795): paid visibility guests bought, read off `places.boost_tier`
  // (1 · 2 = Pro · Max). Read-only: payers manage it in the consumer
  // app; the Premier view lists them.
  const premierTier =
    typeof place.boost_tier === "number" ? place.boost_tier : null;
  const premier: boolean | "unknown" =
    premierTier == null ? "unknown" : premierTier > 0;
  const premierDetail =
    premier === "unknown"
      ? "Couldn't read the Premier tier."
      : premier
        ? `Premier ${premierTierChip(premierTier)}: guests pay for its visibility and see it marked Premier. Payers are on the Premier view.`
        : "Not Premier. Guests make a place Premier from its ⋯ menu.";

  return (
    <SectionCard
      icon={<CheckCircleIcon size={20} />}
      title="Profile States"
    >
      <div className="mt-5 flex flex-col">
        <StateRow
          name="Building"
          on={building === true}
          chip={stateBoolChip(building)}
          detail={buildingDetail}
        />
        <StateRow
          name="Pulsing"
          on={operating === true}
          chip={stateBoolChip(operating)}
          detail={operatingDetail + pulsingOffNote}
        />
        <StateRow
          name="Rebuilding"
          on={rebuilding}
          chip={stateBoolChip(rebuilding)}
          detail={rebuildingDetail}
        />
        <StateRow
          name="Built"
          on={enriched === true}
          chip={stateBoolChip(enriched)}
          detail={enrichedDetail}
        />
        <StateRow
          name="Premier"
          on={premier === true}
          chip={premierTierChip(premierTier)}
          detail={premierDetail}
        />
        <StateRow
          name="Disabled"
          on={disabled === true}
          chip={stateBoolChip(disabled)}
          detail={disabledDetail}
        />
      </div>
    </SectionCard>
  );
}


export function StateRow({
  name,
  on,
  chip,
  detail,
  action,
}: {
  name: string;
  on: boolean;
  /** `true`/`false`/`?`/`…` for bools, `0…n` for Requested, `0`/`1`/`2` for Promoted. */
  chip: string;
  detail: string;
  /** Control under the detail. Disabled is the operator write. */
  action?: React.ReactNode;
}) {
  return (
    <div className="border-border/60 flex items-start justify-between gap-4 border-b py-3.5 first:pt-0 last:border-b-0 last:pb-0">
      <div className="min-w-0">
        <span className="text-foreground/90 type-body font-medium">{name}</span>
        <p className="text-foreground/70 mt-1 type-label font-medium">{detail}</p>
        {action ? <div className="mt-2.5">{action}</div> : null}
      </div>
      <span
        className={
          "inline-flex shrink-0 items-center rounded-full px-2.5 py-1 type-label font-semibold tabular-nums " +
          (on ? "bg-muted text-foreground" : "bg-muted text-muted-foreground")
        }
        aria-label={`${name}: ${chip}`}
      >
        {chip}
      </span>
    </div>
  );
}
