"use client";

// Admin › States › List (MESITA-7691, Pato 2026-12-22: "express that taxonomy
// and lifecycle somehow in the business console admin page"). Still one list
// (MESITA-7539), now read by box: Place · Profile · Team · Premier ·
// Commerce. Every state says its kind: a life cycle shows all its values in
// order with the one the place is on in ink, a switch reads On or Off, a
// fact reads its word, amount or date. Read-only; the writes are Special
// actions.
//
// The boxes, the words and the rules are @mesita/place-profile's
// `placeBoxes` (lib/place-boxes.ts), which the phone reads too
// (docs/places/place-states.md). A read still running says "…", one that
// failed "?", never a false no.

import type { AdminPlace } from "../actions";
import { isEnrichedPlace } from "@/lib/place-enriched";
import { cn } from "@/lib/utils";
import { placeBoxes, STATE_KIND_LABEL, type BoxState, type PlaceBoxesInput } from "@mesita/place-profile/lib/place-boxes";
import { type PlaceStateReads, usePlaceStateReads } from "./use-place-state-reads";

const text = (v: unknown): string | null => (typeof v === "string" && v.trim() !== "" ? v : null);

/** What `placeBoxes` reads, from the place row and the page's three reads. */
export function placeBoxesInput(place: AdminPlace, reads: PlaceStateReads, bidsLive: boolean): PlaceBoxesInput {
  const { owner, claims, payments: p } = reads;
  return {
    place: {
      state: text(place.state),
      content_state: text(place.content_state),
      business_state: text(place.business_state),
      business_state_at: text(place.business_state_at),
      built: isEnrichedPlace(place),
      built_at: text(place.enriched_at),
      premier_tier: typeof place.boost_tier === "number" ? place.boost_tier : null,
      reservations: typeof place.reservations_enabled === "boolean" ? place.reservations_enabled : null,
    },
    owner: owner ? { name: owner.name ?? owner.email ?? null } : owner,
    claims,
    payments: p
      ? {
          account: p.account,
          settings: p.settings,
          contract: p.contract ?? null,
          vouchers_on_sale: p.vouchers_on_sale,
          vouchers_paused: p.vouchers_paused,
          room_cents: p.stock?.room_cents ?? null,
          currency: p.currency,
        }
      : p,
    bidsLive,
  };
}

/** The one States list, a group of rows for each box. */
export function StatesByBox({ place, bidsLive }: { place: AdminPlace; bidsLive: boolean }) {
  const reads = usePlaceStateReads(place.id);
  const boxes = placeBoxes(placeBoxesInput(place, reads, bidsLive));
  return (
    <div className="mt-5 flex flex-col gap-8">
      {boxes.map((box) => (
        <section key={box.key} aria-label={box.title}>
          <div className="border-border border-b pb-3">
            <h3 className="text-foreground type-body font-semibold">{box.title}</h3>
            <p className="text-muted-foreground mt-0.5 type-label font-medium">{box.line}</p>
          </div>
          <div className="flex flex-col">
            {box.states.map((s) => (
              <BoxStateRow key={s.key} state={s} />
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}

/** One state: its name and kind, what it means now, and its chip. A life
 *  cycle draws every value under it, the current one in ink. */
function BoxStateRow({ state: s }: { state: BoxState }) {
  return (
    <div className="border-border/60 border-b py-4 last:border-b-0 last:pb-0">
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <p className="flex flex-wrap items-baseline gap-x-2">
            <span className="text-foreground/90 type-body font-medium">{s.name}</span>
            <span className="text-muted-foreground text-ds-caption-2 font-semibold">{STATE_KIND_LABEL[s.kind]}</span>
          </p>
          <p className="text-foreground/70 mt-1 type-label font-medium">{s.detail}</p>
        </div>
        <span
          className={cn(
            "inline-flex shrink-0 items-center rounded-full px-3 py-1 type-label font-semibold tabular-nums",
            s.on ? "bg-foreground text-paper" : "bg-muted text-muted-foreground",
          )}
          aria-label={`${s.name}: ${s.chip}`}
        >
          {s.chip}
        </span>
      </div>
      {s.values ? (
        <ol className="mt-3 flex flex-wrap items-center gap-x-1.5 gap-y-2" aria-label={`${s.name}: its values`}>
          {s.values.map((v, i) => {
            const current = v.key === s.now;
            return (
              <li key={v.key} className="flex items-center gap-1.5" aria-current={current ? "step" : undefined}>
                {i > 0 ? <span aria-hidden className="bg-border h-0.5 w-3" /> : null}
                <span
                  title={v.line}
                  className={cn(
                    "inline-flex items-center rounded-full px-3 py-1 text-ds-caption-2 font-semibold",
                    current ? "bg-foreground text-paper" : "border-border text-muted-foreground border",
                  )}
                >
                  {v.label}
                  {current ? <span className="sr-only"> (now)</span> : null}
                </span>
              </li>
            );
          })}
        </ol>
      ) : null}
    </div>
  );
}
