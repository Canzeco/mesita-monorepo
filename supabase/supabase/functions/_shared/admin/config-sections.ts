// _shared/admin/config-sections.ts — THE registry of admin config sections.
//
// Eight sections over seven jsonb columns on the public.app_config singleton
// (money_config holds two sections, `money` and `checkout_copy`), reached through exactly two edge functions (MESITA-1724):
//
//   POST admin-config-get     { }                  -> the Crenup payload
//                                 { section: "<key>" } -> that section
//   POST admin-config-update  { section: "<key>", expectedUpdatedAt, … }
//
// Every section's save carries the `updatedAt` the page loaded as
// `expectedUpdatedAt` and is written only if the row still has it: none is
// 409 `stampRequired()`, a stale one 409 `config_conflict` (MESITA-5979).
//
// Both are thin dispatchers: CORS, method, env, auth, super-admin, look the
// section up here, delegate. Everything a section does that is not "read the
// column / write the column" lives in its own module next to this one, so the
// per-section validation the twenty old functions carried MOVED rather than
// being flattened into one handler or dropped.
//
// The section key is the WIRE contract with apps/web-admin — there is no shared
// type across the package boundary (shared/ mirrors between web apps only, not
// into supabase), so config-section-callers.test.ts scans the console's source
// for these strings in both directions instead.
import { type SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { jsonError } from "../core/http.ts";
import {
  type ConfigSection,
  readSectionColumn,
  type SectionWriteContext,
  writeSectionColumn,
} from "./config-section-base.ts";
import { normalizeDiscoveryConfig } from "../discovery/discovery-config.ts";
import { readDiscoverySection, writeDiscoverySection } from "./config-section-discovery.ts";
import { normalizeEnrichmentConfig } from "../enrich/enrichment-config.ts";
import { writeEnricherSection } from "./config-section-enricher.ts";
import {
  checkoutCopySectionFrom,
  readCheckoutCopySection,
  writeCheckoutCopySection,
} from "./config-section-checkout-copy.ts";
import { editionConfigFrom } from "../edition/edition-config.ts";
import { readEditionSection, writeEditionSection } from "./config-section-edition.ts";
import {
  moneySectionFrom,
  readMoneySection,
  writeMoneySection,
} from "./config-section-money.ts";
import {
  readModelsSection,
  writeModelsSection,
} from "./config-section-models.ts";
import { pushSwitchesFrom } from "../notifications/policy.ts";
import {
  readNotificationsSection,
  writeNotificationsSection,
} from "./config-section-notifications.ts";
import {
  readReservationsSection,
  writeReservationsSection,
} from "./config-section-reservations.ts";

/** Raw jsonb through unchanged — the section's client owns the coercion. */
const asIs = (raw: unknown): unknown => raw ?? null;


export const CONFIG_SECTIONS: Record<string, ConfigSection> = {
  // ── Uniform read, own write ──────────────────────────────────────────────
  // The Discovery model's knobs (MESITA-2327): the page's cards' slices. The
  // write lays the console's blob over the stored one (`params` and `map`
  // merge, so no save erases a key it did not send) and requires
  // `expectedUpdatedAt`: a stale or missing one is 409 `config_conflict`
  // (MESITA-4454, MESITA-5631).
  discovery: {
    column: "discovery_config",
    normalize: normalizeDiscoveryConfig,
    read: readDiscoverySection,
    write: writeDiscoverySection,
  },
  //
  // controls · ojo · orders · visits · rewards left with the admin pages that
  // reached them (MESITA-2088, the MVP First Stage).

  // The old whole-blob money section left with Manage › Money (MESITA-3842);
  // `money` below is its narrower successor (MESITA-5556).

  // ── Own write: the validation the generic path cannot express ────────────
  // Flat body, per-key merge, ranged knobs and the image-funnel lock.
  enricher: {
    column: "enrichment_config",
    normalize: normalizeEnrichmentConfig,
    write: writeEnricherSection,
  },

  // ── Own read AND write ───────────────────────────────────────────────────
  // No normalizer: the raw blob or null beside updatedAt, rebuilt on write.
  models: {
    column: "models_config",
    normalize: asIs,
    readError: "models_config_get",
    read: readModelsSection,
    write: writeModelsSection,
  },
  // Read carries the needs-attention feed; write refuses rather than coerces.
  reservations: {
    column: "reservations_config",
    normalize: asIs,
    read: readReservationsSection,
    write: writeReservationsSection,
  },
  // Which events send a push (MESITA-5697): one switch per event type. Read
  // names each event and its default; write merges per switch, refuses an
  // unknown event type or a value that is not true or false, and requires
  // `expectedUpdatedAt`.
  notifications: {
    column: "notifications_config",
    normalize: pushSwitchesFrom,
    read: readNotificationsSection,
    write: writeNotificationsSection,
  },
  // Five keys of money_config (MESITA-5556): the buying pause, the pay
  // window, the express wallets and the two Pay Bill grace seconds. Write
  // merges per key, refuses a bad value and leaves the blob's other keys
  // (sending_live, the settle bounds) as stored.
  money: {
    column: "money_config",
    normalize: moneySectionFrom,
    read: readMoneySection,
    write: writeMoneySection,
  },
  // The no-refund statement and the invoice line on Buy Credits, in English
  // and Spanish (MESITA-5600): one key of money_config, `checkout_copy`.
  // Write merges per line and language, refuses empty or over-long text and
  // leaves every other key of the blob as stored.
  checkout_copy: {
    column: "money_config",
    normalize: checkoutCopySectionFrom,
    read: readCheckoutCopySection,
    write: writeCheckoutCopySection,
  },
  // The rules for what a person changes by hand (MESITA-6908): the photo and
  // text safety checks, the categories that refuse and the photo limits.
  // Read carries the ranges, the category list and the refusals trail; write
  // merges per key and refuses a bad value.
  edition: {
    column: "edition_config",
    normalize: editionConfigFrom,
    read: readEditionSection,
    write: writeEditionSection,
  },
};

export const CONFIG_SECTION_KEYS: string[] = Object.keys(CONFIG_SECTIONS)
  .sort();

function unknownSection(key: string): Response {
  return jsonError(
    `unknown config section "${key}" — expected one of ${
      CONFIG_SECTION_KEYS.join(", ")
    }`,
    400,
  );
}

/**
 * OWN properties only. `CONFIG_SECTIONS["__proto__"]` and
 * `CONFIG_SECTIONS["constructor"]` are truthy inherited objects, so a plain
 * `if (!section)` would wave them through to a handler with no `column` and
 * answer 500 on a malformed PostgREST select instead of naming the real
 * problem.
 */
function lookup(key: string): ConfigSection | null {
  return Object.hasOwn(CONFIG_SECTIONS, key) ? CONFIG_SECTIONS[key] : null;
}

/** `{ section: "<key>" }` on admin-config-get. */
export function readConfigSection(
  admin: SupabaseClient,
  key: string,
): Promise<Response> {
  const section = lookup(key);
  if (!section) return Promise.resolve(unknownSection(key));
  return (section.read ?? readSectionColumn)(admin, section);
}

/** `{ section: "<key>", … }` on admin-config-update. */
export function writeConfigSection(
  ctx: SectionWriteContext,
  key: string,
): Promise<Response> {
  const section = lookup(key);
  if (!section) return Promise.resolve(unknownSection(key));
  return (section.write ?? writeSectionColumn)(ctx, section);
}
