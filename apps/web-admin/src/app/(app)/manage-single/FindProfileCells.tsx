"use client";

// Single Place › Find › a row's state cells: the general states (Premier as
// a tier), the Place States, and Views · Likes.

import { Fragment } from "react";
import { Chip, Td } from "@/components/admin-ui";
import { StatePill } from "@/app/(app)/manage-multiple/PlaceFacts";
import { factOn } from "@/app/(app)/manage-multiple/mesita-search-facts";
import { PlaceStateCells } from "@/app/(app)/manage-multiple/PlaceStateCells";
import {
  BAD_WHEN_TRUE,
  premierTierChip,
  GENERAL_STATE_FACTS,
  STATE_FACT_FALSE_TONE,
} from "@/lib/state-vocabulary";
import type { FindRow } from "./find-results";
import { GROUP_EDGE, STATE_CELL } from "./find-table-classes";

export function ProfileCells({ row, enrichingNow }: { row: FindRow; enrichingNow: boolean }) {
  const hit = row.placeHit;
  return (
    <>
      {GENERAL_STATE_FACTS.map((f) => (
        <Fragment key={f.key}>
          <Td className="whitespace-nowrap">
            {f.key === "enriching" && enrichingNow ? (
              <StatePill
                on={true}
                falseTone={STATE_FACT_FALSE_TONE[f.key]}
                badWhenTrue={BAD_WHEN_TRUE.has(f.key)}
              />
            ) : hit ? (
              <StatePill
                on={factOn(hit, f.key)}
                falseTone={STATE_FACT_FALSE_TONE[f.key]}
                badWhenTrue={BAD_WHEN_TRUE.has(f.key)}
              />
            ) : row.held ? (
              <StatePill on="unknown" />
            ) : (
              <Miss label={f.label} />
            )}
          </Td>
          {f.key === "enriched" ? (
            <Td className="whitespace-nowrap">
              {hit ? (
                <PremierPill tier={hit.boost_tier} />
              ) : row.held ? (
                <StatePill on="unknown" />
              ) : (
                <Miss label="Premier" />
              )}
            </Td>
          ) : null}
        </Fragment>
      ))}
      <PlaceStateCells
        hit={hit}
        className={STATE_CELL}
        edgeClassName={GROUP_EDGE}
        empty={(label) => (row.held ? <StatePill on="unknown" /> : <Miss label={label} />)}
      />
      {QUICK_STATS.map((q, i) => (
        <Td key={q.key} numeric className={`whitespace-nowrap ${i === 0 ? GROUP_EDGE : ""}`}>
          {hit ? (
            <StatCount value={hit[q.key]} label={q.label} />
          ) : row.held ? (
            <StatePill on="unknown" />
          ) : (
            <Miss label={q.label} />
          )}
        </Td>
      ))}
    </>
  );
}

/** Views · Likes (MESITA-2809): unique members who viewed / liked (saved)
 *  the place — the quick stats beside the states. Wire key `saved` is Likes. */
export const QUICK_STATS = [
  { key: "viewed", label: "Views" },
  { key: "saved", label: "Likes" },
] as const;

/** Premier is a tier, not a yes/no: Off · Premier · Max (Max only for old
 *  Max days). Off is the normal case, so it is muted rather than
 *  rose; a paid tier is green. */
function PremierPill({ tier }: { tier: number | null | undefined }) {
  const chip = premierTierChip(tier);
  if (chip === "?") return <StatePill on="unknown" />;
  return <Chip tone={tier ? "success" : "neutral"}>{chip}</Chip>;
}

function StatCount({ value, label }: { value: number | null | undefined; label: string }) {
  if (value == null) return <StatePill on="unknown" />;
  return (
    <span className="type-label font-semibold">
      <span className="sr-only">{label}: </span>
      {value}
    </span>
  );
}

function Miss({ label }: { label: string }) {
  return (
    <>
      <span aria-hidden="true" className="text-muted-foreground">
        —
      </span>
      <span className="sr-only">{label}: not on Mesita</span>
    </>
  );
}
