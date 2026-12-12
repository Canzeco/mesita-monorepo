"use client";

import { money, moneyLines, type CustomersAnalytics, type MonitorAnalytics as Analytics, type PayoutsAnalytics } from "@/lib/monitor";
import { useT } from "@/i18n/useT";
import { AnalyticsCard, count, type FourNumbers } from "./AnalyticsCard";

// The four numbers on top of every Monitor page (MESITA-6549, Pato: "one row
// of exactly four numbers"). The server synthesizes them; the numbers today's
// pages showed beyond these four (Last 7/30 days, Returning, Average, Open now,
// Guests who gave, Failed…) were dropped on purpose. A figure an older server
// does not send yet reads "—", never a zero it did not say.

const maybe = (cents: number | undefined, currency: string) => (cents === undefined ? "—" : money(cents, currency));

export function MonitorAnalytics({ analytics, currency }: { analytics: Analytics; currency: string }) {
  const t = useT();
  let rows: FourNumbers;
  if (analytics.kind === "visits") {
    const a = analytics;
    rows = [
      ["Visits", count(a.visits)],
      ["Bills", money(a.billed_cents, currency)],
      ["Paid in credit", maybe(a.credit_cents, currency)],
      ["Tips", money(a.tips_cents, currency)],
    ];
  } else if (analytics.kind === "gifts") {
    const a = analytics;
    rows = [
      ["Gifts sent", count(a.gifts)],
      ["Received", count(a.claimed)],
      ["Waiting", count(a.waiting)],
      ["Taken back", count(a.taken_back)],
    ];
  } else {
    const a = analytics;
    rows = [
      ["Vouchers sold", count(a.vouchers)],
      // What guests paid, and under it what the place got of it: the price
      // less Mesita's share, the voucher ticket's own split.
      ["Guests paid", money(a.paid_cents, currency), a.place_cents === undefined ? null : t("monitor.youGot", { amount: money(a.place_cents, currency) })],
      ["Bonus given", money(a.bonus_cents, currency)],
      ["Refunded", money(a.refunded_cents, currency)],
    ];
  }
  return <AnalyticsCard rows={rows} />;
}

export function CustomersAnalyticsCard({ a, currency }: { a: CustomersAnalytics; currency: string }) {
  const t = useT();
  return (
    <AnalyticsCard
      rows={[
        ["Customers", count(a.customers)],
        ["Visits", count(a.visits)],
        ["Spent", money(a.spent_cents, currency)],
        // The credit guests hold here: what the place owes them.
        ["You owe in food", money(a.owed_cents, currency), t("monitor.owedNote")],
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
        ["Available", moneyLines(a.available), t("monitor.availableNote")],
        ["Pending", moneyLines(a.pending), t("monitor.pendingNote")],
        ["On the way", moneyLines(a.in_transit)],
        ["Paid out", moneyLines(a.paid)],
      ]}
    />
  );
}
