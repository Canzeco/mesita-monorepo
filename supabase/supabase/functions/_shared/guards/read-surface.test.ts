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
  "reservations",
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
  "_shared/reservations/place-id-remap.ts",
  "_shared/places/place-read.ts", // THE place reader since MESITA-5450 4c: places plus its 1:1 tables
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
  "_shared/reservations/reservation-doc.ts", // THE reservation door (writeReservation) and reader of its three tables (readTicket, withLegs; MESITA-5451)
  "_shared/reservations/reservation-book.ts",
  "_shared/reservations/reservation-list.ts",
  // Manage › Reservations (MESITA-3960): every ticket, read-only, for the
  // admin list; columns name place_id directly, error checked.
  "_shared/admin/reservations-list.ts",
  // Business › Activity › Reservations (MESITA-7413): one place's tickets,
  // read-only, with no member id; place_id named directly, error checked.
  "_shared/business/place-reservations.ts",
  // The calendar feed (MESITA-3954): the token owner's upcoming tables, the
  // same columns Upcoming lists minus notes and names. Error checked.
  "_shared/reservations/ical-feed.ts",
  // Mesita Wallet's push rule (MESITA-8062): one reservation's place_id, named
  // directly, error checked; its notice carries the reservation and no place.
  "_shared/notifications/wallet-push.ts",
];

Deno.test("RESERVATION READ: no new raw reader of reservations outside the allowlist", async () => {
  assertRatchet(
    "reservations",
    await findReaders("reservations"),
    RESERVATION_TICKET_READ_ALLOWLIST,
  );
});

// The place views have no raw reader: readers go through _shared/places/place-read.ts (MESITA-5450 4c).
const PLACE_PROFILE_READ_ALLOWLIST: string[] = [];

Deno.test("PLACE PROFILE READ: no new raw reader of place_profiles outside the allowlist", async () => {
  assertRatchet("place_profiles", await findReaders("place_profiles"), PLACE_PROFILE_READ_ALLOWLIST);
});

// The place views have no raw reader: readers go through _shared/places/place-read.ts (MESITA-5450 4c).
const PROFILES_READ_ALLOWLIST: string[] = [];

Deno.test("PROFILES READ: no new raw reader of profiles outside the allowlist", async () => {
  assertRatchet("profiles", await findReaders("profiles"), PROFILES_READ_ALLOWLIST);
});

const PLACES_READ_ALLOWLIST = [
  "_shared/enrich/smoke-enrich.ts", // the smoke fixture's updated_at, its one-hour cooldown (MESITA-2803)
  "_shared/enrich/agent-enrich.ts", // each place's updated_at, the same one-hour cooldown (MESITA-3242)
  "_shared/enrich/google-refetch.ts", // content_state only: no refetch while an Enrich is in flight (MESITA-2420)
  "_shared/places/admin-google-place-update.ts", // content_state gate before Google refresh (MESITA-2737)
  "_shared/reservations/reservation-places.ts",
  "_shared/places/place-listed-handler.ts",
  "_shared/reservations/reservation-book.ts",
  "_shared/places/place-scores.ts", // premier_tier for the Premier row of the Profile Scores box (MESITA-4515)
  "_shared/core/test-guest.ts", // is_test_place only, error logged and refused (MESITA-4931)
  "_shared/social/share-place-ref.ts", // id only, by id or slug, for a share link's counts (MESITA-5060)
  // A paid add (MESITA-5180): creation_payment_id (not on the profiles view)
  // decides whether a found place is this payment's own, and the slug the
  // return screen opens. Errors throw.
  "_shared/places/place-create-store.ts",
  "_shared/places/families-repick.ts", // families, texts and operator marks a family re-pick compares (MESITA-4238), with place_google and place_enrichment embedded (MESITA-5494)
  "_shared/places/place-doc.ts", // the write door's own guarded read-back and the category-before-Google read (MESITA-5494)
  "_shared/places/place-read.ts", // THE place reader (MESITA-5450 4c)
];

Deno.test("PLACE ROW READ: no new raw reader of places outside the allowlist", async () => {
  assertRatchet("places", await findReaders("places"), PLACES_READ_ALLOWLIST);
});

const CONSUMER_READ_ALLOWLIST = [
  "_shared/consumers/consumer-doc.ts", // THE consumer door
  // Manage › Consumers (MESITA-5386): every guest. Read-only.
  "_shared/admin/people-list.ts", // admin-consumers-list (MESITA-5448)
  // Manage › Reservations (MESITA-3960): first name and member
  // number for each guest who asked for a table. Read-only, error checked.
  "_shared/admin/reservations-list.ts",
  // Admin › Tickets (MESITA-7412): the name of each guest on a view, like,
  // visit, voucher or gift. Read-only, error checked.
  "_shared/admin/tickets-list.ts",
  // Admin › Activity › Bids (MESITA-7662): the first name and last initial of
  // each guest who sent a bid. Read-only, error checked.
  "_shared/admin/bids-list.ts",
  "_shared/reservations/reservation-book.ts",
  // takeMove (MESITA-7258): the guest's own cap override, error checked.
  "_shared/reservations/reservation-cap.ts",
  // Me › Plan (MESITA-3870): the caller's OWN plan columns (PLAN_COLUMNS),
  // error checked. Writes go through writeConsumerPlan (consumer-doc.ts).
  "_shared/consumers/plan-read.ts", // consumer-plan-get
  "_shared/consumers/plan-checkout.ts", // consumer-plan-start, consumer-plan-cancel
  // Closing an account (MESITA-5976): endGuestPlan reads the caller's OWN
  // plan columns to end Mesita One at Stripe first. Error checked.
  "_shared/consumers/guest-plan.ts",
  // The Reserve page's list (MESITA-3609): the caller's OWN first and last
  // name, the fallback for tickets booked before the typed name. Read-only,
  // error checked.
  "_shared/reservations/reservation-list.ts",
  "_shared/consumers/profile-read.ts", // consumer-profile-get
  "consumer-phone-signin/index.ts",
  "_shared/consumers/profile-update.ts", // consumer-profile-update
  // web-business (MESITA-3103): the owner's row, created on first sign-in
  // through writeConsumer; names, phone, handle and member number of owners
  // and requesters for the super-admin review queue. Read-only, error checked.
  "_shared/consumers/ensure-consumer.ts",
  "_shared/business/place-owners.ts",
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
  // Writes go through writeConsumerPayMethod (consumer-doc.ts).
  "_shared/wallet/cards.ts",
  // The guest door (MESITA-4931): is_test_guest only, error logged.
  "_shared/core/test-guest.ts",
  // Admin › Objects › Consumers › Delete account (MESITA-7377): deleted_at and
  // is_test_guest of the guest an admin closes. Read-only, error checked.
  "_shared/admin/consumer-close.ts",
  // Bids (MESITA-6542): the first name, last initial and photo of a guest who
  // chose to show their profile to the places they bid to. Read-only, error
  // logged (a failed read shows "Private guest").
  "_shared/wallet/bids.ts",
  // A guest's first name and initial, for the place's refund list and Rewards'
  // lists (MESITA-8053, MESITA-7703). Read-only, error thrown.
  "_shared/consumers/guest-names.ts",
  // Rewards (MESITA-7703): the first name and birth year joining needs.
  // Read-only, error thrown.
  "_shared/rewards/guests.ts",
  // Social's Verified mark (MESITA-5296): ids whose instagram_proved_at is
  // set, for the rows a Social EF already holds. Read-only, error logged
  // (a failed read shows Not verified).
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
    const patterns = [
      ...DOORED_TABLES.map((table) => new RegExp(`\\.from\\(\\s*["'\`]${table}["'\`]\\s*\\)`, "g")),
      // The shared place reader is a read of places (MESITA-5450 4c).
      /\breadPlaces\(/g,
    ];
    for (const from of patterns) {
      for (const m of src.matchAll(from)) {
        const at = m.index ?? 0;
        if (from.source !== "\\breadPlaces\\(" && !/\.select\s*\(/.test(src.slice(at, at + 900))) continue; // a write, not a read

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
  "_shared/reservations/place-lane.ts",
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
