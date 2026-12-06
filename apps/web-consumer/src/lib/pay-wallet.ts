// Wallet's Pay Here and Method (MESITA-4485). A failed bill read must not
// look like a clear bill, and a missing card list must not look like Add card.

import { useEffect, useState, useSyncExternalStore } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import { apiListCards, isExpired, payMethodOf, type PayMethod, type SavedCard } from "@/lib/api/cards";

/** The remembered card if it is still saved, else the first, else none.
 *  A just-refused card (`exclude`) is never picked by default (MESITA-4117).
 *  Moved here from pay-cards.ts when the bill's card left (MESITA-4708). */
export function pickCard(cards: SavedCard[] | null, remembered: string | null, exclude: string | null = null): string | null {
  if (!cards) return null;
  if (remembered && remembered !== exclude && cards.some((c) => c.id === remembered)) return remembered;
  return cards.find((c) => c.id !== exclude)?.id ?? null;
}

// THE DEFAULT WAY TO PAY (MESITA-4526). One answer for the Wallet header,
// the Payment methods page and checkout:
//
//   stored apple_pay/google_pay, in this browser  -> that wallet
//   stored card, a wallet not in this browser, or never chosen
//                                                 -> the default card
//   no usable card                                -> null ("Add payment method")
//
// The default card is the one checkout preselects: the remembered card if it
// is still saved and not expired, else the first non-expired one (Stripe's
// order, newest first).

export type DefaultMethod = { kind: "card"; card: SavedCard } | { kind: "apple_pay" } | { kind: "google_pay" } | null;

/** Whether this browser is Apple's (Apple Pay, no Google Pay button). The
 *  only test the app has without a place's Stripe element (MESITA-4397). */
export function isApplePhone(): boolean {
  return typeof window !== "undefined" && "ApplePaySession" in window;
}

const noSubscribe = () => () => {};

/** Whether this browser is Apple's, read after hydration (false on the
 *  server, so the first paint never claims Apple Pay). */
export function useApplePhone(): boolean {
  return useSyncExternalStore(noSubscribe, isApplePhone, () => false);
}

/** Which phone wallets this browser has: Apple Pay by Apple's own session,
 *  Google Pay only after Stripe's canMakePayment says so (MESITA-6091). */
export type BrowserWallets = { apple: boolean; google: boolean };

let googleProbe: Promise<boolean | null> | null = null;

/** Whether Stripe confirms Google Pay in this browser, asked with the
 *  server's publishable key. A missing key, an Apple browser, a failure or a
 *  check that never answers is a no, so the default falls back to the card;
 *  only Stripe's own answer is remembered, a failure is asked again. */
export async function probeGooglePay(key: string | null): Promise<boolean> {
  if (typeof window === "undefined" || !key || isApplePhone()) return false;
  googleProbe ??= (async () => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const { loadStripe } = await import("@stripe/stripe-js");
      const stripe = await loadStripe(key);
      const ask = stripe?.paymentRequest({ country: "MX", currency: "mxn", total: { label: "Mesita", amount: 100 } });
      const can = await Promise.race([
        ask?.canMakePayment(),
        new Promise<null>((r) => {
          timer = setTimeout(() => r(null), 4000);
        }),
      ]);
      return can ? can.googlePay === true : null;
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
    }
  })();
  const answer = await googleProbe;
  if (answer === null) googleProbe = null;
  return answer === true;
}

/** The wallets this browser has, read after hydration: Apple at once, Google
 *  once Stripe answers (false until then). The key comes from the server's
 *  cards answer (consumer-cards-list). */
export function useBrowserWallets(getSupabase: () => SupabaseClient): BrowserWallets {
  const apple = useApplePhone();
  const [google, setGoogle] = useState(false);
  useEffect(() => {
    let off = false;
    void apiListCards(getSupabase())
      .then((r) => probeGooglePay(r.publishable_key))
      .catch(() => false)
      .then((ok) => {
        if (!off) setGoogle(ok);
      });
    return () => {
      off = true;
    };
  }, [getSupabase]);
  return { apple, google };
}

/** Whether a phone wallet can be used in this browser. */
export function walletInBrowser(wallet: "apple_pay" | "google_pay", here: BrowserWallets): boolean {
  return wallet === "apple_pay" ? here.apple : here.google;
}

/** The card checkout preselects: remembered if still usable, else the first
 *  non-expired one, else none. */
export function defaultCard(cards: SavedCard[], remembered: string | null, now: Date = new Date()): SavedCard | null {
  const usable = cards.filter((c) => !isExpired(c, now));
  const id = pickCard(usable, remembered);
  return usable.find((c) => c.id === id) ?? null;
}

export function defaultMethod(
  stored: unknown,
  cards: SavedCard[],
  here: BrowserWallets,
  remembered: string | null = null,
  now: Date = new Date(),
): DefaultMethod {
  const s: PayMethod | null = payMethodOf(stored);
  if ((s === "apple_pay" || s === "google_pay") && walletInBrowser(s, here)) return { kind: s };
  const card = defaultCard(cards, remembered, now);
  return card ? { kind: "card", card } : null;
}

/** undefined: not asked yet (bone). null: Stripe failed (Retry). []: Add card. */
export function methodFace(cards: unknown): "bone" | "retry" | "add" | "card" {
  if (cards === undefined) return "bone";
  if (cards === null) return "retry";
  if (Array.isArray(cards) && cards.length === 0) return "add";
  if (Array.isArray(cards) && cards.length > 0) return "card";
  return "retry";
}
