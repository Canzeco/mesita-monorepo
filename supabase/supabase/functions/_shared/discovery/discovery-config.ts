// Discovery config — the operator's half of the Discovery model (docs/discovery/
// admin-discovery.md, MESITA-2327).
//
// Keys: params · general · map · name · deep · chat · social.
// Admin: one page, seven cards (Score overlay · Lanes · Timing periods ·
// Feeds · Map · Search bars · Social, the console's PipelineBoxes.tsx); each
// card saves only its own slices.
//
//   params     The feed table (`params.feeds`, MESITA-7432): one row per feed,
//              Proximity · Map · City · Credits · Pay.
//   general    Discovery-wide. requireActive — the post-Google wipe
//              (discovery-general-gate.ts). No reviews floor: the
//              Popularity floor is the quality cut (MESITA-2721).
//   chat       The Chat Agent's system prompt. Blank → memo_config, then the
//              in-code persona (memo-prompt.ts).
//
// THE MODULES (MESITA-7032): this file holds the whole config's type, the
// `general`, `deep` and `chat` slices, the tolerant read and the loader. The
// other slices live beside it: `params` in discovery-feed-params.ts, `map` in discovery-map-config.ts, `name` in
// discovery-name-config.ts and `social` in discovery-social-config.ts.
//
// RETIRED WITH THE SWIPE DECK (MESITA-2328): `weights`, `weightsByMode`,
// `engines`, the `swipe` slice and the deck's shape numbers on `params`. The
// normalizer rebuilds the top level key by key, so a retired TOP-LEVEL key
// (`weights`, `weightsByMode`, `engines`, `swipe`) is dropped on the next
// save. `swipe` was a persisted key: it is dropped, never renamed. A retired
// key directly under `params` or `map` is NOT dropped by a save: see UNKNOWN
// KEYS SURVIVE below; only a migration deletes it. Inside a typed object the
// normalizer rebuilds (`params.feeds` and each row, `name`, `deep`, `general`, `social`) a retired field is
// dropped on the next save.
//
// RETIRED WITH LIST-PLACES' LISTED LANES (MESITA-2337): `filters`, the
// operator floor of the listed Mesita pool. Its last readers were the
// `{ lat, lng }` lane without `google: true` and the newest-first lane; the
// Area pipeline gates its own read (`mesitaPoolQuery`).
//
// RETIRED AS UNREAD (MESITA-2687): `params.modes` (the weights table: no view
// read it after MESITA-2516, and its stored Nearby row ranked Chat by distance
// alone), `map.supers` (every guest family is on; its keys and the Map's
// Nearby batteries were deleted by MESITA-2974) and
// `map.reloadMinKm` / `reloadMinSec` (the Map's distance gate, MESITA-2451).
//
// RETIRED WITH THE FOUR SOURCES (MESITA-2703): `map.googlePlaces`,
// `map.mapGooglePlaces`, `map.mesitaPlaces` (the 20/40/60 stops),
// `map.googleFill` (the two Google switches are Google's on/off),
// `params.proximity.reachKm` (the radius gates; the Proximity curve stopped
// reading it) and `params.selected` (the Area score is Proximity^a ×
// Popularity^b). Migration 20261023020000 strips them from the stored row.
// `params.proximity` came back with ONE field, `halfKm`, the reciprocal
// curve's distance for half credit (MESITA-2706); it became `radiusDivisor`,
// half credit at radius ÷ k (MESITA-2720), and a stored `halfKm` or
// `reachKm` was dropped on the next save.
//
// RETIRED WITH SELECTED (MESITA-2925): `map.selectedFactor`, the operator's
// Selected boost. Premier's factor is the row's paid tier, no knob. A save
// keeps the key under `map` (UNKNOWN KEYS SURVIVE); only a migration deletes it.
//
// RETIRED WITH THE MAP / CATALOG SPLIT (MESITA-2909): `map.mesitaPopular` and
// `map.mesitaClosest` (the two 20-place source switches), `map.catalogPlacesShown`
// (the Catalog returns the whole ranked list)
// and `params.proximity.radiusDivisor` (the Distance penalty: the Map has no
// Proximity, and the Catalog's is the log curve with `params.proximity.halfKm`,
// the half distance in km). `radiusDivisor` is dropped on the next save
// (`params.proximity` is rebuilt); the three `map` keys survive a save
// (UNKNOWN KEYS SURVIVE) until a migration deletes them.
//
// RETIRED AS ALWAYS ON (MESITA-2767): `name.fast.supers` and
// `name.deep.supers`, the Search bar's family switches. Nothing read them
// (every family rode every call), so an off switch lied to the operator.
// Migration 20261028233000 strips them from the stored row.

//
// ONE ROW PER FEED (MESITA-7432): `params.feeds` replaced `params.recipes`
// (ten lane rows) and `params.mix` (Temperature, ad cadence, the Premier
// multiplier). Both stay stored, read by nothing here, until a migration
// deletes them; `params.mix.growthWeightCap`, when set, is still read by the
// SQL ranks. A missing row or number reads the table in the code.
//
// UNKNOWN KEYS SURVIVE (H-2): under `params` and `map` the normalized object
// is the raw one with the typed keys overlaid, so a key this build does not
// know (a newer build's, or a retired one waiting for its migration) is never
// dropped by a read or a save.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { asRecord, bool, num } from "../core/config-coerce.ts";
import { errorMessage } from "../core/errors.ts";
import { CAPABILITY_DEFAULTS, type CapabilityStates, capabilitiesFrom } from "../core/capabilities.ts";
import { DEFAULT_SIGNAL_PARAMS, normalizeSignalParams, type OnClamp, type SignalParams, withoutPremier } from "./discovery-feed-params.ts";
import { DEFAULT_MAP, type MapConfig, normalizeMapConfig } from "./discovery-map-config.ts";
import { DEFAULT_NAME, type NameConfig, normalizeNameConfig } from "./discovery-name-config.ts";
import { DEFAULT_SOCIAL, normalizeSocialConfig, type SocialConfig } from "./discovery-social-config.ts";

/**
 * The Deep pipeline (MESITA-2327): open-ended discovery over Mesita Places by
 * the Description signal, called by Chat. `limit` caps the places handed to
 * Chat; `minSimilarity` is a floor on the Description score (0 = off).
 */
export type DeepConfig = {
  limit: number;
  minSimilarity: number;
};

export const DEEP_LIMIT_MIN = 1;
export const DEEP_LIMIT_MAX = 20;
export const DEFAULT_DEEP: DeepConfig = { limit: 5, minSimilarity: 0 };

/** Discovery-wide knobs. Only values that apply across engines belong here. */
export type GeneralConfig = {
  /**
   * Wipe out anything that is not Active. Active is the State-box fact:
   * `business_state === "OPERATIONAL"` on Mesita, Google's
   * `businessStatus` on a Google-only row. Unknown does not clear it — the
   * operator asked for only-active, and a place that cannot prove it is
   * open has not.
   */
  requireActive: boolean;
  /**
   * Home's temporary score overlay on each row's photo (MESITA-4449) is
   * drawn (MESITA-4757, Pato: "toggle if show score data on top of images
   * or if not"). Off unless set (MESITA-6748). Display only: it changes no
   * rank. The catalog EF sends it on every rank answer as `showScores`.
   */
  showScores: boolean;
  // `minReviews` retired (MESITA-2702), and `map.googleMinReviews` with it
  // (MESITA-2721): both dropped on the next Save, never renamed.
};

export type DiscoveryConfig = {
  params: SignalParams;
  general: GeneralConfig;
  map: MapConfig;
  name: NameConfig;
  deep: DeepConfig;
  chat: { prompt: string };
  /** Home › Social (MESITA-4572): how many of the newest events near the
   *  guest the all-places feed shows before it ends. Since MESITA-5588 it
   *  also holds the three parameters that rank a place's likers. */
  social: SocialConfig;
  /** Set only by the serving loader when Capabilities hides Premier
   *  (MESITA-7700): the feed rows already read ×1 with no slot, and a map
   *  dot wears no Premier colour. Never stored. */
  premierHidden?: true;
};

/** Ceiling for discovery_config.chat.prompt. The console textarea matches it. */
export const CHAT_PROMPT_MAX = 12_000;

export const DEFAULT_GENERAL: GeneralConfig = {
  // ON by default (Pato, 2026-08-29). A closed place is not a search
  // result, and the live blob predates the key — so the default is what
  // every surface reads until the operator says otherwise.
  requireActive: true,
  // OFF (MESITA-6748, Pato: "hide the scores, but in admin discovery keep
  // a switch"): the overlay is a debug readout, shown only once the
  // operator turns Admin › Discovery › Score overlay on.
  showScores: false,
};

export const DISCOVERY_DEFAULTS: DiscoveryConfig = {
  params: DEFAULT_SIGNAL_PARAMS,
  general: DEFAULT_GENERAL,
  map: DEFAULT_MAP,
  name: DEFAULT_NAME,
  deep: DEFAULT_DEEP,
  chat: { prompt: "" },
  social: DEFAULT_SOCIAL,
};

/** What a failed config read serves: the defaults, the score overlay OFF
 *  (pinned here too, so a later default change cannot show it on a read
 *  error). */
export const DISCOVERY_READ_FAILED: DiscoveryConfig = {
  ...DISCOVERY_DEFAULTS,
  general: { ...DEFAULT_GENERAL, showScores: false },
};

export function normalizeDeepConfig(raw: unknown): DeepConfig {
  const r = (raw ?? {}) as Record<string, unknown>;
  return {
    limit: Math.round(num(r.limit, DEFAULT_DEEP.limit, DEEP_LIMIT_MIN, DEEP_LIMIT_MAX)),
    minSimilarity: Math.round(num(r.minSimilarity, DEFAULT_DEEP.minSimilarity, 0, 1) * 100) / 100,
  };
}

/** The reason a SAVED chat prompt is refused, or null. A save over
 *  `CHAT_PROMPT_MAX` is 400, not silently cut; `normalizeChatPrompt` keeps its
 *  slice for rows read back. */
export function chatPromptError(raw: unknown): string | null {
  const prompt = asRecord(raw).prompt;
  if (typeof prompt === "string" && prompt.length > CHAT_PROMPT_MAX) {
    return `chat.prompt is ${prompt.length} characters; the limit is ${CHAT_PROMPT_MAX}`;
  }
  return null;
}

function normalizeChatPrompt(raw: unknown): string {
  if (typeof raw !== "string") return "";
  return raw.slice(0, CHAT_PROMPT_MAX);
}

function normalizeGeneralConfig(raw: unknown): GeneralConfig {
  const r = (raw ?? {}) as Record<string, unknown>;
  return {
    requireActive: bool(r.requireActive, DEFAULT_GENERAL.requireActive),
    showScores: bool(r.showScores, DEFAULT_GENERAL.showScores),
  };
}

/**
 * Tolerant read: any missing or invalid key falls back to its default, and
 * the top-level blob is rebuilt key by key, so a retired top-level key
 * (`weights`, `weightsByMode`, `engines`, `swipe`, MESITA-2328; `filters`,
 * MESITA-2337; the rails engine's `catalog`, MESITA-2923; `premier`, the
 * business plan prices, MESITA-5423) is ignored on read and dropped on the
 * next save rather than lingering in jsonb forever.
 *
 * Under `params` and `map` the raw object is spread first and the typed keys
 * overlaid (H-2, MESITA-4454): a key this build does not know survives a read
 * and a save, so an older build can never erase `params.feeds`,
 * and a retired key waits for the migration that deletes it.
 * `onClamp` hears every stored value the feed normalizer had to
 * replace (DX-f).
 */
export function normalizeDiscoveryConfig(raw: unknown, onClamp?: OnClamp): DiscoveryConfig {
  const r = asRecord(raw);

  return {
    params: { ...asRecord(r.params), ...normalizeSignalParams(r.params, onClamp) },
    general: normalizeGeneralConfig(r.general),
    map: { ...asRecord(r.map), ...normalizeMapConfig(r.map) },
    name: normalizeNameConfig(r.name),
    deep: normalizeDeepConfig(r.deep),
    chat: {
      prompt: normalizeChatPrompt(
        asRecord(r.chat).prompt,
      ),
    },
    social: normalizeSocialConfig(r.social),
  };
}

/** A config read with its row's `updated_at` (the rank response's
 *  `updatedAt`, DX-b) and every value the normalizer replaced. */
type LoadedDiscoveryConfig = {
  cfg: DiscoveryConfig;
  updatedAt: string | null;
  clamped: Array<{ key: string; raw: unknown }>;
  /** Admin console › Capabilities, from the same row (MESITA-7700). */
  capabilities: CapabilityStates;
};

/**
 * Load the live config, or the defaults if the row cannot be read.
 *
 * An engine must never fail to serve a deck because a config read failed —
 * falling back to defaults degrades the ordering, while throwing would empty
 * the guest's screen. The read error is logged, not raised. The fallback keeps
 * the score overlay off (`DISCOVERY_READ_FAILED`).
 */
export async function loadDiscoveryConfigWithMeta(
  admin: SupabaseClient,
): Promise<LoadedDiscoveryConfig> {
  const clamped: Array<{ key: string; raw: unknown }> = [];
  try {
    const { data, error } = await admin
      .from("app_config")
      .select("discovery_config, capabilities_config, updated_at")
      .eq("id", 1)
      .maybeSingle();
    if (error) {
      console.error("[discovery-config] read:", error.message);
      return { cfg: DISCOVERY_READ_FAILED, updatedAt: null, clamped, capabilities: CAPABILITY_DEFAULTS };
    }
    const row = (data ?? null) as { discovery_config?: unknown; capabilities_config?: unknown; updated_at?: unknown } | null;
    const stored = normalizeDiscoveryConfig(row?.discovery_config, (key, raw) => clamped.push({ key, raw }));
    const capabilities = capabilitiesFrom(row?.capabilities_config);
    return {
      capabilities,
      // Capabilities › Premier off (MESITA-7700): Discovery ranks as if no
      // place were Premier. One read, the row it already takes.
      cfg: servedDiscoveryConfig(stored, capabilities.premier),
      updatedAt: typeof row?.updated_at === "string" ? row.updated_at : null,
      clamped,
    };
  } catch (e) {
    console.error("[discovery-config] read threw:", errorMessage(e));
    return { cfg: DISCOVERY_READ_FAILED, updatedAt: null, clamped, capabilities: CAPABILITY_DEFAULTS };
  }
}

/** The config Discovery serves: the stored one, or with Premier hidden. */
export function servedDiscoveryConfig(stored: DiscoveryConfig, premierOn: boolean): DiscoveryConfig {
  return premierOn ? stored : { ...withoutPremier(stored), premierHidden: true };
}

/** `loadDiscoveryConfigWithMeta` for a caller that needs the config only. */
export async function loadDiscoveryConfig(
  admin: SupabaseClient,
): Promise<DiscoveryConfig> {
  return (await loadDiscoveryConfigWithMeta(admin)).cfg;
}
