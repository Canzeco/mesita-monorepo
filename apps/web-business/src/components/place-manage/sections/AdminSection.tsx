"use client";

import { ScoresCard } from "./ScoresCard";
import { Braces, ChevronDown, Fingerprint } from "lucide-react";
import { type AdminPlace } from "../actions";
import { CopyIdButton, ReadField } from "@/components/ui/manage";
import { SpecialActionsCard } from "./SpecialActionsCard";
import { CheckCircleIcon } from "@phosphor-icons/react/dist/ssr";
import { SectionCard } from "@/components/ui/manage";
import { ProfileStateRows } from "./StateRows";
import { PlaceStateRows } from "./PlaceStateRows";
import { GoogleIdCard } from "./GoogleIdCard";
import { FoursquareCard } from "./FoursquareCard";
import { VisitingHoursCard } from "./VisitingHoursCard";
import { formatAbsoluteUtc } from "@/lib/format";
import Link from "next/link";
import { adminHref, type AdminView } from "@/lib/routes";
import { pillClass } from "@/lib/ui-classes";
import { LifecycleCards } from "./LifecycleCards";

// Admin — the Mesita-internal tab (Pato, 2026-08-04), its cards by sub-page
// (MESITA-7260, docs/business-app/admin.md):
// (one topic each since MESITA-7476; the addresses keep their words; in the
// pills' order, MESITA-7689):
//   States   `status`: one list (MESITA-7539): Building · Pulsing · Rebuilding ·
//              Built · Premier · Disabled, then Owned · Stripe Account ·
//              Commerce account · Reservations · Pay Bill · Pay Bill by card ·
//              Small voucher · Big voucher · Bids (docs/places/place-states.md),
//              then Metadata (UID & audit)
//   Actions  `actions`: Special actions
//   Team     the page's own (Verification, then Team with the owner's Revoke)
//   Ranking  `scores`: Scores (Mesita popularity and its parts, MESITA-4556),
//              then Vectors (what semantic search reads)
//   Rush     `rush`: the Rush table
//   Sources  Google ID · Foursquare (no Links Found, MESITA-7539: the links
//              are on Profile › Links)
// No Data sub-page (MESITA-7689): its two cards are on States and Ranking.
// Reports and Enrichment left this tab (MESITA-4551, Pato: "remove reports
// from there"; "remove enrichment box, with special actions is enough").
// The place's view and like counts are on Views (MESITA-3222).

/** The tab's cards in one full-width column at every width (MESITA-6954,
 *  Pato 2026-12-14: "in general don't use two columns"; a two-column masonry
 *  before, MESITA-5350). The tab's loading.tsx lays its cards out in it too. */
const ADMIN_COLUMNS_CLASS = "flex flex-col gap-4 pb-8 lg:gap-5 lg:pb-8";

/** The sub-pages drawn here; Team is the page's own. */
export type AdminCardsView = Exclude<AdminView, "team">;

export function AdminSection({ place, view, bidsLive = false }: { place: AdminPlace; view: AdminCardsView; /** Mesita's `bids` flag. */ bidsLive?: boolean }) {
  return (
    <div className={ADMIN_COLUMNS_CLASS}>
      {view === "scores" ? (
        <>
          <ScoresCard place={place} />
          {/* The other thing Discovery reads about the place (MESITA-7689). */}
          <EmbeddingCard place={place} />
        </>
      ) : view === "rush" ? (
        <>
          {/* When guests come, hour by hour, in Rush units (MESITA-5364); feeds Timing. */}
          <VisitingHoursCard place={place} />
        </>
      ) : view === "actions" ? (
        <>
          {/* Enrich · Fast Update · Deep Update · Enable, Disable (MESITA-3159, MESITA-3934). */}
          <SpecialActionsCard place={place} />
        </>
      ) : view === "lifecycle" ? (
        <>
          <StatesTabs placeId={place.id} view={view} />
          {/* The same states drawn as roads (MESITA-7564). key remounts the reads per place. */}
          <LifecycleCards key={`lifecycle-${place.id}`} place={place} />
        </>
      ) : view === "status" ? (
        <>
          <StatesTabs placeId={place.id} view={view} />
          {/* One list (MESITA-7539): the profile's states, then the business's. */}
          <SectionCard icon={<CheckCircleIcon size={20} />} title="States">
            <div className="mt-5 flex flex-col">
              <ProfileStateRows place={place} />
              {/* key remounts the reads when the operator switches places. */}
              <PlaceStateRows key={`place-states-${place.id}`} place={place} bidsLive={bidsLive} />
            </div>
          </SectionCard>
          {/* What the place is, to the database (MESITA-7689). */}
          <MetaCard place={place} />
        </>
      ) : view === "sources" ? (
        <>
          {/* The Google listing it is tied to, and staff's way to set it (MESITA-7107). */}
          <GoogleIdCard key={`google-id-${place.id}`} place={place} />
          {/* What Foursquare says about the matched place (MESITA-4552). */}
          <FoursquareCard place={place} />
        </>
      ) : null}
    </div>
  );
}

// No updated_by column exists, so attribute the last write by proximity: the
// Enricher's final write stamps enriched_at and bumps updated_at in the same
// statement — a tiny gap means the AI wrote last; anything later is a human
// edit (admin / business save).
/** States' two sub-pages (MESITA-7564): the List and the Lifecycle, a
 *  smaller row of pills under Admin's, at every width. */
function StatesTabs({ placeId, view }: { placeId: string; view: "status" | "lifecycle" }) {
  const tabs = [
    ["status", "List"],
    ["lifecycle", "Lifecycle"],
  ] as const;
  return (
    <nav aria-label="States" className="border-border bg-card flex w-fit gap-0.5 rounded-full border p-1">
      {tabs.map(([k, label]) => (
        <Link key={k} href={adminHref(placeId, k)} aria-current={k === view ? "page" : undefined} className={pillClass(k === view)}>
          {label}
        </Link>
      ))}
    </nav>
  );
}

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
          <h2 className="font-display text-ds-callout font-semibold tracking-tight">
            Metadata
          </h2>
          <p className="text-muted-foreground mt-0.5 text-ds-caption-1 leading-relaxed">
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
            <span className="text-muted-foreground shrink-0 text-ds-caption-1">
              <CopyIdButton id={place.id} />
            </span>
          </span>
        </ReadField>
        <ReadField label="Created at" boxed>
          {place.created_at ? formatAbsoluteUtc(place.created_at) : "—"}
        </ReadField>
        <ReadField label="Updated at" boxed>
          <span className="flex min-w-0 flex-wrap items-center gap-2">
            {place.updated_at ? formatAbsoluteUtc(place.updated_at) : "—"}
            {by != null && (
              <span
                className={
                  "inline-flex items-center rounded-full px-2 py-0.5 text-ds-caption-2 font-semibold " +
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
          <h2 className="font-display text-ds-callout font-semibold tracking-tight">
            Vectors
          </h2>
          <p className="text-muted-foreground mt-0.5 text-ds-caption-1">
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
            <span className="text-ds-subhead leading-relaxed whitespace-pre-wrap">{summary}</span>
          ) : (
            <span className="text-muted-foreground text-ds-caption-1 italic">
              Not written yet — produced on create and whenever the profile changes.
            </span>
          )}
        </ReadField>
        <ReadField label="Summary vector" boxed>
          {vector && preview ? (
            <code className="text-muted-foreground break-all font-mono text-ds-caption-2 leading-snug">
              [{preview.map((n) => n.toFixed(4)).join(", ")}
              {dims > preview.length ? `, \u2026 +${dims - preview.length} dims` : ""}]
            </code>
          ) : (
            <span className="text-muted-foreground text-ds-caption-1 italic">
              No summary vector yet — produced from the Semantic Summary above.
            </span>
          )}
        </ReadField>
        <ReadField label="Model" boxed>
          <span className="text-muted-foreground type-label tabular-nums">
            text-embedding-3-small{dims ? ` · ${dims}d` : " · 1536d"} · locked, not a knob
          </span>
        </ReadField>
      </div>
    </details>
  );
}
