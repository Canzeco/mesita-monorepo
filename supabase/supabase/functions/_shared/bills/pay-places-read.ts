// The Pay tab's list: every place a guest can pay or buy credit at, with
// their credit, offers and recent payment, nearest first or one door's page
// (consumer-pay-places-list, MESITA-5448).

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { json } from "../core/http.ts";
import { MONEY_CURRENCY } from "../wallet/money.ts";
import { moneyState, previewVoucher } from "../wallet/money-state.ts";
import { guestSell } from "../wallet/vouchers.ts";
import { type AdminOffKey, type PaymentKey, type PaymentSettings, SELLING_VOUCHER_KEYS, SETTINGS_COLUMNS, settingsFromRow } from "../business/payments-settings.ts";
import { listRowMoney, NO_LIST_ROW_OFFERS, withVouchersUpTo } from "../business/payments-list-row.ts";
import { type PayBillOffBy, payBillOffBy } from "./pay-bill-refusals.ts";
import { checkoutOk, type Coords, type DoorScore, matchingName, orderForDoor, PAID_RECENT_HOURS, pageOf, type PayDoor, type PayPlaceInput, payPlaces } from "./pay-places.ts";
import { commerceActivePlaces } from "../business/commerce-accounts.ts";
import { errorMessage } from "../core/errors.ts";
import { chunked, ID_CHUNK } from "../core/postgrest.ts";
import { flagOn } from "../core/flags.ts";
import { feedRecipe, feedRow } from "../discovery/discovery-feed-params.ts";
import { daySeed } from "../discovery/feed-order.ts";
import { mesitaCandidate } from "../discovery/area-pool-shape.ts";
import { KNOWN_FAMILY_SLUGS } from "../discovery/area-read.ts";
import { fetchGrowthTerms } from "../discovery/review-growth.ts";
import { loadDiscoveryConfig } from "../discovery/discovery-config.ts";
import { commercePoints, recipeScore } from "../discovery/pipeline-signals-score.ts";
import { premierFactorOf, premierRankOf } from "../premier/boost.ts";
import { paymentsLivemode } from "../integrations/stripe/stripe.ts";
import { readPlaces } from "../places/place-read.ts";
import { readOwnPlaces } from "../my-places/own.ts";

const PROFILE_COLUMNS = "id, name, profile_photo, address, state, currency, lat, lng, boost_tier";

/** What Google, Foursquare and Timing score: read only when the door's row has
 *  one of them on. */
const SIGNAL_COLUMNS = "id, lng, family_keys, google_stars_overall, google_review_count, foursquare_popularity, hours, timezone, visiting_hours";

type ProfileRow = {
  id: string;
  name: string | null;
  profile_photo: string | null;
  address: string | null;
  state: string | null;
  currency: string | null;
  lat: number | null;
  lng: number | null;
  boost_tier: number | null;
};

/** `.in()` rides in the URL. One chunk per ID_CHUNK, same as the other readers. */
async function readIn<T>(
  ids: string[],
  run: (ids: string[]) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>,
): Promise<{ rows: T[]; error: string | null }> {
  // Every chunk at once (MESITA-5504), in order.
  const results = await Promise.all(chunked(ids, ID_CHUNK).map((some) => run(some)));
  const rows: T[] = [];
  for (const res of results) {
    if (res.error) return { rows, error: res.error.message };
    rows.push(...(res.data ?? []));
  }
  return { rows, error: null };
}

const fail = (where: string, message: string) => {
  const request_id = crypto.randomUUID();
  console.error("[consumer-pay-places-list]", JSON.stringify({ request_id, where, message }));
  return json({ ok: false, error: "Couldn't load Pay", request_id }, 500);
};

/** The Pay list for `userId`; `door` set answers one page from `offset`. */
export async function listPayPlaces(
  admin: SupabaseClient,
  userId: string,
  input: { coords: Coords | null; door: PayDoor | null; offset: number; query: string | null },
): Promise<Response> {
  const { door, offset, query } = input;
  const livemode = paymentsLivemode();

  // The guest's credit per place, and every account that charges in this
  // universe (the card places; few for a long time, so one read).
  // The door's row of the feed table (MESITA-7432): its numbers and its
  // batch; no door reads Pay Bill's. A failed read answers the defaults
  // (loadDiscoveryConfig never throws), so Pay still lists. Bids earn their
  // point only while the flag is on.
  const cfgPromise = loadDiscoveryConfig(admin);
  const batchPromise = cfgPromise.then((cfg) => feedRow(door ?? "pay", cfg).batch);
  const bidsFlagPromise = door ? flagOn(admin, "bids").catch(() => false) : Promise.resolve(false);
  // The guest's own places lead a door's page (MESITA-8099). It only orders:
  // a failed read is logged and the places holding credit still lead.
  const ownPromise = door
    ? readOwnPlaces(admin, userId, livemode).then((own) => new Set(own.map((o) => o.place_id))).catch((err) => {
      console.error("[consumer-pay-places-list]", JSON.stringify({ where: "own_places", message: errorMessage(err) }));
      return new Set<string>();
    })
    : Promise.resolve(new Set<string>());
  // WAVE 1 (MESITA-5504: these ran one after another): everything that
  // needs only the guest. Every active place (MESITA-4986: All places is
  // the catalog), the guest's credit, the accounts that charge in this
  // universe (few for a long time, so one read) and their recent payments.
  const since = new Date(Date.now() - PAID_RECENT_HOURS * 3600_000).toISOString();
  const [balRes, acctRes, activeRes, paidRes, commerce] = await Promise.all([
    admin.rpc("wallet_balances", { p_consumer_id: userId, p_livemode: livemode }),
    admin.from("place_payment_accounts").select("place_id").eq("charges_enabled", true).eq("livemode", livemode).limit(5000),
    readPlaces(admin, PROFILE_COLUMNS).eq("state", "active").limit(1000),
    admin.from("wallet_payments")
      .select("id, place_id, amount_cents, tip_cents, paid_at")
      .eq("consumer_id", userId)
      .eq("livemode", livemode)
      .eq("status", "paid")
      .gte("paid_at", since)
      .order("paid_at", { ascending: false })
      .limit(50),
    commerceActivePlaces(admin, livemode).catch((err) => String(err)),
  ]);
  if (balRes.error) return fail("balances", balRes.error.message);
  if (acctRes.error) return fail("accounts", acctRes.error.message);
  if (activeRes.error) return fail("places", activeRes.error.message);
  if (paidRes.error) return fail("payments", paidRes.error.message);
  if (typeof commerce === "string") return fail("commerce", commerce);
  const balances = (balRes.data ?? []) as Array<{ place_id: string; currency: string; spendable_cents: number; pending_cents: number }>;
  const charging = new Set(((acctRes.data ?? []) as Array<{ place_id: string }>).map((r) => r.place_id));
  const active = (activeRes.data ?? []) as ProfileRow[];

  // WAVE 2: a closed place where this guest still holds credit or that
  // charges cards, and every place's settings (keyed by id, so read beside).
  const activeIds = new Set(active.map((p) => p.id));
  const extraIds = [...new Set([...balances.map((b) => b.place_id), ...charging])].filter((id) => !activeIds.has(id));
  const [extras, settingsRes] = await Promise.all([
    readIn<ProfileRow>(extraIds, (some) => readPlaces(admin, PROFILE_COLUMNS).in("id", some) as unknown as PromiseLike<{ data: ProfileRow[] | null; error: { message: string } | null }>),
    readIn<unknown>([...activeIds, ...extraIds], (some) => admin.from("place_settings").select(`place_id, ${SETTINGS_COLUMNS}`).in("place_id", some)),
  ]);
  if (extras.error) return fail("places", extras.error);
  const profiles = [...active, ...extras.rows];
  const ids = profiles.map((p) => p.id);
  if (ids.length === 0) return json({ ok: true, batch: await batchPromise, places: [], next_offset: null });
  if (settingsRes.error) return fail("settings", settingsRes.error);

  const settings = new Map<string, PaymentSettings>();
  // Checkout (MESITA-5732) asks the bill-open gate about the row as stored:
  // settingsFromRow reads a missing switch off, the gate reads it on.
  const payOffBy = new Map<string, PayBillOffBy | null>();
  for (const row of settingsRes.rows as ({ place_id: string } & Partial<Record<PaymentKey | AdminOffKey, unknown>>)[]) {
    settings.set(row.place_id, settingsFromRow(row));
    payOffBy.set(row.place_id, payBillOffBy(row));
  }
  const paid = new Map<string, { payment_id: string; total_cents: number; paid_at: string }>();
  for (const p of (paidRes.data ?? []) as Array<{ id: string; place_id: string; amount_cents: number; tip_cents: number | null; paid_at: string }>) {
    if (!paid.has(p.place_id)) paid.set(p.place_id, { payment_id: p.id, total_cents: p.amount_cents + (p.tip_cents ?? 0), paid_at: p.paid_at });
  }
  const credit = new Map(balances.map((b) => [b.place_id, b]));

  let outsidePlaceCount = 0;
  // Commerce points (MESITA-7373), 0 to 4: Pay Bill on (checkout_ok's own
  // answer), the Small voucher on sale, the Big
  // voucher on sale (the list row's own rule, listRowMoney) and Bids on (the
  // place's switch, a Stripe account that charges, the launch flag), read
  // from the settings already in hand.
  const bidsFlag = await bidsFlagPromise;
  const points = new Map<string, number>();
  const rows: PayPlaceInput[] = [];
  for (const p of profiles) {
    const s = settings.get(p.id) ?? settingsFromRow(null);
    const charges = charging.has(p.id);
    const active = p.state === "active";
    // Cash Payments (MESITA-3589): the owner's switch.
    const cashState = moneyState(s, charges ? { charges_enabled: true } : null, null);
    const outsideOk = cashState.cash && active;
    if (outsideOk) outsidePlaceCount++;
    const money = listRowMoney(s, charges);
    const selling = active && money.vouchers_on_sale;
    // No settings row: nobody switched Pay Bill off, as the gate reads it.
    const payBill = checkoutOk(active, payOffBy.get(p.id) ?? null, commerce.has(p.id));
    points.set(p.id, commercePoints({
      payBill,
      small: selling && money.sell.includes("voucher_200"),
      big: selling && money.sell.includes("voucher_5000"),
      bids: active && bidsFlag && s.bids === true && charges,
    }));
    const b = credit.get(p.id);
    rows.push({
      place_id: p.id,
      name: p.name,
      photo: p.profile_photo ?? null,
      address: p.address ?? null,
      lat: p.lat,
      lng: p.lng,
      tier: p.boost_tier,
      mesita_pay: money.mesita_pay,
      currency: (b?.currency ?? p.currency ?? MONEY_CURRENCY).toLowerCase(),
      // A closed place still owes its credit; only an active one is paid here.
      available_cents: active ? (b?.spendable_cents ?? 0) : 0,
      pending_cents: active ? (b?.pending_cents ?? 0) : 0,
      outside_ok: outsideOk,
      checkout_ok: payBill,
      // MESITA-5134: any offer on (Cashback or a voucher, each its own switch).
      // MESITA-5557: Mesita's switch is above the owner's voucher switches.
      offers_ok: active && (s.loyalty_cards === true || (s.admin_vouchers_off !== true && SELLING_VOUCHER_KEYS.some((k) => s[k] === true))),
      on_mesita: active,
      paid_recent: paid.get(p.id) ?? null,
    });
  }

  const all = payPlaces(rows, {
    at: input.coords,
    outsidePlaceCount,
    testMode: !livemode,
  });
  // ONE PAGE (MESITA-5312): with a door, only this batch goes on to the
  // offer reads and the answer.
  const batch = await batchPromise;
  let listed = all;
  let next_offset: number | null = null;
  if (door) {
    const cfg = await cfgPromise;
    const row = feedRow(door, cfg);
    const regular = feedRecipe(door, "regular", cfg);
    const slot = feedRecipe(door, "premier", cfg);
    const signals = new Map<string, Record<string, unknown>>();
    const [signalRes, growth] = await Promise.all([
      row.google > 0 || row.foursquare > 0 || row.timing > 0
        ? readIn<Record<string, unknown>>(ids, (some) => readPlaces(admin, SIGNAL_COLUMNS).in("id", some) as unknown as PromiseLike<{ data: Record<string, unknown>[] | null; error: { message: string } | null }>)
        : null,
      row.google > 0
        ? fetchGrowthTerms((args) => admin.rpc("discovery_growth_bases", args), cfg.general.requireActive === true, KNOWN_FAMILY_SLUGS)
        : undefined,
    ]);
    if (signalRes?.error) return fail("signals", signalRes.error);
    for (const r of signalRes?.rows ?? []) signals.set(String(r.id), r);
    const scores = new Map<string, DoorScore>();
    for (const p of all) {
      const rank = premierRankOf(p.marks.tier ?? 0);
      const candidate = { ...mesitaCandidate(signals.get(p.place_id) ?? {}), offerPoints: points.get(p.place_id) ?? 0 };
      const km = p.distance_m === null ? null : p.distance_m / 1000;
      const score = (recipe: typeof regular) =>
        recipeScore(candidate, km, input.coords !== null, premierFactorOf(rank, row.premier), recipe, { term: growth?.get(p.place_id) }).final;
      scores.set(p.place_id, { regular: score(regular), slot: score(slot), premier: rank > 0 });
    }
    // The pages are asked one by one with no seed: the guest's own, for the day.
    const ordered = orderForDoor(matchingName(all, query), scores, door, row, daySeed(userId), await ownPromise);
    ({ page: listed, next_offset } = pageOf(ordered, offset, batch));
  }
  // The offer slides (MESITA-4519): one batched read for the listed places,
  // the same rule as Home's rows. It logs its own failures and answers no
  // offers then, so Pay still lists.
  // `offers.sell` never carries an off-sale voucher (guestSell).
  const listedIds = listed.map((p) => p.place_id);
  const withOffers = await withVouchersUpTo(admin, listedIds.map((id) => ({ id })));
  const offers = new Map(withOffers.map((r) => [r.id, { ...r.offers, sell: guestSell(r.offers.sell) }]));
  const onSale = new Map(withOffers.map((r) => [r.id, r.vouchers_on_sale]));
  return json({
    ok: true,
    batch,
    next_offset,
    places: listed.map((p) => {
      const o = offers.get(p.place_id) ?? NO_LIST_ROW_OFFERS;
      const vouchersOnSale = onSale.get(p.place_id) === true && p.on_mesita === true;
      return {
        ...p,
        // MESITA-5134: the one Prepay flag (a voucher switched on, Stripe
        // charging, not paused) and the one voucher a preview shows.
        vouchers_on_sale: vouchersOnSale,
        preview_voucher: vouchersOnSale ? previewVoucher(o.sell) : null,
        // Any offer on (MESITA-5134; was Loyalty Cards on).
        credits_ok: p.offers_ok,
        offers_ok: p.offers_ok,
        // One Cashback line (MESITA-5124): a first bill earns like any other.
        visit_line: "returning",
        offers: o,
      };
    }),
  });
}
