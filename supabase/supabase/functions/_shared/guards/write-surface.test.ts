// _shared/guards/write-surface.test.ts
//
// Two things sharing one scan (MESITA-1247):
//  1. Deliverable 3's CI grep: today's scattered writers, enumerated from an
//     ACTUAL scan of the tree (not hand-transcribed from a survey doc — a
//     naive single-line grep undercounts badly; verified empirically while
//     building this file: a plain `.from("app_config").update(` grep found
//     0 writers where this windowed scan found 19, because the real code is
//     virtually all multi-line chains), are the frozen ALLOWLIST baseline.
//     This test fails on a NEW file writing an aggregate table outside its
//     door and that baseline.
//  2. Guard test 4's refusal half: a hard DELETE on an aggregate's own row,
//     ratcheted the same way. The visibility half is consumers.deleted_at
//     plus `_shared/consumers/delete-history-free.ts` (MESITA-1250).
//
// Every allowlist is the exact set a findWriters() run finds today, and each
// test also fails on a STALE entry, so a door migration must prune its line.
//
// Scan helpers duplicated from place-name-writes.test.ts on purpose — that
// file's internals are regression-pinned (MESITA-1075's relative-path fix);
// touching them for a DRY cleanup here is unneeded risk. Extracting a shared
// scan module is real but separate follow-up work.

import { assertEquals } from "jsr:@std/assert@1";

const FUNCTIONS_DIR = new URL("../../", import.meta.url);

function relativeToFunctions(file: URL): string {
  const base = FUNCTIONS_DIR.pathname;
  const full = file.pathname;
  return full.startsWith(base) ? full.slice(base.length) : full;
}

async function tsSources(): Promise<Array<{ path: string; text: string }>> {
  const out: Array<{ path: string; text: string }> = [];
  for await (const entry of Deno.readDir(FUNCTIONS_DIR)) {
    if (!entry.isDirectory) continue;
    const dir = new URL(`${entry.name}/`, FUNCTIONS_DIR);
    for await (const f of walk(dir)) out.push(f);
  }
  return out;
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

function stripLineComments(src: string): string {
  return src.split("\n").map((l) => l.replace(/\/\/.*$/, "")).join("\n");
}

/** Files (relative to functions/) that call a write verb on `table`, within
 *  a 2000-char forward window of the .from() match — same windowing as
 *  place-name-writes.test.ts, needed because most writes here are
 *  multi-line chains. Deliberately imprecise (same tradeoff
 *  place-name-writes.test.ts accepts): the window can catch an unrelated
 *  write/delete on a DIFFERENT table that happens to follow within 2000
 *  chars. That is an acceptable false-positive rate
 *  for a ratchet whose job is "does anything NEW show up", not a claim of
 *  surgical precision. */
async function findWriters(table: string, verbs: RegExp): Promise<string[]> {
  const tablePattern = new RegExp(`\\.from\\(\\s*["']${table}["']\\s*\\)`, "g");
  const found = new Set<string>();
  for (const { path, text } of await tsSources()) {
    const src = stripLineComments(text);
    for (const m of src.matchAll(tablePattern)) {
      // The chain ends at `;`, a blank line or the next `.from(` (MESITA-5448:
      // the old 2000-char window counted a write on a different table a few
      // lines later).
      const rest = src.slice((m.index ?? 0) + m[0].length);
      const end = rest.search(/;\s*\n|\.from\(|\n\s*\n/);
      const window = end < 0 ? rest.slice(0, 600) : rest.slice(0, end);
      if (verbs.test(window)) found.add(path);
    }
  }
  return [...found].sort();
}

const WRITE_VERBS = /\.(insert|update|upsert)\s*\(/;
const DELETE_VERB = /\.delete\s*\(/;

function assertRatchet(found: string[], allowlist: string[], what: string) {
  const extra = found.filter((f) => !allowlist.includes(f));
  assertEquals(extra, [], `new direct ${what}: ${extra.join(", ")}`);
  const stale = allowlist.filter((f) => !found.includes(f));
  assertEquals(
    stale,
    [],
    `allowlist names a file that is no longer a ${what}: ${stale.join(", ")} — delete these lines`,
  );
}

// ── PLACE (place_profiles, profiles) ─────────────────────────────────────
// Both are views since MESITA-5494: nothing writes them. The place lives in
// places + place_google/foursquare/enrichment/settings, written by
// `_shared/places/place-doc.ts` only (ONE_WRITER below).
const PLACE_PROFILE_UPDATE_ALLOWLIST: string[] = [];

Deno.test("PLACE: no new writer of place_profiles/profiles outside the allowlist", async () => {
  const found = new Set([...await findWriters("place_profiles", WRITE_VERBS), ...await findWriters("profiles", WRITE_VERBS)]);
  assertRatchet([...found].sort(), PLACE_PROFILE_UPDATE_ALLOWLIST, "writer of place_profiles/profiles");
});

// ── PLACE ROW (places) — MESITA-1284: this table was missing from every
// ratchet in this file (both this ivory-tower ratchet and the DELETION LAW
// list below), so a new direct writer/deleter of places went completely
// unratcheted by CI. It was EMPTY of real writers until MESITA-1892, VERIFIED
// by running findWriters() rather than assumed: every real write to "places"
// went through `_shared/places/place-doc.ts`'s writePlace() as a parameterized
// dispatch (`admin.from(args.table)`), which this literal-string scan cannot
// and should not match.
//
// It is empty again. A raw `.from("places")` write is allowed only where the
// door would cost a guarantee, and an entry here has to say which one.
const PLACE_ROW_UPDATE_ALLOWLIST: string[] = [
  "_shared/places/place-doc.ts", // THE place door: writePlace splits a patch across places and its 1:1 tables (MESITA-5494)
];

Deno.test("PLACE ROW: no new writer of places outside the allowlist", async () => {
  assertRatchet(await findWriters("places", WRITE_VERBS), PLACE_ROW_UPDATE_ALLOWLIST, "writer of places");
});

// ── CONSUMER (consumers) ─────────────────────────────────────────────────
const CONSUMER_ALLOWLIST = [
  "_shared/consumers/consumer-doc.ts", // THE consumer door (PR #1157)
];

Deno.test("CONSUMER: no new writer of consumers outside the allowlist", async () => {
  assertRatchet(await findWriters("consumers", WRITE_VERBS), CONSUMER_ALLOWLIST, "writer of consumers");
});

// ── RESERVATION (reservations) ───────────────────────────────────
const RESERVATION_ALLOWLIST = [
  "_shared/reservations/reservation-doc.ts", // THE reservation door (writeReservation, MESITA-1280) and its one writer (MESITA-5448)
  "_shared/consumers/delete-history-free.ts", // a closed account's name and phone come off its bookings (MESITA-6169)
];

Deno.test("RESERVATION: no new writer of reservations outside the allowlist", async () => {
  assertRatchet(await findWriters("reservations", WRITE_VERBS), RESERVATION_ALLOWLIST, "writer of reservations");
});

// ── CONFIG (app_config) ─────────────────────────────────────────────────
const CONFIG_ALLOWLIST = [
  "_shared/admin/write-config.ts", // THE app_config door (MESITA-1724) and its one writer (MESITA-5448)
];

Deno.test("CONFIG: no new writer of app_config outside the allowlist", async () => {
  assertRatchet(await findWriters("app_config", WRITE_VERBS), CONFIG_ALLOWLIST, "writer of app_config");
});

// ── Guard test 4, refusal half ──────────────────────────────────────────
//
// Scope: hard DELETE on one of the five aggregates' OWN row — place_profiles,
// profiles, consumers, reservation_tickets, places (MESITA-1284 — this table
// was missing from both ratchets below). Deliberately NOT in scope:
// satellite/audit tables (place_creation_attempts)
// whose own insert/delete is normal operation, not a deletion-law question.
//
// The window's 2000-char forward reach from an aggregate's .from() match can
// catch a genuinely unrelated .delete() a few lines later that targets a
// satellite table, not the aggregate row itself. An entry that is only that
// says so in its comment, naming the real target, so a future reader is not
// misled and the scan can be tightened later without this file going stale.
const HARD_DELETE_ALLOWLIST: string[] = [
  "_shared/places/place-doc.ts", // writePlace mode "delete" and the create compensation (a half-written place), as before MESITA-5494 behind args.table
];

Deno.test("DELETION LAW (refusal half): no new hard DELETE on a place/consumer/reservation row", async () => {
  const tables = ["place_profiles", "profiles", "consumers", "reservations", "places"];
  const found = new Set<string>();
  for (const t of tables) for (const f of await findWriters(t, DELETE_VERB)) found.add(f);
  assertRatchet(
    [...found].sort(),
    HARD_DELETE_ALLOWLIST,
    "hard delete on an aggregate row (MESITA-1250 owns the soft-delete replacement)",
  );
});

// ── ONE WRITER PER TABLE (MESITA-5448) ──────────────────────────────────
//
// Every table an Edge Function writes (insert · update · upsert · delete)
// has ONE module that writes it, named below. Phase 4 of the backend
// refactor switches a table's writer in that one place. A second writer, a
// table missing from the map, or a stale entry fails.
//
// The scan reads each `.from(<table>)` chain to its end (`;`, a blank line
// or the next `.from(`), so a write on another table a few lines later is
// not counted. `.from(NAME)` resolves a `const NAME = "<table>"` in the same
// file. A writer that takes its table as a value (`.from(args.table)`)
// declares what it writes in DISPATCH. SQL functions (`.rpc`) are not
// table writes here: they are their own writer, in a migration.

/** Writers whose table is a value: the tables each one may write. */
const DISPATCH: Record<string, string[]> = {
  "_shared/places/place-doc.ts": ["place_google", "place_foursquare", "place_enrichment", "place_settings"], // writePlace's 1:1 tables (MESITA-5494)
  // PERSONAL, SCRUBBED and NULLED (MESITA-6169)
  "_shared/consumers/delete-history-free.ts": [
    "consumer_saved_addresses", "consumer_calendar_feeds", "consumer_notifications", "consumer_push_tokens", "consumer_instagram",
    "consumer_instagram_claims", "share_codes", "share_signups", "pay_codes", "place_activity", "place_events",
    "place_shares", "place_requests", "place_creation_attempts", "place_verification_codes",
    "place_verification_sends", "social_blocks", "social_reports", "place_closed_reports", "reports", "business_search_attempts", "consumer_stripe_customers",
    "reservations", "place_verification_requests", "consumer_analytics_events", "place_open_events",
    "funnel_events", "premier_owner_emails",
  ],
};

/** The account-deletion door (MESITA-1250) deletes a closed account's
 *  personal rows from tables whose writer is elsewhere; it is the one
 *  second writer this map allows, and only for these tables. */
const ACCOUNT_DELETION = "_shared/consumers/delete-history-free.ts";
const ACCOUNT_DELETION_TABLES = new Set(DISPATCH[ACCOUNT_DELETION]);

const ONE_WRITER: Record<string, string> = {
  // MESITA-6908: one row per hand edit a safety check refused.
  edition_refusals: "_shared/edition/check.ts",
  app_config: "_shared/admin/write-config.ts",
  // MESITA-5760: limitGiveBack; takes are otherwise written by limit_take.
  app_limit_takes: "_shared/core/limits.ts",
  // MESITA-5736: Admin › Limits changes a limit's number or switches it.
  app_limits: "_shared/admin/limits.ts",
  // MESITA-5855: one row per accepted sign-in text (its status moves by RPC).
  sign_in_sms_deliveries: "_shared/consumers/sign-in-code.ts",
  wallet_payments: "_shared/bills/pay.ts",
  // MESITA-6198: upgradeLegacyGiftHash moves an old gift key hash onto its HMAC;
  // every other write is an RPC (wallet_send_credit, wallet_claim_gift, ...).
  wallet_gifts: "_shared/wallet/gift.ts",
  place_credit_lines: "_shared/business/credit-lines.ts",
  fx_daily_rates: "_shared/business/fx.ts",
  place_payment_accounts: "_shared/business/payments.ts",
  place_payment_accounts_other: "_shared/business/payments-other-accounts.ts",
  place_verification_codes: "_shared/business/place-call-code.ts",
  place_invites: "_shared/business/place-invites.ts",
  place_members: "_shared/business/place-managers.ts",
  // Every request write is an RPC now (create MESITA-6168, decide MESITA-6170); only a closed account's rows are deleted here.
  place_verification_requests: "_shared/consumers/delete-history-free.ts",
  consumers: "_shared/consumers/consumer-doc.ts",
  // MESITA-5507: a guest's Instagram is written with the consumer (consumer_write, one SQL
  // function), and the photo cooldown stamp is one conditional update in the
  // same door (MESITA-6597); a closed account's row is deleted by account
  // deletion (MESITA-6169), the one second writer allowed.
  consumer_instagram: "_shared/consumers/consumer-doc.ts",
  // MESITA-6169: these have no other Edge Function writer; a closed account's rows are deleted here.
  pay_codes: "_shared/consumers/delete-history-free.ts",
  place_requests: "_shared/consumers/delete-history-free.ts",
  place_verification_sends: "_shared/consumers/delete-history-free.ts",
  business_search_attempts: "_shared/consumers/delete-history-free.ts",
  pay_bills: "_shared/consumers/delete-history-free.ts",
  // MESITA-6390: every step is written by funnel_step (SQL); a closed account's user_id is nulled here.
  funnel_events: "_shared/consumers/delete-history-free.ts",
  // MESITA-6472: written by premier_subscription_notice (SQL); a closed account's rows are deleted here.
  premier_owner_emails: "_shared/consumers/delete-history-free.ts",
  consumer_push_tokens: "_shared/consumers/push-tokens.ts",
  consumer_saved_addresses: "_shared/consumers/saved-addresses.ts",
  super_admins: "_shared/core/auth-super-admin.ts",
  place_enrichment_events: "_shared/enrich/crenup-report.ts",
  google_review_observations: "_shared/places/admin-google-place-update.ts",
  admin_operator_events: "_shared/places/admin-operator-events.ts",
  // MESITA-5726: Admin turns a partner code off.
  partner_codes: "_shared/partners/admin.ts",
  // MESITA-6554: a place's saved partner code; saved and removed here only.
  place_partner_codes: "_shared/partners/saved-code.ts",
  // MESITA-5722: a guest becomes a partner.
  partners: "_shared/partners/join.ts",
  // MESITA-5768, MESITA-7132: a coded purchase's commission and its facts;
  // payout_id is written by referral_payout_open (SQL).
  partner_commissions: "_shared/partners/commission.ts",
  // MESITA-7129: the person Mesita pays, and each payout after payout_open (SQL) made it.
  payees: "_shared/payouts/payee.ts",
  payouts: "_shared/payouts/payout.ts",
  place_creation_attempts: "_shared/places/create-quota.ts",
  place_creation_payments: "_shared/places/place-create-payment.ts",
  place_google: "_shared/places/place-doc.ts",
  place_foursquare: "_shared/places/place-doc.ts",
  place_enrichment: "_shared/places/place-doc.ts",
  places: "_shared/places/place-doc.ts",
  place_reservation_notes: "_shared/places/place-notes.ts",
  place_open_events: "_shared/places/place-open-events.ts",
  place_media_assets: "_shared/places/store-place-images.ts",
  consumer_stripe_customers: "_shared/premier/boost-writes.ts",
  premier_refill_purchases: "_shared/premier/premier-purchase.ts",
  // MESITA-6461 reserved it, MESITA-6462's doors write it first: the doors,
  // the webhook handlers (C8) and admin-premier-ops (C10) all go through it.
  premier_subscriptions: "_shared/premier/premier-subscriptions.ts",
  consumer_calendar_feeds: "_shared/reservations/calendar-feeds.ts",
  consumer_push_sends: "_shared/notifications/push.ts",
  reservations: "_shared/reservations/reservation-doc.ts",
  consumer_notifications: "_shared/reservations/reservation-notification.ts",
  share_codes: "_shared/social/share-codes.ts",
  share_signups: "_shared/social/share-codes.ts",
  stripe_connect_events: "_shared/wallet/connect-events.ts",
  stripe_platform_events: "_shared/premier/platform-event-once.ts",
  wallet_loyalty_cards: "_shared/wallet/loyalty-cards.ts",
  wallet_purchases: "_shared/wallet/purchases.ts",
  consumer_suspensions: "admin-consumer-reinstate/index.ts",
  wallet_money_issue_resolutions: "admin-money-issue-resolve/index.ts",
  cashback_defaults: "_shared/wallet/cashback-save.ts",
  platform_prices: "_shared/pricing/pricing-admin.ts",
  platform_stripe_prices: "_shared/pricing/stripe-catalog.ts",
  place_settings: "_shared/places/place-doc.ts",
  loyalty_cards_contracts: "_shared/business/loyalty-cards-contract.ts",
  social_blocks: "consumer-person-block/index.ts",
  consumer_instagram_claims: "_shared/social/instagram-claim-actions.ts",
  // MESITA-7148: every report, sent and answered.
  reports: "_shared/reports/reports.ts",
  // Retired by MESITA-7148; a closed account's rows are deleted here until the tables drop.
  social_reports: "_shared/consumers/delete-history-free.ts",
  place_closed_reports: "_shared/consumers/delete-history-free.ts",
  place_activity: "_shared/social/activity-record.ts",
  place_events: "_shared/social/activity-record.ts",
  consumer_analytics_events: "consumer-event-track/index.ts",
  admin_reset_history: "_shared/admin/reset-database.ts",
  place_shares: "consumer-place-share-track/index.ts",
  share_opens: "consumer-share-open-track/index.ts",
  place_enrichment_runs: "_shared/enrich/run-cost.ts",
};

/** Tables whose one writer is named before any Edge Function writes them.
 *  A write from any other module fails; the first write from the named one
 *  fails too, until its line moves to ONE_WRITER. */
const ONE_WRITER_RESERVED: Record<string, string> = {};

const SKIP_DIRS = new Set(["guards", "testing"]);

async function chainWriters(): Promise<Map<string, Set<string>>> {
  const out = new Map<string, Set<string>>();
  const add = (table: string, file: string) => {
    if (!out.has(table)) out.set(table, new Set());
    out.get(table)!.add(file);
  };
  for (const { path, text } of await tsSources()) {
    if (path.split("/").some((seg) => SKIP_DIRS.has(seg))) continue;
    const src = stripLineComments(text);
    const consts = new Map<string, string>();
    for (const m of src.matchAll(/\bconst\s+([A-Za-z_$][\w$]*)\s*=\s*["']([a-z_][a-z0-9_]*)["']/g)) consts.set(m[1], m[2]);
    for (const m of src.matchAll(/\.from\(\s*(?:["'`]([a-z_][a-z0-9_]*)["'`]|([A-Za-z_$][\w$]*))\s*\)/g)) {
      const table = m[1] ?? consts.get(m[2]!);
      if (!table) continue;
      const rest = src.slice((m.index ?? 0) + m[0].length);
      const end = rest.search(/;\s*\n|\.from\(|\n\s*\n/);
      const chain = end < 0 ? rest.slice(0, 600) : rest.slice(0, end);
      if (/\.(insert|update|upsert|delete)\s*\(/.test(chain)) add(table, path);
    }
  }
  for (const [file, tables] of Object.entries(DISPATCH)) for (const t of tables) add(t, file);
  return out;
}

Deno.test("ONE WRITER: every table an Edge Function writes has exactly one writer module", async () => {
  const problems: string[] = [];
  for (const [table, files] of await chainWriters()) {
    const writers = [...files].filter((f) => !(f === ACCOUNT_DELETION && ACCOUNT_DELETION_TABLES.has(table) && ONE_WRITER[table] !== f));
    const want = ONE_WRITER[table];
    if (!want) problems.push(`${table}: not in ONE_WRITER (written by ${writers.join(", ")})`);
    else if (writers.length !== 1 || writers[0] !== want) problems.push(`${table}: ONE_WRITER says ${want}, written by ${writers.sort().join(", ")}`);
  }
  assertEquals(problems, [], "route the write through the table's writer module, or name the new table's writer");
});

Deno.test("ONE WRITER: a reserved table is written by nobody yet, and is reserved once", async () => {
  const written = await chainWriters();
  const problems = Object.entries(ONE_WRITER_RESERVED).flatMap(([table, want]) => {
    if (ONE_WRITER[table]) return [`${table}: in ONE_WRITER and ONE_WRITER_RESERVED`];
    const writers = [...(written.get(table) ?? [])].sort();
    if (writers.length === 0) return [];
    if (writers.length === 1 && writers[0] === want) return [`${table}: ${want} writes it now; move its line to ONE_WRITER`];
    return [`${table}: reserved for ${want}, written by ${writers.join(", ")}`];
  });
  assertEquals(problems, []);
});

Deno.test("ONE WRITER: no stale entry", async () => {
  const written = await chainWriters();
  const stale = Object.keys(ONE_WRITER).filter((t) => !written.has(t));
  assertEquals(stale, [], "no module writes these tables any more: delete their lines");
});
