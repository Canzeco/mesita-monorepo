"use client";

import { money, moneyLines, type CustomersAnalytics, type MonitorAnalytics as Analytics, type PayoutsAnalytics } from "@/lib/monitor";
import { useT } from "@/i18n/useT";
import { useCapabilities } from "@/lib/place-tab";
import { AnalyticsCard, count, type FourNumbers } from "./AnalyticsCard";

// The four numbers on top of every Monitor page (MESITA-6549, Pato: "one row
// of exactly four numbers"). The server synthesizes them; the numbers today's
// pages showed beyond these four (Last 7/30 days, Returning, Average, Open now,
// Guests who gave, Failed…) were dropped on purpose. A figure an older server
// does not send yet reads "—", never a zero it did not say.

const maybe = (cents: number | undefined, currency: string) => (cents === undefined ? "—" : money(cents, currency));

/** `rewards` (Visits, MESITA-7750): the list also holds reward visits, which
 *  no number here counts, so Visits says where they are counted. */
export function MonitorAnalytics({ analytics, currency, rewards = false }: { analytics: Analytics; currency: string; rewards?: boolean }) {
  const t = useT();
  let rows: FourNumbers;
  if (analytics.kind === "visits") {
    const a = analytics;
    rows = [
      [t("common.label.visits"), count(a.visits), t(rewards ? "monitor.note.visitsWithRewards" : "monitor.note.visits")],
      [t("monitor.label.bills"), money(a.billed_cents, currency), t("monitor.note.bills")],
      [t("monitor.label.paidInCredit"), maybe(a.credit_cents, currency), t("monitor.note.paidInCredit")],
      [t("monitor.label.tips"), money(a.tips_cents, currency), t("monitor.note.tips")],
    ];
  } else if (analytics.kind === "gifts") {
    const a = analytics;
    rows = [
      [t("monitor.label.giftsSent"), count(a.gifts), t("monitor.note.giftsSent")],
      [t("monitor.label.received"), count(a.claimed), t("monitor.note.received")],
      [t("monitor.label.waiting"), count(a.waiting), t("monitor.note.waiting")],
      [t("monitor.label.takenBack"), count(a.taken_back), t("monitor.note.takenBack")],
    ];
  } else {
    const a = analytics;
    rows = [
      [t("monitor.label.vouchersSold"), count(a.vouchers), t("monitor.note.vouchersSold")],
      // What guests paid, and under it what the place got of it: the price
      // less Mesita's share, the voucher ticket's own split.
      [t("monitor.label.guestsPaid"), money(a.paid_cents, currency), a.place_cents === undefined ? t("monitor.note.guestsPaid") : t("monitor.note.guestsPaidYouGot", { amount: money(a.place_cents, currency) })],
      [t("monitor.label.bonusGiven"), money(a.bonus_cents, currency), t("monitor.note.bonusGiven")],
      [t("monitor.label.refunded"), money(a.refunded_cents, currency), t("monitor.note.refunded")],
    ];
  }
  return <AnalyticsCard rows={rows} />;
}

export function CustomersAnalyticsCard({ a, currency }: { a: CustomersAnalytics; currency: string }) {
  const t = useT();
  // MESITA-7700: three of the four are money (visits, spent, owed); with
  // Payments off the card goes and the table's head keeps the count.
  const paymentsOn = useCapabilities().payments;
  if (!paymentsOn) return null;
  return (
    <AnalyticsCard
      rows={[
        [t("common.label.customers"), count(a.customers), t("monitor.note.customers")],
        [t("common.label.visits"), count(a.visits), t("monitor.note.customerVisits")],
        [t("monitor.label.spent"), money(a.spent_cents, currency), t("monitor.note.spent")],
        // The credit guests hold here: what the place owes them.
        [t("monitor.label.youOwe"), money(a.owed_cents, currency), t("monitor.note.owe")],
      ]}
    />
  );
}

// Every amount in the Stripe account's own currency, one line per currency
// (MESITA-5868): the place's currency is no input here.
export function PayoutsAnalyticsCard({ a }: { a: PayoutsAnalytics }) {
  const t = useT();
  return (
    <AnalyticsCard
      rows={[
        [t("monitor.label.available"), moneyLines(a.available), t("monitor.note.available")],
        [t("monitor.label.pending"), moneyLines(a.pending), t("monitor.note.pending")],
        [t("monitor.label.onTheWay"), moneyLines(a.in_transit), t("monitor.note.onTheWay")],
        [t("monitor.label.paidOut"), moneyLines(a.paid), t("monitor.note.paidOut")],
      ]}
    />
  );
}
