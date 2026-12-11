"use client";

import { ScoresCard } from "./ScoresCard";
import { Braces, ChevronDown, Fingerprint } from "lucide-react";
import { type AdminPlace } from "../actions";
import { CopyIdButton, ReadField } from "@/components/ui/manage";
import { SpecialActionsCard } from "./SpecialActionsCard";
import { StateCard } from "./StateCard";
import { PlaceStatesCard } from "./PlaceStatesCard";
import { LinksFoundCard } from "./LinksFoundCard";
import { FoursquareCard } from "./FoursquareCard";
import { VisitingHoursCard } from "./VisitingHoursCard";
import { formatAbsoluteUtc } from "@/lib/format";

// Admin — the Mesita-internal tab (Pato, 2026-08-04).
//
// Admin — two boxes (Pato, 2026-10-13, MESITA-2176; Partnership States went
// with the MVP First Stage cut, MESITA-2115):
//   Profile States      Created · Pulsing · Enriching · Enriched · Premier ·
//                         Disabled (Selected died, MESITA-2925). A place is
//                         enriching or enriched. There is no step ladder.
//   Place States        Owned · Stripe · Reservations · Cash
//                         Payments · Mesita Payments
//                         · Mesita Prepayments (MESITA-3588, docs/atlas/place-states.md).
//   Links Found         Google · Instagram · Facebook · Foursquare · Uber
//                         Eats · OpenTable · Website ·
//                         WhatsApp (MESITA-4551, MESITA-4569).
//                         Yes or no. Stars and follower counts are display.
// Reports and Enrichment left this tab (MESITA-4551, Pato: "remove reports
// from there"; "remove enrichment box, with special actions is enough").
// Then the rest:
//   Special actions  Enrich · Update Google · Update Reviews · Enable ·
//                    Disable, the five staff writes (MESITA-3159)
//   Vectors / Metadata (UID & audit). The SERP Summary box went with the
//   enrichment stage path (MESITA-2424): Render never stored the summary.
// Verification (claim requests, MESITA-3157) is a card in the same columns;
// who runs the place is Settings'. Actions lives on Profile, for staff
// (MESITA-3205); the place's view and like counts are on Views (MESITA-3222).

/** The tab's masonry across the whole page (MESITA-5337): one column, two
 *  from lg and never more (Pato, 2026-11-30, MESITA-5350: "use two columns
 *  here, not four"), its cards never split. The tab's loading.tsx lays its
 *  cards out in it too. */
export const ADMIN_COLUMNS_CLASS =
  "columns-1 gap-4 pb-8 [&>section]:mb-4 [&>section]:break-inside-avoid [&>details]:mb-4 [&>details]:break-inside-avoid lg:columns-2 lg:gap-5 lg:pb-10 lg:[&>section]:mb-5 lg:[&>details]:mb-5";

/** `children`: cards the page adds to the same masonry (Verification,
 *  MESITA-3159: "keep the three columns"). */
export function AdminSection({ place, children }: { place: AdminPlace; children?: React.ReactNode }) {
  return (
    // Same masonry as the Place tab — columns pack top-down (MESITA-399).
    <div className={ADMIN_COLUMNS_CLASS}>
      {/* Scores first (Pato, 2026-11-21, MESITA-4556: "MOVE SCORES TO
          ADMIN"); it was the first card on Profile (MESITA-4515). */}
      <ScoresCard place={place} />
      <StateCard place={place} />
      {/* key remounts the reads when the operator switches places. */}
      <PlaceStatesCard key={`place-states-${place.id}`} place={place} />
      {/* Enrich · Fast Update · Deep Update · Enable · Disable (MESITA-3159, MESITA-3934). */}
      <SpecialActionsCard place={place} />
      <LinksFoundCard place={place} />
      {/* What Foursquare says about the matched place (MESITA-4552). */}
      <FoursquareCard place={place} />
      {/* When guests come, hour by hour, in Rush units (MESITA-5364); feeds Timing. */}
      <VisitingHoursCard place={place} />
      {children}
      <EmbeddingCard place={place} />
      <MetaCard place={place} />
    </div>
  );
}

// No updated_by column exists, so attribute the last write by proximity: the
// Enricher's final write stamps enriched_at and bumps updated_at in the same
// statement — a tiny gap means the AI wrote last; anything later is a human
// edit (admin / business save).
function lastUpdatedBy(place: AdminPlace): "ai" | "human" | null {
  if (!place.updated_at) return null;
  if (!place.enriched_at) return "human";
  const updated = new Date(place.updated_at).getTime();
  const enriched = new Date(place.enriched_at).getTime();
  if (Number.isNaN(updated) || Number.isNaN(enriched)) return null;
  return updated - enriched <= 90_000 ? "ai" : "human";
}

// Metadata — UID & audit trail only (MESITA-1320). Open by default
// (MESITA-588); collapsible.
function MetaCard({ place }: { place: AdminPlace }) {
  const by = lastUpdatedBy(place);
  return (
    <details
      className="border-border bg-card shadow-card group rounded-2xl border"
      open
    >
      <summary className="flex cursor-pointer list-none items-center gap-3 p-5 sm:p-6 [&::-webkit-details-marker]:hidden">
        <span className="bg-muted text-muted-foreground inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl">
          <Fingerprint className="h-4 w-4" />
        </span>
        <div className="min-w-0 flex-1">
          <h2 className="font-display text-base font-semibold tracking-tight">
            Metadata
          </h2>
          <p className="text-muted-foreground mt-0.5 text-xs leading-relaxed">
            UID & audit trail.
          </p>
        </div>
        <ChevronDown
          className="text-muted-foreground h-4 w-4 shrink-0 transition-transform group-open:rotate-180"
          aria-hidden
        />
      </summary>
      <div className="border-border/60 flex flex-col gap-4 border-t px-5 pb-5 sm:px-6 sm:pb-6">
        <ReadField label="UID" boxed>
          <span className="flex min-w-0 flex-1 items-center justify-between gap-2">
            <code className="min-w-0 truncate font-mono type-label">
              {place.id}
            </code>
            <span className="text-muted-foreground shrink-0 text-xs">
              <CopyIdButton id={place.id} />
            </span>
          </span>
        </ReadField>
        <ReadField label="Created at" boxed>
          {place.created_at ? formatAbsoluteUtc(place.created_at) : "—"}
        </ReadField>
        <ReadField label="Updated at" boxed>
          <span className="flex min-w-0 flex-wrap items-center gap-1.5">
            {place.updated_at ? formatAbsoluteUtc(place.updated_at) : "—"}
            {by != null && (
              <span
                className={
                  "inline-flex items-center rounded-full px-2 py-0.5 type-meta font-semibold " +
                  (by === "ai"
                    ? "bg-muted text-foreground"
                    : "bg-card text-muted-foreground border-border/70 border")
                }
              >
                by {by === "ai" ? "Enricher (AI)" : "human"}
              </span>
            )}
          </span>
        </ReadField>
      </div>
    </details>
  );
}

function parseEmbeddingVector(raw: AdminPlace["embedding"]): number[] | null {
  if (Array.isArray(raw)) {
    const nums = raw.map((n) => Number(n));
    return nums.every((n) => Number.isFinite(n)) ? nums : null;
  }
  if (typeof raw !== "string" || !raw.trim()) return null;
  const inner = raw.trim().replace(/^\[/, "").replace(/\]$/, "");
  if (!inner) return null;
  const nums = inner.split(",").map((s) => Number(s.trim()));
  return nums.every((n) => Number.isFinite(n)) ? nums : null;
}

// Embedding — the Semantic Summary + the vector it embeds to (MESITA-720).
//
// WHICH ENTITY IS VECTORIZED (Pato asked, MESITA-1161): the PLACE, and only
// the place. `_shared/integrations/openai/embeddings-vector.ts::placeEmbeddingFacts` builds the
// source from name · category · zone/city · address · price level · Description —
// all `places` columns — and the vector lands on `places.embedding` beside
// `embedding_source_text`. The write goes through
// the `profiles` view because that is the write door, NOT because a profile
// or the place row is what gets embedded: no state, content_state or
// business_state is in the vector. That is deliberate — operating state
// changes weekly and would poison a semantic index that answers "what is this
// place like".
//
// NOTE: the Semantic Summary is NOT the Presentation. The Presentation is the
// human-readable profile copy a GUEST reads (`places.description`); the
// Semantic Summary is a separate, super-concise text purpose-built for
// semantic search, and the only one the INDEX reads. Two of the three
// enrichment texts named in `_shared/enrich/crenup-ladder.ts`, never collapsed.
// Written on create + on profile update. Open by default; collapsible like
// Metadata.
// Hard ceiling for the Semantic Summary — must stay in lockstep with
// ENRICH_FIELD_LIMITS.embeddingSourceText (supabase `_shared/enrich/enrich-field-limits.ts`).
const EMBEDDING_SOURCE_TEXT_MAX_WORDS = 60;

function EmbeddingCard({ place }: { place: AdminPlace }) {
  const summary = (place.embedding_source_text ?? "").trim();
  const wordCount = summary ? summary.split(/\s+/).filter(Boolean).length : 0;
  const vector = parseEmbeddingVector(place.embedding);
  const preview = vector?.slice(0, 24) ?? null;
  const dims = vector?.length ?? 0;
  return (
    <details
      className="border-border bg-card shadow-card group rounded-2xl border"
      open
    >
      <summary className="flex cursor-pointer list-none items-center gap-3 p-5 sm:p-6 [&::-webkit-details-marker]:hidden">
        <span className="bg-muted text-muted-foreground inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl">
          <Braces className="h-4 w-4" />
        </span>
        <div className="min-w-0 flex-1">
          <h2 className="font-display text-base font-semibold tracking-tight">
            Vectors
          </h2>
          <p className="text-muted-foreground mt-0.5 text-xs">
            One vector — the Semantic Summary.
          </p>
        </div>
        <ChevronDown
          className="text-muted-foreground h-4 w-4 shrink-0 transition-transform group-open:rotate-180"
          aria-hidden
        />
      </summary>
      <div className="border-border/60 flex flex-col gap-4 border-t px-5 pb-6 sm:px-6 sm:pb-8">
        <ReadField
          label={`Semantic Summary${summary ? ` \u00b7 ${wordCount}/${EMBEDDING_SOURCE_TEXT_MAX_WORDS} words` : ""}`}
          boxed
        >
          {summary ? (
            <span className="text-sm leading-relaxed whitespace-pre-wrap">{summary}</span>
          ) : (
            <span className="text-muted-foreground text-xs italic">
              Not written yet — produced on create and whenever the profile changes.
            </span>
          )}
        </ReadField>
        <ReadField label="Summary vector" boxed>
          {vector && preview ? (
            <code className="text-muted-foreground break-all font-mono type-meta leading-snug">
              [{preview.map((n) => n.toFixed(4)).join(", ")}
              {dims > preview.length ? `, \u2026 +${dims - preview.length} dims` : ""}]
            </code>
          ) : (
            <span className="text-muted-foreground text-xs italic">
              No summary vector yet — produced from the Semantic Summary above.
            </span>
          )}
        </ReadField>
        <ReadField label="Model" boxed>
          <span className="text-muted-foreground type-label tabular-nums">
            text-embedding-3-small{dims ? ` \u00b7 ${dims}d` : " \u00b7 1536d"} \u00b7 locked, not a knob
          </span>
        </ReadField>
      </div>
    </details>
  );
}
