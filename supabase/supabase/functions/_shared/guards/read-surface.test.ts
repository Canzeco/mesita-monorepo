// MESITA-1718 — two ratchets on READS of doored tables.
//
// `write-surface.test.ts` ratchets WRITERS onto the six document doors.
// Nothing did the same for READS, and MESITA-1712 is what that costs:
// `stripe-webhook-handle-event/ticket-payment-intent.ts` selected the retired
// column `project_id` off `visit_tickets` with a raw `.from().select()`,
// PostgREST answered 42703 for the whole query — and the call destructured
// `{ data }` alone, so the error vanished. A null row then read exactly like
// "already closed by the synchronous path". The Mesita Payments reliability
// backstop silently never fired.
//
// Belt 1 — THE DOOR ALLOWLIST (this issue's Shape). Mirror findWriters: every
// `.from(T).select(...)` where T has a document door is frozen. A new file
// that reads a doored table raw fails CI until someone either goes through
// the door or justifies the exception. The list only shrinks. This is the
// general form: it does not care which column was renamed, only that a raw
// read of a doored table is a new exception someone has to justify.
// `renamed-column-refs.test.ts` pins the two names that are retired TODAY
// and goes blind the moment the next rename lands.
//
// The `project_id → place_id` remap lives ONLY inside reservation-doc.ts
// (ticket-doc.ts went with the ticket functions, MESITA-2090).
// `agent-tools.ts` does `fromPlaceIdRow` by hand and is named on its
// allowlist. Everyone else on the list is today's honest baseline, not a
// claim they have been migrated.
//
// Belt 2 — SWALLOWED ERRORS. Being on the right side of the remap and being
// able to see your own failure are different properties: `ticket-check.ts`
// remapped by hand and still destructured `{ data }` alone, so a failed
// lookup behind the staff ticket page said the code was not a ticket. The
// list only shrinks. The scan flags only the destructure that omits `error`;
// `const r = await …` and the builder shape are not guessed.
//
// Scan helpers duplicated from write-surface.test.ts on purpose — that
// file's internals are regression-pinned; extracting a shared scan module
// is separate follow-up work.

import { assertEquals } from "jsr:@std/assert@1";

const FUNCTIONS_DIR = new URL("../../", import.meta.url);

/** The document doors' tables, plus the `profiles` view every place read
 *  lands on. A door exists for these, which is what makes a raw read here a
 *  decision rather than the only option. */
const DOORED_TABLES = [
  "reservation_tickets",
  "place_profiles",
  "profiles",
  "places",
  "consumers",
] as const;

/** The doors themselves, and the compat shim. They read these tables because
 *  that is their job. */
const DOORS = [
  "_shared/reservations/reservation-doc.ts",
  "_shared/places/place-doc.ts",
  "_shared/consumers/consumer-doc.ts",
  "_shared/places/place-id.ts",
];

function relativeToFunctions(file: URL): string {
  const base = FUNCTIONS_DIR.pathname;
  const full = file.pathname;
  return full.startsWith(base) ? full.slice(base.length) : full;
}

async function* walk(dir: URL): AsyncGenerator<{ path: string; text: string }> {
  for await (const entry of Deno.readDir(dir)) {
    const child = new URL(entry.isDirectory ? `${entry.name}/` : entry.name, dir);
    if (entry.isDirectory) {
      yield* walk(child);
    } else if (entry.name.endsWith(".ts") && !entry.name.endsWith(".test.ts")) {
      yield { path: relativeToFunctions(child), text: await Deno.readTextFile(child) };
    }
  }
}

async function tsSources(): Promise<Array<{ path: string; text: string }>> {
  const out: Array<{ path: string; text: string }> = [];
  for await (const entry of Deno.readDir(FUNCTIONS_DIR)) {
    if (!entry.isDirectory) continue;
    for await (const f of walk(new URL(`${entry.name}/`, FUNCTIONS_DIR))) out.push(f);
  }
  return out;
}

/** Comments describe the very shapes this scans for — the bug's own postmortem
 *  quotes `{ data }` — so the scan reads code only. */
function stripLineComments(src: string): string {
  return src.split("\n").map((l) => l.replace(/\/\/.*$/, "")).join("\n");
}

/** Files that call `.select(` within a 2000-char forward window of `.from(T)`
 *  — same windowing as write-surface.test.ts findWriters. Deliberately
 *  imprecise: a write that returns columns via `.update().select()` counts,
 *  which is correct (it is still a raw `.from(T)`). */
async function findReaders(table: string): Promise<string[]> {
  const tablePattern = new RegExp(`\\.from\\(\\s*["']${table}["']\\s*\\)`, "g");
  const found = new Set<string>();
  for (const { path, text } of await tsSources()) {
    const src = stripLineComments(text);
    for (const m of src.matchAll(tablePattern)) {
      const window = src.slice(m.index ?? 0, (m.index ?? 0) + 2000);
      if (/\.select\s*\(/.test(window)) found.add(path);
    }
  }
  return [...found].sort();
}

function assertRatchet(table: string, found: string[], allowlist: string[]) {
  const extra = found.filter((f) => !allowlist.includes(f));
  const stale = allowlist.filter((f) => !found.includes(f));
  assertEquals(
    extra,
    [],
    `new raw reader(s) of ${table}: ${extra.join(", ")}\n\n` +
      `Go through the document door, or add the file to the allowlist with a ` +
      `comment saying why. A raw \`.from("${table}").select(...)\` does not ` +
      `run remapPlaceIdSelect / fromPlaceIdRow — that is how MESITA-1712 ` +
      `selected a retired column and heard nothing.`,
  );
  assertEquals(
    stale,
    [],
    `allowlist names a file that no longer reads ${table}: ${stale.join(", ")}\n\n` +
      `Delete these lines. An allowlist that only ever grows is the thing ` +
      `write-surface.test.ts already refuses to become.`,
  );
}

// ── Belt 1: raw readers of doored tables. Bootstrapped 2026-09-12 from a
// real findReaders() run on this branch, not hand-transcribed. ───────────

const RESERVATION_TICKET_READ_ALLOWLIST = [
  "_shared/reservations/agent-tools.ts", // remaps by hand (fromPlaceIdRow) — MESITA-1718 seed
  "_shared/admin/config-section-reservations.ts", // Needs attention: error checked, columns name no place_id (MESITA-4142)
  "_shared/reservations/reservation-doc.ts", // THE reservation door (writeReservation)
  // The guest's own ticket for the app's cancel / update / confirm doors,
  // error checked; columns name place_id directly (MESITA-2981).
  "_shared/reservations/reservation-owned.ts",
  "_shared/reservations/reservation-book.ts",
  "_shared/reservations/reservation-list.ts",
  // Manage › Reservations (MESITA-3960): every ticket, read-only, for the
  // admin list; columns name place_id directly, error checked.
  "_shared/admin/reservations-list.ts",
  // The calendar feed (MESITA-3954): the token owner's upcoming tables, the
  // same columns Upcoming lists minus notes and names. Error checked.
  "_shared/reservations/ical-feed.ts",
  // Me › Plan's "this month: N of cap" (MESITA-3870): a head-only count by
  // consumer_id, the same count create-reservation's cap runs. No place_id.
  "_shared/consumers/guest-plan.ts",
  "agent-reservation-get/index.ts",
  "_shared/reservations/retry-sweep.ts",
  "_shared/reservations/call-launch.ts",
  // The ticket a finished call belongs to, by conversation id; columns name
  // place_id directly, error checked (MESITA-3618).
  "_shared/reservations/reservation-call-outcome.ts",
];

Deno.test("RESERVATION READ: no new raw reader of reservation_tickets outside the allowlist", async () => {
  assertRatchet(
    "reservation_tickets",
    await findReaders("reservation_tickets"),
    RESERVATION_TICKET_READ_ALLOWLIST,
  );
});

const PLACE_PROFILE_READ_ALLOWLIST = [
  "_shared/reservations/agent-tools.ts",
  "_shared/places/place-name-door.ts",
  "_shared/enrich/crenup-report.ts",
  "_shared/places/field-correction-writer.ts", // read enrichment_sources before pin merge (MESITA-2029)
  "_shared/places/operator-fields.ts", // read enrichment_sources before the operator-mark merge (MESITA-2829)
  "_shared/enrich/enrich-start.ts", // the saved profile an Enrich run reads back, and its updated_at (MESITA-2420)
  "_shared/enrich/google-refetch.ts", // the phone, endpoint and pins the wrong-number refetch compares (MESITA-2420)
  "_shared/places/admin-google-place-update.ts", // enrichment_sources pins + the gallery length read (MESITA-2794)
  "_shared/enrich/smoke-enrich.ts", // the smoke fixture's id by its Google id (MESITA-2803)
  "_shared/enrich/agent-enrich.ts", // the agent Enrich's place ids by Google id (MESITA-3242)
  "_shared/reservations/reservation-confirm.ts", // lng only, for the on-the-spot confirm's reminder (MESITA-2981)
  "_shared/reservations/reservation-call-outcome.ts", // hours, lng, name, photos for a finished call's outcome (MESITA-3618)
  "_shared/admin/place-search.ts", // admin-places-search (MESITA-5448)
  // The place screen's one read, admin's and the Business app's (MESITA-3103).
  "_shared/places/place-overview.ts",
  // The place's raw profile picture pick after a save; the profiles view only
  // answers it coalesced with the cover (MESITA-3528).
  "_shared/places/place-update-apply.ts",
  "_shared/places/reviews-reload.ts", // business-place-reviews-reload (MESITA-5448)
  "_shared/places/reviews-update.ts", // Update Reviews' links read: google_place_id, instagram_url, facebook_url (MESITA-3159)
  "_shared/discovery/visiting-hours-build.ts", // the facts a Visiting hours table is built from, and the stored table (MESITA-5287)
  "_shared/enrich/foursquare-places.ts", // name, coordinates, address and the stored Foursquare id before a match or a popularity-only refresh (MESITA-4515)
  "_shared/places/place-scores.ts", // stars, review count, Google id and the saved Foursquare score for the Profile Scores box (MESITA-4515)
  "business-place-update/index.ts", // the links before a save, to run Update Reviews on a change (MESITA-3161)
  "_shared/business/payments-page.ts", // instagram_url only, the read-only Place Username on Offers (MESITA-4732)
  "_shared/reservations/place-reservable.ts", // the switch + number gate the Reserve doors share (MESITA-3622)
  "_shared/reservations/place-lane.ts", // agent-place-reservation-cancel's place check (MESITA-5448)
  "_shared/reservations/call-launch.ts",
  "_shared/enrich/foursquare-sync-run.ts", // ids of places with no Foursquare link, keyset by id, for the backfill (MESITA-4544)
  "_shared/places/deep-update-batch.ts", // ids keyset by id, then each one's Rush table source, for the Deep Update run (MESITA-5369)
  "_shared/admin/credit-lines-list.ts", // admin-credit-lines-list: name of each place with a Stripe account, Grant credit line's picker (MESITA-5409)
];

Deno.test("PLACE PROFILE READ: no new raw reader of place_profiles outside the allowlist", async () => {
  assertRatchet("place_profiles", await findReaders("place_profiles"), PLACE_PROFILE_READ_ALLOWLIST);
});

const PROFILES_READ_ALLOWLIST = [
  "_shared/discovery/name-pipeline.ts",
  // The Name pipeline's Google I/O: the Mesita row a Google hit resolves
  // onto, and its card (split out of name-pipeline.ts, MESITA-2987).
  "_shared/discovery/name-pipeline-google.ts",
  "_shared/places/create-place.ts",
  // Area's Mesita scope for the Chat Agent: the same pool query the
  // Map and the Feed run (MESITA-2339).
  "_shared/discovery/area-pipeline.ts",
  "_shared/places/place-embeddings.ts",
  "_shared/places/place-requests.ts",
  "_shared/places/place-slug.ts",
  "_shared/places/save-place.ts",
  // The AdminPlace read-back of set-place-active, set-place-listed and
  // delete-place (MESITA-2982).
  "_shared/places/admin-place.ts",
  // Activity › Feedback (MESITA-3024): place names only, for the admin's list of
  // guest reports. Read-only, error checked.
  "_shared/places/place-reports-handler.ts",
  // Social v1 (MESITA-2442): the place cards behind the feed, a person and
  // Saved, through the browse view so RLS keeps unlisted places out
  // (one module since MESITA-3042).
  "_shared/social/place-activity-read.ts",
  "_shared/admin/place-search.ts", // admin-places-search (MESITA-5448)
  // The place screen's one read, admin's and the Business app's (MESITA-3103).
  "_shared/places/place-overview.ts",
  "_shared/places/place-update-apply.ts", // the row read back on a Reset-only save (MESITA-2829); both save doors (MESITA-3103)
  "_shared/places/place-detail.ts", // consumer-place-get (MESITA-5448)
  "_shared/discovery/catalog-list.ts", // consumer-catalog-list (MESITA-5448)
  "_shared/discovery/map-list.ts", // consumer-places-list (MESITA-5448)
  // The Area pool's owned-row lookup by google_place_id, for both views (MESITA-2379).
  "_shared/discovery/discover-places.ts",
  // Stop reads content_state and enriched_at, and only to turn enriching off (MESITA-2221).
  "_shared/enrich/enrich-write.ts",
  // A refused Enrich start reads content_state and enriched_at to turn enriching off (MESITA-2420).
  "_shared/enrich/enrich-start.ts",
  // The Enrichment card's state: content_state and enriched_at (MESITA-2811, MESITA-2424).
  "business-place-enrichment-get/index.ts",
  // Premier (MESITA-2925, was Boost MESITA-1998): name, state and tier of the place a guest backs.
  "_shared/premier/boost.ts",
  // Wallet (MESITA-3097): the prepay place's state, currency and switch; the name and photo of each place a guest holds money at.
  "_shared/wallet/wallet.ts",
  // web-business (MESITA-3103): name and photo of the places a guest runs or
  // asked to run; the Claim search by name with the listing phone (masked
  // before it leaves); the phone match; the place names in the review queue.
  "_shared/business/identity.ts", // business-identity-get (MESITA-5448)
  "_shared/business/claim-search.ts",
  "_shared/business/place-verification.ts", // business-verification-request (MESITA-5448)
  // The claim call (MESITA-3127): the listing phone it dials, and the state.
  "_shared/business/place-code-call-start.ts",
  "business-verifications-list/index.ts",
  // The Pay tab's list (MESITA-3457): name, state, currency, coordinates and
  // tier of the places a guest holds credit at or can pay by card.
  "_shared/bills/pay-places-read.ts",
  // The Pay QR door (MESITA-3526): one place's name, anon client, for the sign-in title.
  "consumer-pay-place-name-get/index.ts",
  // A gift link before sign-in (MESITA-4229): one place's name, anon client, for the sign-in title.
  "_shared/wallet/gift-link-preview.ts",
  // The Visiting hours backfill (MESITA-5287): ids of ready places with no table.
  "_shared/discovery/visiting-hours-batch.ts", // admin-visiting-hours-build (MESITA-5448)
  // Admin › Offers' voucher sales by week (MESITA-5138): id and name of
  // every place that sold or disputed a voucher, for the table and the
  // alert.
  "_shared/admin/voucher-sales-read.ts", // admin-voucher-sales-get (MESITA-5448)
  // Admin › Money issues (MESITA-5413): id and name of each place with a
  // stuck or failed purchase or payment, for the table.
  "_shared/admin/money-issues-list.ts", // admin-money-issues-list (MESITA-5448)
];

Deno.test("PROFILES READ: no new raw reader of profiles outside the allowlist", async () => {
  assertRatchet("profiles", await findReaders("profiles"), PROFILES_READ_ALLOWLIST);
});

const PLACES_READ_ALLOWLIST = [
  "_shared/enrich/smoke-enrich.ts", // the smoke fixture's updated_at, its one-hour cooldown (MESITA-2803)
  "_shared/enrich/agent-enrich.ts", // each place's updated_at, the same one-hour cooldown (MESITA-3242)
  "_shared/enrich/google-refetch.ts", // content_state only: no refetch while an Enrich is in flight (MESITA-2420)
  "_shared/places/admin-google-place-update.ts", // content_state gate before Google refresh (MESITA-2737)
  "_shared/reservations/reservation-places.ts",
  "_shared/places/place-archive.ts", // admin-place-delete (MESITA-5448)
  "_shared/places/place-listed-handler.ts",
  "_shared/reservations/reservation-book.ts",
  "_shared/places/place-scores.ts", // boost_tier for the Premier row of the Profile Scores box (MESITA-4515)
  "_shared/core/test-guest.ts", // is_test_place only, error logged and refused (MESITA-4931)
  "_shared/social/share-place-ref.ts", // id only, by id or slug, for a share link's counts (MESITA-5060)
  // A paid add (MESITA-5180): creation_payment_id (not on the profiles view)
  // decides whether a found place is this payment's own, and the slug the
  // return screen opens. Errors throw.
  "_shared/places/place-create-payment.ts",
  "_shared/places/families-repick.ts", // families, texts and operator marks a family re-pick compares (MESITA-4238), with place_google and place_enrichment embedded (MESITA-5494)
  "_shared/places/place-doc.ts", // the write door's own guarded read-back and the category-before-Google read (MESITA-5494)
];

Deno.test("PLACE ROW READ: no new raw reader of places outside the allowlist", async () => {
  assertRatchet("places", await findReaders("places"), PLACES_READ_ALLOWLIST);
});

const CONSUMER_READ_ALLOWLIST = [
  "_shared/consumers/consumer-doc.ts", // THE consumer door
  // Manage › Consumers (MESITA-5386): every guest. Read-only.
  "_shared/admin/people-list.ts", // admin-consumers-list (MESITA-5448)
  // Single Place › Admin › Reports (MESITA-2686): first name and member
  // number of each reporting guest, error checked. Read-only.
  "_shared/places/place-reports-handler.ts",
  // Activity › Feedback › App feedback (MESITA-3029): the same first name and
  // member number for each guest who sent app feedback. Read-only.
  "_shared/consumers/app-feedback-list.ts", // admin-app-feedback-list (MESITA-5448)
  // Manage › Reservations (MESITA-3960): the same first name and member
  // number for each guest who asked for a table. Read-only, error checked.
  "_shared/admin/reservations-list.ts",
  "_shared/reservations/reservation-book.ts",
  // Me › Plan (MESITA-3870): the caller's OWN plan columns (PLAN_COLUMNS),
  // error checked. Writes go through the consumer_plan_sync RPC.
  "_shared/consumers/plan-read.ts", // consumer-plan-get
  "_shared/consumers/plan-checkout.ts", // consumer-plan-start
  "consumer-plan-cancel/index.ts",
  // The Reserve page's list (MESITA-3609): the caller's OWN first and last
  // name, the fallback for tickets booked before the typed name. Read-only,
  // error checked.
  "_shared/reservations/reservation-list.ts",
  "_shared/consumers/profile-read.ts", // consumer-profile-get
  "consumer-phone-signin/index.ts",
  "_shared/consumers/profile-update.ts", // consumer-profile-update
  "_shared/reservations/inbound-caller.ts", // agent-caller-identify (MESITA-5448)
  // web-business (MESITA-3103): the owner's row, created on first sign-in
  // through writeConsumer; names, phone, handle and member number of owners
  // and requesters for the super-admin review queue. Read-only, error checked.
  "_shared/business/business-request.ts",
  "_shared/business/place-access.ts",
  // MESITA-4823: the waiter's screen shows the guest's photo, first name, age
  // and sex ("Is this your guest?"). Read-only, error logged.
  "service-bill-get/index.ts",
  // Tickets › Gifts (MESITA-4036): the first name and photo of each friend a
  // gift went to or came from (every profile is public, MESITA-4690).
  // Read-only, error logged.
  "_shared/wallet/wallet-read.ts",
  // A gift link's card (MESITA-4363): the sender's first name and photo
  // (a closed account shows nothing; every profile is public, MESITA-4690).
  // Read-only, error logged.
  "_shared/wallet/gift-link-preview.ts",
  // Payment methods (MESITA-4526): the caller's OWN pay_method, the default
  // way to pay. Read-only, error logged (null falls back to the card).
  // Writes go through the consumer_set_pay_method RPC.
  "_shared/wallet/cards.ts",
  // The guest door (MESITA-4931): is_test_guest only, error logged.
  "_shared/core/test-guest.ts",
  // Social's Verified mark (MESITA-5296): ids whose instagram_proved_at is
  // set, for the rows a Social EF already holds. Read-only, error logged
  // (a failed read shows Not verified).
  "_shared/social/place-activity-read.ts",
];

Deno.test("CONSUMER READ: no new raw reader of consumers outside the allowlist", async () => {
  assertRatchet("consumers", await findReaders("consumers"), CONSUMER_READ_ALLOWLIST);
});

// ── Belt 2: a raw read of a doored table may not throw its error away ────

/**
 * Files where a raw read of a doored table is destructured WITHOUT `error`.
 *
 * That is MESITA-1712's exact shape and the only shape a text scan can call
 * with certainty: if the binding does not name `error`, the caller cannot see
 * the failure, whatever it does next.
 *
 *   const { data, error } = await …   fine
 *   const { data } = await …          SWALLOWED
 *
 * DELIBERATELY NOT FLAGGED: `const r = await …` (the check may be `r.error`
 * anywhere in scope) and the builder shape `let q = admin.from(…); … await q`
 * (the binding is not adjacent at all). Both are judgements a regex would be
 * guessing at, and a ratchet that guesses gets muted rather than fixed.
 *
 * That gap is not free, and it is worth naming what is in it rather than
 * implying the scan is complete. A builder-shaped count —
 * `let query = admin.from(T).select("id", { count: "exact" })`, awaited lines
 * later as `const { count } = await query` — is invisible here. On any error
 * `count` is null, `(count ?? 0) === 0` is true, and the caller reads "none"
 * where the truth was "could not ask". Reaching that shape needs a real
 * parse, not a wider window.
 *
 * The window is the statement: everything back to the previous `;` or block
 * brace. That is what keeps a destructure belonging to an EARLIER query from
 * being read as this one's.
 */
async function findSwallowedReads(): Promise<string[]> {
  const found = new Set<string>();
  for (const { path, text } of await tsSources()) {
    if (DOORS.includes(path)) continue;
    const src = stripLineComments(text);
    for (const table of DOORED_TABLES) {
      const from = new RegExp(`\\.from\\(\\s*["'\`]${table}["'\`]\\s*\\)`, "g");
      for (const m of src.matchAll(from)) {
        const at = m.index ?? 0;
        if (!/\.select\s*\(/.test(src.slice(at, at + 900))) continue; // a write, not a read

        // The nearest binding behind this `.from()`. NOT bounded by the
        // previous `{`: the destructure's OWN brace is behind the match, so a
        // brace-bounded window cuts the very pattern it is looking for.
        const back = src.slice(Math.max(0, at - 300), at);
        const bindings = [
          ...back.matchAll(/(?:const|let)\s*\{([^}]*)\}\s*=\s*await\b/g),
        ];
        const nearest = bindings.at(-1);
        if (!nearest) continue;

        // A `;` between the binding and the `.from()` means they are different
        // statements and this query's result went somewhere else.
        const between = back.slice((nearest.index ?? 0) + nearest[0].length);
        if (between.includes(";")) continue;

        if (!/\berror\b/.test(nearest[1])) found.add(path);
      }
    }
  }
  return [...found].sort();
}

/**
 * Every raw read whose failure is currently invisible. Bootstrapped from a
 * real `findSwallowedReads()` run — NOT hand-listed, so it is the true set
 * rather than the set someone remembered. Rebased 2026-09-12 onto main;
 * five files landed after the 2026-09-10 scan and join the list.
 *
 * This list may only SHRINK. Fixing one is usually two words (`{ data }` →
 * `{ data, error }`) plus deciding what the failure should do, and that second
 * part is the reason each of these is still here rather than swept in one pass:
 * a read that has never checked its error has no answer for what to do when it
 * fires, and inventing one per file without reading the surrounding flow is how
 * a silent bug becomes a loud wrong one.
 */
const SWALLOWED_TODAY = [
  "_shared/reservations/agent-tools.ts",
  "_shared/places/place-slug.ts",
  "_shared/reservations/reservation-places.ts",
  "_shared/places/save-place.ts",
  "_shared/reservations/place-lane.ts",
  "agent-reservation-get/index.ts",
  "_shared/reservations/retry-sweep.ts",
  "_shared/reservations/call-launch.ts",
];

Deno.test("READ SURFACE: no NEW raw read of a doored table discards its error", async () => {
  const swallowed = await findSwallowedReads();
  const added = swallowed.filter((p) => !SWALLOWED_TODAY.includes(p));
  assertEquals(
    added,
    [],
    `New raw read(s) of a doored table that cannot see their own failure:\n  ${
      added.join("\n  ")
    }\n\nDestructure \`error\` (or read \`.error\` off the result) and decide what a ` +
      `failure means there. A query that 42703s and a query that found nothing are ` +
      `not the same answer — telling them apart is what MESITA-1712 cost.`,
  );
});

Deno.test("READ SURFACE: the swallowed list shrinks — a fixed reader leaves it", async () => {
  const swallowed = await findSwallowedReads();
  const stale = SWALLOWED_TODAY.filter((p) => !swallowed.includes(p));
  assertEquals(
    stale,
    [],
    `Fixed, but still listed as swallowing: ${stale.join(", ")}\n\n` +
      `Delete these lines. An allowlist that only ever grows is the thing this ` +
      `test exists instead of.`,
  );
});

Deno.test("READ SURFACE: the doors themselves still exist", async () => {
  // If a door is renamed or deleted, DOORS goes stale and swallowed-read
  // scans start counting its internals as raw reads — which would look like
  // dozens of new violations rather than the one structural change it is.
  for (const door of DOORS) {
    const url = new URL(door, FUNCTIONS_DIR);
    const stat = await Deno.stat(url).catch(() => null);
    assertEquals(stat?.isFile, true, `${door} is listed as a door but does not exist`);
  }
});
