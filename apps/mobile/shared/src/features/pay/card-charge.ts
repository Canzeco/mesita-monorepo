// ONE CARD PAY OF A BILL, TO ITS ANSWER (MESITA-6785). The server answers the
// same Pay (bill, version, card) with the same payment, never a second one,
// so a lost answer and a closed bank check are both settled by sending it
// again: paid, refused with the bill open again, or the check to continue.

import { EdgeError } from "@/lib/edge";

import type { PrepayCardStep } from "./voucher-api";
import { billCardNext } from "./bill-card";

export type CardPay = { billId: string; version: number; cardId: string; useCredits: boolean };

export type CardPayEnd =
  /** Paid, or the bank is still working: the bill's read says which. */
  | { end: "sent" }
  /** The bank's check is still open: "Continue the bank check". */
  | { end: "check" }
  | { end: "refused"; code: string | null; line: string | null }
  /** The bill itself moved (a new version, taken, ended): read it. */
  | { end: "read"; code: string | null }
  | { end: "lost"; code: string | null };

/** Sent again at most this often after the first, this far apart. */
export const CARD_REPLAYS = 3;
const CARD_REPLAY_WAIT_MS = 2_000;

/** No answer, or one that says the payment is still on its way. */
function unknown(err: unknown): boolean {
  if (!(err instanceof EdgeError)) return true;
  if (err.code === "in_progress" || err.code === "confirming") return true;
  if (err.kind === "network" || err.kind === "unreadable") return true;
  return err.kind === "server" && err.code !== "card_failed" && err.code !== "try_again";
}

/** Answers about the door, not the payment: after a lost one they prove nothing. */
const DOOR = ["card_off", "no_account", "card_not_found", "try_again"];
const BILL = ["quote_changed", "received", "nothing_to_charge", "gone", "ended", "already_final", "too_many_open", "try_again"];

export async function payCardBill(o: {
  send: () => Promise<{ card: PrepayCardStep | null }>;
  bankCheck: (step: PrepayCardStep) => Promise<void>;
  sleep?: (ms: number) => Promise<void>;
  onReplay?: (why: "lost" | "bank_check") => void;
}): Promise<CardPayEnd> {
  const sleep = o.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  let checked = false;
  let unsure = false;
  let code: string | null = null;
  for (let n = 0; n <= CARD_REPLAYS; n += 1) {
    try {
      const answer = await o.send();
      if (billCardNext(answer) !== "bank_check" || !answer.card) return { end: "sent" };
      if (checked) return { end: "check" };
      checked = true;
      // However the sheet closes, the same Pay asked again says how it ended.
      await o.bankCheck(answer.card).catch(() => undefined);
      o.onReplay?.("bank_check");
    } catch (err) {
      code = err instanceof EdgeError ? err.code : null;
      if (unknown(err) || (unsure && code !== null && DOOR.includes(code))) {
        unsure = true;
        if (n === CARD_REPLAYS) break;
        o.onReplay?.("lost");
        await sleep(CARD_REPLAY_WAIT_MS);
        continue;
      }
      if (code !== null && BILL.includes(code)) return { end: "read", code };
      return { end: "refused", code, line: err instanceof EdgeError && err.kind === "refusal" ? err.message : null };
    }
  }
  return checked && !unsure ? { end: "check" } : { end: "lost", code };
}

// The card Pays this phone sent, by bill, outside the screen: a guest who
// leaves and comes back to a bill still confirming can have it asked again.
const sentByBill = new Map<string, CardPay>();
export const sentCardPays = {
  get: (billId: string): CardPay | null => sentByBill.get(billId) ?? null,
  set: (pay: CardPay) => void sentByBill.set(pay.billId, pay),
  clear: (billId: string) => void sentByBill.delete(billId),
};

// The bill "Use my credits" was switched off on (MESITA-7096): a guest who
// leaves and comes back still owes the whole amount they were shown.
let offBill: string | null = null;
export const creditsOffBill = {
  get: (): string | null => offBill,
  set: (billId: string | null) => void (offBill = billId),
};

// The card added from a bill, by that bill: Pay Bill picks this id, never a
// comparison of lists.
const addedByBill = new Map<string, string>();
export const addedCards = {
  put: (billId: string, cardId: string) => void addedByBill.set(billId, cardId),
  take: (billId: string): string | null => {
    const id = addedByBill.get(billId) ?? null;
    addedByBill.delete(billId);
    return id;
  },
};
