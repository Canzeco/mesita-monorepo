// WHICH ACCOUNT A ROW BELONGS TO (MESITA-7160; the web's lib/row-account.ts):
// the place's Commerce account and its Stripe account on every row of
// Activity. A place that has had one Commerce account reads it in a row's
// sheet only; one that has had more reads it on every row too.

import { z } from "zod";

/** Either half is null when the place had none then; an older server sends no
 *  account at all. */
export const rowAccount = z
  .object({ id: z.string().nullable(), number: z.number().nullable(), stripe_account_id: z.string().nullable() })
  .nullish()
  .catch(null);
export type RowAccount = z.infer<typeof rowAccount>;

/** How many Commerce accounts the place has had. */
export const accountCount = z.number().optional().catch(undefined);

type Named = { account?: RowAccount };

/** Both columns, as every export writes them. */
export const ACCOUNT_CSV = [
  { label: "Commerce account", cell: (r: Named) => (r.account?.number != null ? String(r.account.number) : "—") },
  { label: "Stripe account", cell: (r: Named) => r.account?.stripe_account_id ?? "—" },
];

/** The two lines under a row's details; none for a row with neither. */
export function accountLines(account: RowAccount | undefined): { label: string; value: string; muted: true; rule: boolean }[] {
  return ACCOUNT_CSV.map((c) => ({ label: c.label, value: c.cell({ account }) }))
    .filter((l) => l.value !== "—")
    .map((l, i) => ({ ...l, muted: true as const, rule: i === 0 }));
}

/** The line a row adds once the place has had more than one account. */
export function accountRowLine(row: Named, accounts: number | undefined): { label: string; value: string; numeric: true }[] {
  return (accounts ?? 0) < 2 ? [] : [{ label: ACCOUNT_CSV[0].label, value: ACCOUNT_CSV[0].cell(row), numeric: true as const }];
}
