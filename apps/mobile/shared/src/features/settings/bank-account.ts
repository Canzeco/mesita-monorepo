import { z } from "zod";

import { callEdge, EdgeError } from "@/lib/edge";

// THE BANK ACCOUNT MESITA PAYS A GUEST IN (MESITA-7132): one per guest, for
// their commissions (Me › Referrals) and their Refunds (MESITA-7131). Stripe's
// form holds it; the phone only opens the form and reads whether Stripe can
// pay it. Both calls answer 404 `not_available` while bank payouts are closed
// (`global_payouts`). The card is components/bank-account-card.tsx.

const refusalCode = (err: unknown): string | null => (err instanceof EdgeError ? err.code : null);

export type BankAccount = {
  /** Bank payouts are open: the guest can add a bank account. */
  open: boolean;
  added: boolean;
  /** Stripe can pay it. */
  ready: boolean;
};

export const BANK_ACCOUNT_KEY = ["bank-account"] as const;

export function readBankAccount(signal?: AbortSignal): Promise<BankAccount> {
  return callEdge("consumer-payout-account-get", {}, z.object({ state: z.string(), bank_added: z.boolean().catch(false) }), { signal }).then(
    (answer): BankAccount => ({ open: true, added: answer.bank_added, ready: answer.state === "ready" }),
    (err: unknown): BankAccount => {
      if (refusalCode(err) === "not_available") return { open: false, added: false, ready: false };
      throw err;
    },
  );
}

/** What an Add bank account tap came to: Stripe's form, a question, or why not. */
export type BankFormEnd =
  | { kind: "url"; url: string }
  /** Bank payouts were switched off mid-session. */
  | { kind: "closed" }
  /** Stripe needs an email and the account has none: ask for one. */
  | { kind: "email" }
  | { kind: "refused"; key: string };

/** The refusal an Add bank account answer maps to. Pure. */
export function bankRefusalKey(code: string | null): string {
  switch (code) {
    case "no_profile":
      return "mePartners.noProfile";
    case "invalid":
      return "mePartners.bankEmailBad";
    case "stripe_off":
      return "mePartners.stripeOff";
    case "stripe":
      return "mePartners.stripeFailed";
    default:
      return "mePartners.connectFailed";
  }
}

/** A fresh link to Stripe's form, where the guest types or changes their
 *  bank account; it returns to `returnUrl`, an https address on mesita.ai or
 *  a subdomain (@/lib/web-return). `email` only when the server asked. */
export function startBankForm(returnUrl: string, email?: string): Promise<BankFormEnd> {
  return callEdge(
    "consumer-payout-account-start",
    { return_url: returnUrl, ...(email ? { email } : {}) },
    z.object({ url: z.string() }),
    { mutation: true },
  ).then(
    (answer): BankFormEnd => ({ kind: "url", url: answer.url }),
    (err: unknown): BankFormEnd => {
      const code = refusalCode(err);
      if (code === "not_available") return { kind: "closed" };
      if (code === "email_needed") return { kind: "email" };
      return { kind: "refused", key: bankRefusalKey(code) };
    },
  );
}

/** Back from Stripe's form: the server reads the bank account from Stripe
 *  again, so the next standing read is true. A failure is silent: the pull
 *  reads it again. */
export function bankFormReturned(): Promise<void> {
  return callEdge("consumer-payout-account-get", { returned: true }, z.object({}).passthrough()).then(
    () => undefined,
    () => undefined,
  );
}
