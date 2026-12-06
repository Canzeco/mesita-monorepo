"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { apiGetWallet, WALLET_CACHE_KEY, type Wallet, type WalletBalance } from "@/lib/api/wallet";
import { useBalanceLive } from "@/lib/realtime/use-balance-live";
import { writeCached } from "@/lib/screen-cache";
import { href } from "@/lib/routes/href";
import { useLazyBrowserSupabase } from "@/lib/supabase/browser";
import { toast } from "@/lib/toast";
import type { WalletCardModel } from "./WalletCard";
import { say } from "@/i18n/say";

// ONE READ, ONE PAINT (MESITA-3814): /wallet asks `withCards`, so its saved
// cards ride this same read and the page draws once.
//
// THE WALLET'S MONEY, read once for both Wallet screens (MESITA-3614): the
// rails at /wallet and a place's Loyalty Card at /wallet/place/<placeId>. Money
// comes from consumer-wallet-get only; nothing here adds anything up
// (MESITA-3098).
//
// Checkout comes back with `?prepay=<session>` (_shared/wallet/vouchers.ts), on the
// Loyalty Card of the place the guest bought at (MESITA-3617): the read credits it, the toast says what the server said, and the parameter
// is dropped so a reload does not ask again. While the server is still
// confirming a purchase (`settling`) the screen says so and asks again.
//
// ONLY MESITA PAY PLACES WITH CREDIT OR HISTORY (MESITA-3514, Pato,
// 2026-11-08): a card per balance row, no catalog read. A $0 balance shows
// only while its place takes Mesita Payments (or the guest pinned it,
// MESITA-3611); money held never hides.
//
// LIVE (MESITA-5803): a balance or purchase event on the guest's channel
// re-reads at once (a gift received, a bonus turned Available, a voucher
// credited), so an open Wallet follows the server without a timer. The
// settling retry below stays: it is the fallback when no event comes.

const PREPAY_PARAM = "prepay";
/** A purchase the server is still confirming is asked about again. */
const SETTLING_RETRY_MS = 4_000;

export type CreditRow = { card: WalletCardModel; balance: WalletBalance; placeId: string; placeSlug: string };

function hasMoney(b: WalletBalance): boolean {
  return b.available_cents > 0 || b.pending_cents > 0;
}

function newestFirst(a: WalletBalance, b: WalletBalance): number {
  return b.last_at.localeCompare(a.last_at);
}

/** Money held always shows; a $0 balance only where Mesita Payments is on. */
function shows(b: WalletBalance): boolean {
  return hasMoney(b) || b.pinned === true || b.place?.mesita_pay === true;
}

function creditRow(b: WalletBalance): CreditRow {
  return {
    balance: b,
    placeId: b.place_id,
    placeSlug: b.place?.slug ?? b.place_id,
    card: {
      key: `${b.place_id}:${b.currency}`,
      name: b.place?.name ?? "A Mesita place",
      photo: b.place?.photo ?? null,
      tier: b.place?.boost_tier ?? null,
      currency: b.currency,
      available_cents: b.available_cents,
      pending_cents: b.pending_cents,
      hasBalance: true,
      // Every card opens its Loyalty Card page: history, Pay here, Fund, Gift.
      tap: { kind: "link", href: href("walletPlace", { placeId: b.place_id }) },
    },
  };
}

function sayOutcome(w: Wallet) {
  switch (w.outcome) {
    case "credited":
    case "already_paid":
      toast.success(say("pay.wallet.added"));
      return;
    case "expired":
      toast(say("pay.wallet.checkoutCancelled"));
      return;
    case "pending":
      toast(say("pay.wallet.confirmingPayment"));
      return;
    default:
      return;
  }
}

export function useWallet({ withCards = false }: { withCards?: boolean } = {}): {
  wallet: Wallet | null;
  failed: boolean;
  /** Shown balances as cards: money first, newest first; then $0 ones. */
  credits: CreditRow[] | null;
  reread: () => void;
  /** A purchase is still being confirmed: its card may not be here yet. */
  confirming: boolean;
} {
  const getSupabase = useLazyBrowserSupabase();
  const [wallet, setWallet] = useState<Wallet | null>(null);
  const [failed, setFailed] = useState(false);
  const [nonce, setNonce] = useState(0);
  const [awaiting, setAwaiting] = useState(false);
  // The read's own copy of `awaiting`: a failed read retries while a purchase
  // is confirming, but `awaiting` changing must not start a read by itself.
  const awaitingRef = useRef(false);
  // The ?prepay checkout session, held until a read that carried it succeeds.
  const sessionRef = useRef<string | undefined>(undefined);
  const toldPendingRef = useRef(false);

  useEffect(() => {
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    // The checkout session is kept until a read that carried it answers: a
    // failed read must not lose the purchase the guest paid for.
    if (!sessionRef.current) sessionRef.current = new URLSearchParams(window.location.search).get(PREPAY_PARAM) ?? undefined;
    const session = sessionRef.current;
    void apiGetWallet(getSupabase(), session, { withCards })
      .then((w) => {
        if (cancelled) return;
        setWallet(w);
        // Kept for the pages a row opens (a credit movement, MESITA-3753): a
        // voucher bought a moment ago is in this read, not in an older one.
        writeCached(WALLET_CACHE_KEY, w);
        setFailed(false);
        if (session) {
          // "Confirming" is said once, however many retries it takes.
          if (w.outcome !== "pending" || !toldPendingRef.current) sayOutcome(w);
          if (w.outcome === "pending") toldPendingRef.current = true;
          const params = new URLSearchParams(window.location.search);
          if (params.has(PREPAY_PARAM)) {
            params.delete(PREPAY_PARAM);
            const q = params.toString();
            window.history.replaceState(window.history.state, "", `${window.location.pathname}${q ? `?${q}` : ""}`);
          }
        }
        // Still confirming: ask once more after a moment.
        const pending = w.settling || (session !== undefined && w.outcome === "pending");
        // A purchase still pending asks again with the same session.
        if (!pending) sessionRef.current = undefined;
        awaitingRef.current = pending;
        setAwaiting(pending);
        if (pending) {
          timer = setTimeout(() => {
            if (!cancelled) setNonce((n) => n + 1);
          }, SETTLING_RETRY_MS);
        }
      })
      .catch(() => {
        if (cancelled) return;
        setFailed(true);
        // A purchase still confirming is asked about again: one lost read must
        // not leave "Confirming" on screen for good.
        if (awaitingRef.current) timer = setTimeout(() => setNonce((n) => n + 1), SETTLING_RETRY_MS);
      });
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, [getSupabase, withCards, nonce]);

  // Derived, never stored: a balance that appears on a settling retry takes
  // its card on the next render.
  const credits = useMemo(() => {
    if (!wallet) return null;
    const shown = wallet.balances.filter(shows);
    return [
      ...shown.filter(hasMoney).sort(newestFirst),
      ...shown.filter((b) => !hasMoney(b)).sort(newestFirst),
    ].map(creditRow);
  }, [wallet]);

  const reread = useCallback(() => setNonce((n) => n + 1), []);
  useBalanceLive(reread, { purchases: true });
  return { wallet, failed, credits, reread, confirming: awaiting };
}
