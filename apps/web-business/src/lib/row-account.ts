// WHICH ACCOUNT A ROW BELONGS TO (MESITA-7160): the place's Commerce account
// and its Stripe account on every row of Activity. A place that has had one
// Commerce account reads it in a row's detail only; one that has had more
// reads it on every row too, so what an ended account did stays told apart.

import type { Column } from "@/lib/monitor-columns";

/** Either half is null when the place had none then; an older server sends no
 *  account at all. */
export type RowAccount = { id: string | null; number: number | null; stripe_account_id: string | null };

type Named = { account?: RowAccount | null };

/** In every export; on screen only through `withAccount`. */
export const COMMERCE_ACCOUNT: Column<Named> = {
  label: "Commerce account",
  csvOnly: true,
  text: (r) => (r.account?.number != null ? String(r.account.number) : "—"),
};
export const STRIPE_ACCOUNT: Column<Named> = {
  label: "Stripe account",
  csvOnly: true,
  text: (r) => r.account?.stripe_account_id ?? "—",
};

/** A table's columns on screen: the Commerce account joins them, before the
 *  ID and the status, once the place has had more than one. */
export function withAccount<R extends Named>(columns: Column<R>[], accounts: number | undefined): Column<R>[] {
  if ((accounts ?? 0) < 2) return columns;
  const rest = columns.filter((c) => c.label !== COMMERCE_ACCOUNT.label);
  const at = rest.findIndex((c) => c.label === "ID" || c.label === "Status");
  return [...rest.slice(0, at), { label: COMMERCE_ACCOUNT.label, text: COMMERCE_ACCOUNT.text }, ...rest.slice(at)];
}
