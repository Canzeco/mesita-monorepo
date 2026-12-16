// One confirmed press of Pay on one or several rows (MESITA-7133). Each row
// has its own request id. While nobody knows whether a row was paid (the
// answer was lost, or Mesita or Stripe broke), its id is kept, so the next
// press asks about the same payment and never makes a second one. A clear
// answer ends the id: the press after it is a new one.

import type { PayoutItem, PayoutsPage, PayPress, PayResult } from "./actions";

/** Rows in one request: each is several calls to Stripe. */
export const PER_REQUEST = 5;

/** What a row pays, whatever section it stands in. */
export const rowId = (r: PayoutItem): string => r.refund_id ?? `${r.consumer_id}:${r.currency}`;

export type RowOutcome = { row: PayoutItem; result: PayResult };

type Send = (page: PayoutsPage, rows: PayPress[]) => Promise<{ ok: true; results: PayResult[] } | { ok: false; refused: boolean; error: string }>;

/** `no_answer`, `failed` and `stripe`: it may have been sent. */
const unknown = (r: PayResult) => !r.ok && ["no_answer", "failed", "stripe"].includes(r.code ?? "");

/** Pays the rows a few at a time, in order. A request that fails marks its
 *  own rows and the next ones are still sent. `ids` outlives the press. */
export async function pressPay(
  page: PayoutsPage,
  rows: PayoutItem[],
  ids: Map<string, string>,
  send: Send,
  newId: () => string = () => crypto.randomUUID(),
): Promise<RowOutcome[]> {
  const out: RowOutcome[] = [];
  for (let i = 0; i < rows.length; i += PER_REQUEST) {
    const part = rows.slice(i, i + PER_REQUEST);
    const presses = part.map((row): PayPress => {
      // A payout that failed is over: paying it again is a new payment.
      const request_id = (row.can.includes("cancel") ? undefined : ids.get(rowId(row))) ?? newId();
      ids.set(rowId(row), request_id);
      const base = { request_id, expected_cents: row.amount_cents };
      return row.refund_id ? { ...base, refund_id: row.refund_id } : { ...base, consumer_id: row.consumer_id!, currency: row.currency };
    });
    const answer = await send(page, presses).catch(() => ({ ok: false as const, refused: false, error: "no answer" }));
    part.forEach((row, n) => {
      const { request_id } = presses[n];
      const result = (answer.ok ? answer.results.find((r) => r.request_id === request_id) : undefined) ?? {
        request_id,
        ok: false,
        code: !answer.ok && answer.refused ? "refused" : "no_answer",
        amount_cents: null,
        payout_id: null,
        failure_code: null,
        payable_at: null,
      };
      if (!unknown(result)) ids.delete(rowId(row));
      out.push({ row, result });
    });
  }
  return out;
}
