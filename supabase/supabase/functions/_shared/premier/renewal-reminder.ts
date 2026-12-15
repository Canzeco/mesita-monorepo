// The seven-day Premier renewal reminder (MESITA-6471, pricing plan step 9).
// cron-premier-renewal-reminders runs it once a day (pg_cron
// `remind-premier-renewals`, 16:00 UTC). Behind the `premier_subscriptions`
// flag: off, it reads nothing and sends nothing.
//
// One run:
//   1. the rows that renew within REMIND_DAYS: status `active`, renewal on
//      (cancel_at_period_end false), this Stripe mode, current_period_end
//      after now and at most seven days out. An owner's `scheduled`
//      take-over whose first charge falls in the window is reminded too
//      (MESITA-6482), so its payer can still cancel it before it bills. A
//      row already reminded for this period end is skipped before any
//      Stripe call;
//   2. Stripe is asked for the subscription: a reminder goes out only while
//      Stripe also says the row's status (active, or trialing for
//      scheduled), renewing, with the same period end (anything
//      else is the sync net's to fix; tomorrow's run sees it). The price is
//      what Stripe will charge (the item's unit_amount × quantity, its
//      currency); a line Stripe does not price reads Admin › Pricing's;
//   3. the recipient is whoever controls renewal (renewal-control.ts): the
//      place's live owner, else the payer. Before a claim the payer; after
//      it the owner, whoever pays. A scheduled take-over: always its payer,
//      role `payer`, so the tap opens Me › Plan where its toggle cancels it.
//      Stripe's own upcoming-renewal email reaches only the payer (its
//      customer);
//   4. premier_renewal_remind writes the reminder row (unique per
//      subscription and period end) and then the guest's Me › Notifications
//      row, in one transaction, and answers the row's id only the first
//      time. Only then the push (the one sender, ../notifications/push.ts,
//      switch premier_renewal_reminder). So a second run, or two at once,
//      write and push nothing more.
//
// THE PUSH. The place's name is the title ("Mesita" when it has none); the
// body is push-text.ts `premier.renews`: "Your Premier renews on Jun 1,
// 2027 for US$200." in the device's language ("Your Max renews …" for a year
// of the retired Max). `data` holds the kind and the
// role only; the app's Me › Notifications row opens the renewal toggle (Me ›
// Plan for the payer, the place's Premier page for the owner).

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import type { ManagerRow } from "../business/place-access.ts";
import { dateLocale, moneyLabel } from "../core/money-label.ts";
import { type StripeCall, StripeError } from "../integrations/stripe/stripe.ts";
import { type CatchUpSource, expoPost, type Post, type PushEvent, type PushMessage, sendPush } from "../notifications/push.ts";
import { type PushLocale, pushText } from "../notifications/push-text.ts";
import { PLATFORM_PRICE_CURRENCY } from "../pricing/platform-prices.ts";
import { SUBSCRIPTION_COLUMNS, type SubscriptionRow } from "./premier-subscriptions.ts";
import { liveOwnerOf } from "./renewal-control.ts";
import { stateOf } from "./subscription-events.ts";
import { trimmedText } from "../core/input.ts";
import { isUuid } from "../places/place-id.ts";

const PREMIER_RENEWAL_KIND = "premier_renewal";

/** How many days before a renewal the reminder goes out. */
const REMIND_DAYS = 7;
const DAY_MS = 24 * 60 * 60 * 1000;

/** The plan's name in the push: tier 1 is Premier, tier 2 the retired Max. */
const TIER_NAME = { 1: "Premier", 2: "Max" } as const;

type ReminderRole = "payer" | "owner";

/** What premier_renewal_remind takes. */
type RemindArgs = {
  subscriptionId: string;
  periodEnd: string;
  consumerId: string;
  role: ReminderRole;
  amountCents: number;
  currency: string;
};

export type ReminderDeps = {
  flagOn: () => Promise<boolean>;
  /** Mesita's own Stripe account (the Premier key); null when it is not set. */
  stripe: StripeCall | null;
  livemode: boolean;
  now: () => number;
  /** Active or scheduled, renewing rows of this mode whose period ends in
   *  (from, to]. */
  due: (fromIso: string, toIso: string, livemode: boolean, limit: number) => Promise<SubscriptionRow[]>;
  /** Whether this period end was reminded already. */
  reminded: (subscriptionId: string, periodEnd: string) => Promise<boolean>;
  seats: (placeId: string) => Promise<ManagerRow[]>;
  /** Admin › Pricing's yearly price per tier, in PLATFORM_PRICE_CURRENCY. */
  prices: () => Promise<Record<1 | 2, number>>;
  /** premier_renewal_remind: the notification's id the first time, else null. */
  remind: (args: RemindArgs) => Promise<string | null>;
  /** Push the premier_renewal row just written; never throws. */
  push: (notificationId: string, consumerId: string) => Promise<void>;
};

type ReminderReport = {
  ok: boolean;
  skipped?: "flag_off" | "no_stripe_key";
  due: number;
  sent: number;
  already: number;
  stripe_differs: number;
  no_recipient: number;
  failed: number;
};

type Obj = Record<string, unknown>;

/** What Stripe will charge for the subscription's next year: the first
 *  item's unit_amount × quantity and its currency; null when Stripe does
 *  not say. Pure. */
export function stripeRenewalPrice(sub: Obj): { amountCents: number; currency: string } | null {
  const items = ((sub.items as { data?: unknown[] } | undefined)?.data ?? []) as Obj[];
  const item = items[0];
  const price = (item?.price && typeof item.price === "object" ? item.price : null) as Obj | null;
  const unit = price?.unit_amount;
  const currency = price?.currency;
  const quantity = typeof item?.quantity === "number" && item.quantity > 0 ? item.quantity : 1;
  if (typeof unit !== "number" || !Number.isInteger(unit) || unit <= 0 || typeof currency !== "string" || !currency) return null;
  return { amountCents: unit * quantity, currency: currency.toUpperCase() };
}

function sameInstant(a: string | null, b: string | null): boolean {
  if (!a || !b) return false;
  return Math.floor(Date.parse(a) / 1000) === Math.floor(Date.parse(b) / 1000);
}

/** One run. Never throws for one row: a failure is counted and logged, and
 *  the next run tries that row again (nothing was written for it). */
export async function runRenewalReminders(deps: ReminderDeps, limit = 200): Promise<ReminderReport> {
  const report: ReminderReport = { ok: true, due: 0, sent: 0, already: 0, stripe_differs: 0, no_recipient: 0, failed: 0 };
  if (!(await deps.flagOn())) return { ...report, skipped: "flag_off" };
  if (!deps.stripe) return { ...report, skipped: "no_stripe_key" };
  const stripe = deps.stripe;

  const nowMs = deps.now();
  const rows = await deps.due(new Date(nowMs).toISOString(), new Date(nowMs + REMIND_DAYS * DAY_MS).toISOString(), deps.livemode, limit);
  report.due = rows.length;
  let prices: Record<1 | 2, number> | null = null;

  for (const row of rows) {
    try {
      if (!row.current_period_end || !row.stripe_subscription_id) {
        report.stripe_differs++;
        continue;
      }
      if (await deps.reminded(row.id, row.current_period_end)) {
        report.already++;
        continue;
      }
      let sub: Obj;
      try {
        sub = await stripe("GET", `subscriptions/${encodeURIComponent(row.stripe_subscription_id)}`);
      } catch (err) {
        if (err instanceof StripeError && err.httpStatus >= 400 && err.httpStatus < 500 && err.httpStatus !== 429) {
          report.stripe_differs++;
          continue;
        }
        throw err;
      }
      const state = stateOf(sub, { adopt: false, livemode: deps.livemode });
      const expected = row.status === "scheduled" ? "scheduled" : "active";
      if (state.status !== expected || state.cancel_at_period_end || !sameInstant(state.current_period_end, row.current_period_end)) {
        report.stripe_differs++;
        continue;
      }
      let price = stripeRenewalPrice(sub);
      if (!price) {
        prices ??= await deps.prices();
        price = { amountCents: prices[row.tier], currency: PLATFORM_PRICE_CURRENCY.toUpperCase() };
      }

      // A scheduled take-over: its payer, whose card it charges and whose
      // Me › Plan holds the toggle that cancels it (MESITA-6482).
      const owner = row.status === "scheduled" ? null : liveOwnerOf(await deps.seats(row.place_id), nowMs);
      const consumerId = owner ?? row.payer_id;
      if (!consumerId) {
        report.no_recipient++;
        continue;
      }
      const role: ReminderRole = owner ? "owner" : "payer";
      const notificationId = await deps.remind({
        subscriptionId: row.id,
        periodEnd: row.current_period_end,
        consumerId,
        role,
        amountCents: price.amountCents,
        currency: price.currency,
      });
      if (!notificationId) {
        report.already++;
        continue;
      }
      await deps.push(notificationId, consumerId);
      report.sent++;
    } catch (err) {
      report.failed++;
      console.error("[premier-renewal-reminder] row", row.id, err instanceof Error ? err.message : String(err));
    }
  }
  report.ok = report.failed === 0;
  return report;
}

// ── The words ──────────────────────────────────────────────────────────────

/** "Jun 1, 2027", "1 jun 2027", "1 de jun. de 2027": the day the year
 *  renews, in the device's language, read in UTC as the other Premier
 *  answers (longDay). */
export function renewalDay(iso: string, locale: PushLocale = "en"): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleDateString(dateLocale(locale), { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
}

/** What a premier_renewal row's push says. */
type RenewalWords = { tier: 1 | 2; renewsAt: string; amountCents: number; currency: string; role: ReminderRole };

/** The words a row's payload names; null when it lacks any. Pure. */
function renewalWords(payload: Record<string, unknown>): RenewalWords | null {
  const tier = Number(payload.tier);
  const renewsAt = trimmedText(payload.renews_at);
  const amount = Number(payload.amount_cents);
  const currency = trimmedText(payload.currency);
  if ((tier !== 1 && tier !== 2) || !renewsAt || Number.isNaN(Date.parse(renewsAt))) return null;
  if (!Number.isInteger(amount) || amount <= 0 || !currency) return null;
  return { tier, renewsAt, amountCents: amount, currency, role: payload.role === "owner" ? "owner" : "payer" };
}

/** The locked-screen text in one language: the place's name over "Your
 *  Premier renews on Jun 1, 2027 for US$200.". `data` holds short words
 *  only: the kind and the role, never an amount, an id or a link. */
function premierRenewalPushMessage(placeName: string | null, words: RenewalWords, locale: PushLocale = "en"): PushMessage {
  const name = (placeName ?? "").trim().slice(0, 80);
  const title = name && name !== "(unnamed)" ? name : "Mesita";
  const body = pushText(locale, "premier.renews", {
    tier: TIER_NAME[words.tier],
    date: renewalDay(words.renewsAt, locale),
    amount: moneyLabel(words.amountCents, words.currency),
  });
  return { title, body, data: { kind: PREMIER_RENEWAL_KIND, role: words.role } };
}

/** One premier_renewal row as a push; null when the row does not name what
 *  it needs. The subject is the subscription. */
export function premierRenewalPushEvent(row: {
  notificationId: string;
  consumerId: string;
  payload: Record<string, unknown>;
}): PushEvent | null {
  const subscriptionId = trimmedText(row.payload.key);
  if (!isUuid(row.notificationId) || !isUuid(row.consumerId) || !isUuid(subscriptionId)) return null;
  const words = renewalWords(row.payload);
  if (!words) return null;
  const placeName = trimmedText(row.payload.place_name) || null;
  return {
    notificationId: row.notificationId,
    consumerId: row.consumerId,
    eventType: "premier_renewal_reminder",
    subjectId: subscriptionId,
    message: (locale) => premierRenewalPushMessage(placeName, words, locale),
  };
}

/** The catch-up (a device registering): the window's premier_renewal rows,
 *  newest first, at most `max`, while the switch is on. */
export const premierRenewalCatchUp: CatchUpSource = {
  kind: PREMIER_RENEWAL_KIND,
  pick(_admin, consumerId, rows, _now, allowed, max) {
    if (!allowed("premier_renewal_reminder")) return Promise.resolve([]);
    const owed: PushEvent[] = [];
    for (const row of rows) {
      if (owed.length >= max) break;
      const event = premierRenewalPushEvent({ notificationId: row.id, consumerId, payload: row.payload });
      if (event) owed.push(event);
    }
    return Promise.resolve(owed);
  },
};

// ── The real deps ──────────────────────────────────────────────────────────

/** The database side of a run, on `admin`. */
export function reminderStore(admin: SupabaseClient, post: Post = expoPost): Pick<ReminderDeps, "due" | "reminded" | "remind" | "push"> {
  return {
    async due(fromIso, toIso, livemode, limit) {
      const { data, error } = await admin
        .from("premier_subscriptions")
        .select(SUBSCRIPTION_COLUMNS)
        .in("status", ["active", "scheduled"])
        .eq("cancel_at_period_end", false)
        .eq("livemode", livemode)
        .gt("current_period_end", fromIso)
        .lte("current_period_end", toIso)
        .order("current_period_end", { ascending: true })
        .limit(limit);
      if (error) throw new Error(`premier_subscriptions due renewals: ${error.message}`);
      return (data ?? []) as SubscriptionRow[];
    },
    async reminded(subscriptionId, periodEnd) {
      const { data, error } = await admin
        .from("premier_renewal_reminders")
        .select("id")
        .eq("subscription_id", subscriptionId)
        .eq("current_period_end", periodEnd)
        .maybeSingle();
      if (error) throw new Error(`premier_renewal_reminders read: ${error.message}`);
      return data !== null;
    },
    async remind(a) {
      const { data, error } = await admin.rpc("premier_renewal_remind", {
        p_subscription_id: a.subscriptionId,
        p_period_end: a.periodEnd,
        p_consumer_id: a.consumerId,
        p_role: a.role,
        p_amount_cents: a.amountCents,
        p_currency: a.currency,
      });
      if (error) throw new Error(`premier_renewal_remind: ${error.message}`);
      return typeof data === "string" && data ? data : null;
    },
    async push(notificationId, consumerId) {
      try {
        const { data, error } = await admin.from("consumer_notifications").select("payload").eq("id", notificationId).maybeSingle();
        if (error || !data) return;
        const payload = ((data as { payload?: unknown }).payload ?? {}) as Record<string, unknown>;
        const event = premierRenewalPushEvent({ notificationId, consumerId, payload });
        if (event) await sendPush(admin, event, post);
      } catch {
        console.error("[premier-renewal-reminder] push not sent");
      }
    },
  };
}
