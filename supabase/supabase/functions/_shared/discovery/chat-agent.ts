// THE CHAT AGENT'S SEARCH (MESITA-2339, MESITA-7163): above the pipelines,
// never beside them. One intent, which the model writes as the arguments of a
// tool (chat-tools.ts), becomes one list of places:
//
//   1. Invoke the pipelines that intent calls for, in parallel:
//        Name  a named place          → the Name pipeline: Google Text Search, Mesita-held places (MESITA-2896)
//        Area  families or "near me"  → the Area pipeline, every ready
//                                       Mesita place around the point
//        Deep  a qualitative need     → the Deep pipeline (Description)
//      With no usable intent, Deep runs on the query.
//   2. Merge fairly (round-robin across the pipelines that ran, so none is
//      starved), dedupe by place id (the first pipeline to find a place
//      keeps it, and borrows a later copy's About or distance) and stop at
//      the caller's limit.
//
// The agent calls pipelines through `ChatPipelines`; it holds no database
// client and never calls a source (Google, Mesita's tables, embeddings). A
// failed pipeline contributes nothing. Nothing here writes.

import { CATALOG_FAMILY_SLUGS } from "../places/catalog-families.ts";
import { familyGate } from "./area-score.ts";

export type ChatIntent = {
  /** A specific place the guest names, as they wrote it. */
  placeName: string | null;
  /** Guest families they ask for (the catalog family slugs). */
  families: string[];
  /** They mean around themselves ("near me", "close by", "por aquí"). */
  nearby: boolean;
  /** The qualitative need in their words ("quiet, good for a first date"). */
  qualitative: string | null;
};

export const NO_INTENT: ChatIntent = { placeName: null, families: [], nearby: false, qualitative: null };

type ChatPipelineKey = "name" | "area" | "deep";

/** One place a pipeline handed the agent, with the reason it is there. */
export type ChatPlace = {
  id: string;
  slug: string | null;
  name: string;
  address: string | null;
  familyKeys: string[];
  rating: number | null;
  reviewCount: number | null;
  /** The place's About, trimmed: the evidence the model may quote. */
  about: string | null;
  distanceKm: number | null;
  why: ChatPipelineKey;
};

/** The pipelines the agent may call. Production wiring lives in the EF. */
export type ChatPipelines = {
  name: (placeName: string) => Promise<ChatPlace[]>;
  area: (families: string[]) => Promise<ChatPlace[]>;
  deep: (text: string, families: string[]) => Promise<ChatPlace[]>;
  /** True when there is a point to search around (Area has an anchor). */
  hasAnchor: boolean;
};

type ChatAgentResult = {
  /** Which pipelines ran this turn, in merge order. */
  invoked: ChatPipelineKey[];
  places: ChatPlace[];
};

const TEXT_MAX = 200;

const FAMILY_SET = new Set<string>(CATALOG_FAMILY_SLUGS);

function cleanText(v: unknown): string | null {
  if (typeof v !== "string") return null;
  const t = v.replace(/\s+/g, " ").trim().slice(0, TEXT_MAX);
  return t.length >= 2 ? t : null;
}

/** Validates whatever the model returned into a ChatIntent: unknown
 *  families drop, strings are trimmed and capped, anything else is empty. */
export function parseChatIntent(raw: unknown): ChatIntent {
  if (!raw || typeof raw !== "object") return NO_INTENT;
  const r = raw as Record<string, unknown>;
  const families = Array.isArray(r.families)
    ? [...new Set(r.families.filter((f): f is string => typeof f === "string" && FAMILY_SET.has(f)))]
    : [];
  return {
    placeName: cleanText(r.placeName),
    families,
    nearby: r.nearby === true,
    qualitative: cleanText(r.qualitative),
  };
}

/** Which pipelines an intent calls for. Deep also runs when nothing else
 *  would, on the guest's own message. */
export function planChatTurn(intent: ChatIntent, hasAnchor: boolean): ChatPipelineKey[] {
  const plan: ChatPipelineKey[] = [];
  if (intent.placeName) plan.push("name");
  if (intent.families.length > 0 || (intent.nearby && hasAnchor)) plan.push("area");
  if (intent.qualitative || plan.length === 0) plan.push("deep");
  return plan;
}

async function soft(p: Promise<ChatPlace[]>, label: string): Promise<ChatPlace[]> {
  try {
    return await p;
  } catch (err) {
    console.error(`[chat-agent] ${label}:`, err instanceof Error ? err.message : err);
    return [];
  }
}

/** Round-robin across lists, so the last pipeline is never the one cut. */
function interleave(lists: ChatPlace[][]): ChatPlace[] {
  const out: ChatPlace[] = [];
  const longest = Math.max(0, ...lists.map((l) => l.length));
  for (let i = 0; i < longest; i++) {
    for (const list of lists) if (i < list.length) out.push(list[i]);
  }
  return out;
}

/** Dedupe by id: the first copy wins and borrows what a later one knows. */
function mergeUnique(places: ChatPlace[]): ChatPlace[] {
  const byId = new Map<string, ChatPlace>();
  for (const p of places) {
    if (!p.id) continue;
    const kept = byId.get(p.id);
    if (!kept) {
      byId.set(p.id, { ...p });
      continue;
    }
    if (kept.about === null && p.about !== null) kept.about = p.about;
    if (kept.distanceKm === null && p.distanceKm !== null) kept.distanceKm = p.distanceKm;
  }
  return [...byId.values()];
}

export async function runChatAgent(
  query: string,
  intent: ChatIntent,
  pipelines: ChatPipelines,
  limit: number,
): Promise<ChatAgentResult> {
  const cap = Math.max(1, Math.floor(limit));
  const plan = planChatTurn(intent, pipelines.hasAnchor);
  const families = intent.families;
  const results = await Promise.all(plan.map((key) => {
    if (key === "name") return soft(pipelines.name(intent.placeName!), "name");
    if (key === "area") return soft(pipelines.area(families), "area");
    // Deep embeds the guest's whole message, so the kind of place they named
    // shapes the meaning, and the Family gate applies when they asked for
    // one: a café never answers "sushi barato" as a fit.
    // The pipeline over-fetches and gates by Family itself; the gate here
    // keeps a pipeline that does not (a test double) from leaking a kind.
    return soft(pipelines.deep(query, families), "deep").then((list) =>
      families.length === 0 ? list : list.filter((p) => familyGate(p.familyKeys, families) === 1)
    );
  }));

  return { invoked: plan, places: mergeUnique(interleave(results)).slice(0, cap) };
}
