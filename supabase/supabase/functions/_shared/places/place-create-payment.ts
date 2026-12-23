// Paid place adds (MESITA-5180, Pato 2026-11-29: "it costs one dollar to
// create or add new place"). The ONE owner of place_creation_payments state:
// every move is one conditional UPDATE ... RETURNING through `PlaceCreateDb`,
// so two runners (Checkout's return in consumer-place-create-get, and
// cron-place-creates-sync) racing on one row move it once.
//
//   open ──Stripe paid──► paid ──claim──► creating ──ok──► created
//    │                     ▲                 │ temporary error, attempts < 3
//    │                     └─────────────────┘
//    │                                       └ final error / 3rd attempt ──► refund_pending ──► refunded
//    ├─ no session after 10 min · Stripe expired · cancel ──► expired      (refund_pending ──► disputed)
//    └─ cancel, but the session completed ──► paid
//
// The profile is created only from a paid row, by the shared create core
// (create-place.ts) with this row's id stamped on `places.creation_payment_id`,
// so a retried create that finds its own place moves to created instead of
// refunding (F1); a place another create made meanwhile refunds in full and
// opens that place. Three runners move a row: Stripe's webhook on Mesita's
// own account (webhook-stripe-platform-event, MESITA-5672), the return poll
// and the 5-minute cron. Each reads the session from Stripe and trusts only
// a session whose id, metadata row id, guest, amount, currency and mode all
// match the row; the webhook's payload only names the row. A refund or a
// dispute made in Stripe stamps a paid or created row (stampFromStripe).
//
// Paid adds never write place_open_events or place_creation_attempts, so the
// free path's monthly cap counts only free creates (M2). No door has a daily
// add limit (MESITA-6299, MESITA-6309): the guest pays for each paid add.
//
// Three products, one payment (MESITA-5712, Genesis H1; behind the
// `genesis_premier_plans` flag): the place only, the place + a year of
// Premier Pro, the place + a year of Premier Max. The server prices both
// parts (the place from Settings › Places › Creation, the plan from
// REFILL_PACK_CENTS) and the row stores them; one Checkout carries one line
// per part. Once the row is `created`, its plan moves on its own track:
//
//   plan_status none ──created with a plan──► pending ──premier_add_days ok──► granted
//                                               │ error: stays pending, retried by every runner
//                                               │ unlisted (the place is paused): stays pending,
//                                               │   retried for PLAN_UNLISTED_WAIT_MS from payment
//                                               └ refused ──► refund_pending ──► refunded (the plan's part)
//                                                               │         └──► disputed
//                                                               └ the days stand after all ──► granted
//
// premier_add_days writes the days with request_id `place_create:<row id>`,
// so however many runners get there (the webhook, the poll, the cron) they
// land once. A create that fails refunds the whole payment, plan included,
// and never reaches the plan; a plan that cannot start never refunds the
// place.
//
// A partner code works on every add (MESITA-6577, Pato 2026-12-11: "Referral
// only works when buying the place, adding the place, not when upgrading
// subscription of a place that has already being added"): Standard and
// Premier at add take it; an upgrade or renewal of a place already added refuses
// it (`partner_codes_off`).
//
// A payment made with a partner code owes its partner a commission
// (MESITA-5768, _shared/partners/commission.ts): recorded when the row is
// paid, transferred once the place is created, void when the payment refunds
// because the create could not happen. Each step goes through
// PlaceCreateDb.partnerCommission and never stops the row's own move.
//
// ANONYMOUS ROWS (MESITA-6612, Pato 2026-12-10: "No ocupas reclamar el
// negocio para agregarlo"): the guest web's Add a place pays with no sign-in
// (consumer-place-create-anonymous-start). Its row has consumer_id null and
// sells the place only: no plan, no partner code, no add flow, no Stripe
// Customer. The Checkout's metadata then names no payer (consumer_id and
// payer_id are left out) and the session check reads an absent consumer_id
// as the row's null. Everything else (the price, the lines, the moves, the
// create and the refunds) is the signed row's. The place is made with no
// owner and is claimed later like any other place. The row is marked
// `anonymous` (MESITA-6630, set only by this door through place_create_open
// p_anonymous), so a deleted guest's row (consumer_id SET NULL) never reads as
// one; consumer-place-create-anonymous-get serves only marked rows.
//
// The machine lives in eight modules (MESITA-7025): this one holds the return
// poll, the sweep and the guest's view; place-create-store.ts the database;
// place-create-start.ts the start; place-create-row.ts the row, its products and the store's contract;
// place-create-session.ts the Checkout and Stripe's keys;
// place-create-moves.ts the moves, the settle and the create;
// place-create-plan.ts the plan; place-create-refunds.ts the refunds.

import { type StripeCall } from "../integrations/stripe/stripe.ts";
import {
  logEvent,
  type PlaceCreateDb,
  type PlaceCreateRow,
  type PlaceCreateStatus,
  type PlaceDeps,
  type PlanStatus,
  STUCK_CREATE_MS,
} from "./place-create-row.ts";
import {
  cancelOpen,
  claimAndCreate,
  claimCreate,
  reclaimStuck,
  runCreate,
  settleOpen,
} from "./place-create-moves.ts";
import { advancePlan, startPlanAfterCreate } from "./place-create-plan.ts";
import { refundRow } from "./place-create-refunds.ts";

// ── One step for a row (the return poll) ─────────────────────────────────

/** Advances a row as far as it goes without waiting on a create: open →
 *  paid (Stripe), paid → creating with the create handed to `background`
 *  (H2), refund_pending → one refund try, a created row's owed plan → one
 *  grant or plan refund try. Rows of the other Stripe mode are never
 *  touched (C2). */
export async function advanceForPoll(
  db: PlaceCreateDb,
  stripe: StripeCall,
  places: PlaceDeps,
  row: PlaceCreateRow,
  opts: { livemode: boolean; nowMs: number; cancel?: boolean; background: (p: Promise<unknown>) => void },
): Promise<PlaceCreateRow> {
  if (row.livemode !== opts.livemode) return row;
  let cur = row;
  if (cur.status === "open") {
    cur = opts.cancel ? await cancelOpen(db, stripe, cur, opts.nowMs) : await settleOpen(db, stripe, cur, opts.nowMs);
  }
  if (cur.status === "paid") {
    const claimed = await claimCreate(db, cur);
    if (claimed) {
      opts.background(runCreate(db, stripe, places, claimed));
      return claimed;
    }
    return (await db.get(cur.id)) ?? cur;
  }
  if (cur.status === "refund_pending") opts.background(refundRow(db, stripe, cur));
  if (cur.status === "created" && (cur.plan_status === "pending" || cur.plan_status === "refund_pending")) {
    opts.background(startPlanAfterCreate(db, stripe, places, cur));
  }
  return cur;
}

// ── The sweep (cron) ─────────────────────────────────────────────────────

export type SweepCounts = {
  open: number;
  paid: number;
  created: number;
  reclaimed: number;
  refunded: number;
  /** Plans that moved on this pass: granted, refunded or disputed (MESITA-5712). */
  plans: number;
  failed: number;
};

export async function sweepPlaceCreates(
  db: PlaceCreateDb,
  stripe: StripeCall,
  places: PlaceDeps,
  opts: { livemode: boolean; nowMs: number; limit: number; createLimit: number },
): Promise<SweepCounts> {
  const counts: SweepCounts = { open: 0, paid: 0, created: 0, reclaimed: 0, refunded: 0, plans: 0, failed: 0 };
  const { livemode, nowMs, limit } = opts;
  let creates = 0;
  // One create is one run; a row past the budget is not run, not counted and
  // (for a stuck row) not reclaimed (MESITA-6184). `paid` counts the paid rows
  // that actually ran.
  const budgetSpent = () => creates >= opts.createLimit;
  const create = async (run: () => Promise<PlaceCreateRow>, paid = false) => {
    if (budgetSpent()) return;
    creates++;
    if (paid) counts.paid++;
    const after = await run();
    if (after.status === "created") counts.created++;
    if (after.status === "refunded") counts.refunded++;
  };

  // 1. Open rows: ask Stripe.
  for (const row of await db.due("open", livemode, limit)) {
    try {
      const after = await settleOpen(db, stripe, row, nowMs);
      if (after.status !== "open") counts.open++;
    } catch (err) {
      counts.failed++;
      logEvent("sweep_failed", { row_id: row.id, step: "open", error: String(err) }, "error");
    }
  }
  // 2. Paid rows: claim and create.
  for (const row of await db.due("paid", livemode, limit)) {
    try {
      await create(() => claimAndCreate(db, stripe, places, row), true);
    } catch (err) {
      counts.failed++;
      logEvent("sweep_failed", { row_id: row.id, step: "paid", error: String(err) }, "error");
    }
  }
  // 3. Creating rows whose runner died.
  const stale = new Date(nowMs - STUCK_CREATE_MS).toISOString();
  for (const row of await db.due("creating", livemode, limit, stale)) {
    // The create budget is spent: leave the row unclaimed, so its attempts are
    // not used up by a create this pass will not run.
    if (budgetSpent()) break;
    try {
      const claimed = await reclaimStuck(db, row, nowMs);
      if (!claimed) continue;
      counts.reclaimed++;
      logEvent("reclaimed", { row_id: row.id, create_attempts: claimed.create_attempts });
      await create(() => runCreate(db, stripe, places, claimed));
    } catch (err) {
      counts.failed++;
      logEvent("sweep_failed", { row_id: row.id, step: "creating", error: String(err) }, "error");
    }
  }
  // 4. Refunds owed.
  for (const row of await db.due("refund_pending", livemode, limit)) {
    try {
      if ((await refundRow(db, stripe, row)).status === "refunded") counts.refunded++;
    } catch (err) {
      counts.failed++;
      logEvent("sweep_failed", { row_id: row.id, step: "refund", error: String(err) }, "error");
    }
  }
  // 5. Plans owed on created rows: the grant again (an error never refunds
  // the place), or the plan's refund again.
  for (const row of await db.duePlans(livemode, limit)) {
    try {
      const after = await advancePlan(db, stripe, places, row, nowMs);
      if (after.plan_status !== row.plan_status) counts.plans++;
    } catch (err) {
      counts.failed++;
      logEvent("sweep_failed", { row_id: row.id, step: "plan", error: String(err) }, "error");
    }
  }
  // 6. The hour's line: how many Checkouts started, paid and ran out.
  try {
    const statuses = await db.hourStatuses(new Date(nowMs - 3_600_000).toISOString(), livemode);
    const started = statuses.length;
    const expired = statuses.filter((s) => s === "expired").length;
    const paid = statuses.filter((s) => s !== "open" && s !== "expired").length;
    logEvent("hour", {
      livemode,
      started,
      paid,
      expired,
      unpaid_rate: started > 0 ? Math.round((expired / started) * 1000) / 1000 : 0,
    });
  } catch (err) {
    logEvent("hour_failed", { error: String(err) }, "error");
  }
  return counts;
}

// ── What the guest reads ─────────────────────────────────────────────────

type PlaceCreateView = {
  ok: true;
  status: PlaceCreateStatus;
  amount_cents: number;
  currency: "usd";
  name: string | null;
  /** `building` while its first build runs (MESITA-6926): the add screen waits. */
  place: { id: string; slug: string; building?: true } | null;
  /** Only on a row that bought a plan (MESITA-5712). */
  plan?: { tier: 1 | 2; status: PlanStatus; place_cents: number; plan_cents: number; renews?: true };
  /** Only on a row paid with a partner code (MESITA-5752). */
  partner_code?: string;
  list_cents?: number;
  discount_cents?: number;
};

export async function viewOf(places: PlaceDeps, row: PlaceCreateRow): Promise<PlaceCreateView> {
  let place: { id: string; slug: string; building?: true } | null = null;
  if (row.place_id) {
    const slug = await places.placeSlug(row.place_id);
    if (slug) {
      const building = places.placeBuilding ? await places.placeBuilding(row.place_id) : false;
      place = building ? { id: row.place_id, slug, building: true } : { id: row.place_id, slug };
    }
  }
  const view: PlaceCreateView = {
    ok: true,
    status: row.status,
    amount_cents: row.amount_cents,
    currency: "usd",
    name: row.name,
    place,
  };
  if (row.plan_tier === 1 || row.plan_tier === 2) {
    view.plan = {
      tier: row.plan_tier,
      status: row.plan_status,
      place_cents: row.place_amount_cents ?? row.amount_cents - row.plan_amount_cents,
      plan_cents: row.plan_amount_cents,
    };
  }
  if (row.partner_code && row.list_amount_cents != null) {
    view.partner_code = row.partner_code;
    view.list_cents = row.list_amount_cents;
    view.discount_cents = row.discount_cents ?? 0;
  }
  return view;
}
