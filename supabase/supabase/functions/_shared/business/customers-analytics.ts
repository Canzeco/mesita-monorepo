// Customers analytics (MESITA-5368, Pato: "do the same grid for Customers,
// Gifts and Payouts"). Pure: synthesized from every place_customers row on
// the first, unfiltered load, never stored (Rules §2).

export type CustomerRow = {
  owed_cents: number;
  saved: boolean;
  visits: number;
  spent_cents: number;
  vouchers: number;
};

export type CustomersAnalytics = {
  customers: number;
  saved: number;
  visited: number;
  returning: number;
  bought: number;
  visits: number;
  spent_cents: number;
  average_spent_cents: number;
  owed_cents: number;
};

export function synthesizeCustomers(rows: CustomerRow[]): CustomersAnalytics {
  const visited = rows.filter((r) => r.visits > 0);
  const spent = rows.reduce((s, r) => s + r.spent_cents, 0);
  const spenders = rows.filter((r) => r.spent_cents > 0).length;
  return {
    customers: rows.length,
    saved: rows.filter((r) => r.saved).length,
    visited: visited.length,
    returning: rows.filter((r) => r.visits >= 2).length,
    bought: rows.filter((r) => r.vouchers > 0).length,
    visits: rows.reduce((s, r) => s + r.visits, 0),
    spent_cents: spent,
    average_spent_cents: spenders ? Math.round(spent / spenders) : 0,
    owed_cents: rows.reduce((s, r) => s + r.owed_cents, 0),
  };
}
