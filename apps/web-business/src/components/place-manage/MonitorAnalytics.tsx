import { money, moneyLines, type CustomersAnalytics, type MonitorAnalytics as Analytics, type PayoutsAnalytics } from "@/lib/monitor";
import { AnalyticsCard, count, type AnalyticsRow } from "./AnalyticsCard";

// Visits and Vouchers analytics (MESITA-4677, Pato: "add analytics to visits
// and vouchers too"), Gifts, Customers and Payouts since MESITA-5368 ("do the
// same grid for Customers, Gifts and Payouts"). The server synthesizes them.
export function MonitorAnalytics({ analytics, currency }: { analytics: Analytics; currency: string }) {
  let rows: AnalyticsRow[];
  if (analytics.kind === "visits") {
    const a = analytics;
    rows = [
      ["Visits", count(a.visits)],
      ["Open now", count(a.open)],
      ["Guests who visited", count(a.guests)],
      ["Returning guests", count(a.returning)],
      ["Last 7 days", count(a.visits7d)],
      ["Last 30 days", count(a.visits30d)],
      ["Billed", money(a.billed_cents, currency), "wide"],
      ["Average bill", money(a.average_bill_cents, currency), "wide"],
      ["Tips", money(a.tips_cents, currency), "wide"],
    ];
  } else if (analytics.kind === "gifts") {
    const a = analytics;
    rows = [
      ["Gifts sent", count(a.gifts)],
      ["Claimed", count(a.claimed)],
      ["Waiting", count(a.waiting)],
      ["Taken back", count(a.taken_back)],
      ["Guests who gave", count(a.senders)],
      ["Friends reached", count(a.friends)],
      ["Last 30 days", count(a.gifts30d)],
      // Each total in its own currency, never the place's (MESITA-5868).
      ["Claimed value", moneyLines(a.claimed_value), "wide"],
      ["Waiting value", moneyLines(a.waiting_value), "wide"],
    ];
  } else {
    const a = analytics;
    rows = [
      ["Vouchers sold", count(a.vouchers)],
      ["Guests who bought", count(a.guests)],
      ["Returning buyers", count(a.returning)],
      ["Last 7 days", count(a.vouchers7d)],
      ["Last 30 days", count(a.vouchers30d)],
      ["Paid", money(a.paid_cents, currency), "wide"],
      ["Bonus given", money(a.bonus_cents, currency), "wide"],
      ["Refunded", money(a.refunded_cents, currency), "wide"],
    ];
  }
  return <AnalyticsCard rows={rows} />;
}

export function CustomersAnalyticsCard({ a, currency }: { a: CustomersAnalytics; currency: string }) {
  return (
    <AnalyticsCard
      rows={[
        ["Customers", count(a.customers)],
        ["Liked your place", count(a.saved)],
        ["Visited", count(a.visited)],
        ["Returning", count(a.returning)],
        ["Bought vouchers", count(a.bought)],
        ["Visits", count(a.visits)],
        ["Spent", money(a.spent_cents, currency), "wide"],
        ["Average spent", money(a.average_spent_cents, currency), "wide"],
        ["You owe", money(a.owed_cents, currency), "wide"],
      ]}
    />
  );
}

// Every amount in the Stripe account's own currency, one line per currency
// (MESITA-5868): the place's currency is no input here.
export function PayoutsAnalyticsCard({ a }: { a: PayoutsAnalytics }) {
  return (
    <AnalyticsCard
      rows={[
        ["Available", moneyLines(a.available), "wide"],
        ["Pending", moneyLines(a.pending), "wide"],
        ["On the way", moneyLines(a.in_transit), "wide"],
        ["Paid out", moneyLines(a.paid), "wide"],
        ["Payouts", count(a.payouts)],
        ["Failed", count(a.failed)],
        ["Last 7 days", moneyLines(a.paid7d), "wide"],
        ["Last 30 days", moneyLines(a.paid30d), "wide"],
      ]}
    />
  );
}
