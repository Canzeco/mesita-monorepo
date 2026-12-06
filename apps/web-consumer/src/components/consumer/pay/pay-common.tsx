"use client";

import { SizedImg } from "@mesita/place-profile";
import { EFError } from "@/lib/api/_invoke";
import { apiGetWallet, WALLET_CACHE_KEY, type PayPlace, type PayProof, type Wallet } from "@/lib/api/wallet";
import type { GuestVisit } from "@/lib/api/tab";
import { useBalanceLive } from "@/lib/realtime/use-balance-live";
import { readCached } from "@/lib/screen-cache";
import { useLazyBrowserSupabase } from "@/lib/supabase/browser";
import { useCachedQuery } from "@/lib/use-cached-query";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { say } from "@/i18n/say";

// What the Pay screens share. MESITA-3614 split the one Pay page into a
// screen per address (the list, the bill at the table, the receipt) and the
// form sheet any of them can open.

/** "Couldn't reach Mesita. Tap again.", in the guest's language. */
export const networkFailure = () => say("pay.networkFailure");

/** The quiet second button under the pink one: Done, Refresh. */
export const QUIET_BUTTON_CLASS =
  "border-border bg-card hover:bg-muted min-h-12 w-full rounded-2xl border px-4 text-base font-semibold transition";

/** The two buttons of every "Cancel this bill?" dialog (MESITA-4239, Pato:
 *  "this button must be red, and smaller ... non standardized"): the red
 *  Cancel bill beside an outlined Keep it, both the standard dialog size
 *  (h-11, text-sm, round), as the reservation cancel dialog. */
export function CancelBillButtons({ busy, disabled, onCancel, onKeep }: { busy?: boolean; disabled?: boolean; onCancel: () => void; onKeep: () => void }) {
  return (
    <div className="mt-4 flex gap-2">
      <Button variant="danger" className="flex-1 px-4 text-sm font-semibold" disabled={disabled} onClick={onCancel}>
        {busy ? "Cancelling…" : "Cancel bill"}
      </Button>
      <button
        type="button"
        className="border-border bg-card hover:bg-muted inline-flex h-11 flex-1 items-center justify-center rounded-full border px-4 text-sm font-semibold transition"
        onClick={onKeep}
      >
        Keep it
      </button>
    </div>
  );
}

/** A 403 or 404 on the read: the payment is not this guest's. */
export const isGone = (e: unknown) => e instanceof EFError && (e.status === 403 || e.status === 404);

/** A payment that is neither settled nor closed: the page keeps confirming. */
export const isOpen = (p: PayProof) => p.status === "open" || p.status === "opening";

/** MESITA-3709: the guest's own payments (guest tabs) on this device, newest
 *  first, so the Pay list shows them In progress and their QR survives a
 *  reload. The QR's link (service.mesita.ai/tab/<token>) is only a key to the
 *  waiter's Verify page; it is kept until the waiter verifies or the
 *  three-hour window ends. The server is the truth. */
const GUEST_TABS_KEY = "mesita.pay.guest-tabs";
const guestQrKey = (tabId: string) => `mesita.pay.guest-token.${tabId}`;

export function readGuestTabIds(): string[] {
  try {
    const v = JSON.parse(window.localStorage.getItem(GUEST_TABS_KEY) ?? "[]") as unknown;
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string").slice(0, 10) : [];
  } catch {
    return [];
  }
}

export function rememberGuestTab(tabId: string, qrUrl: string | null) {
  try {
    const ids = [tabId, ...readGuestTabIds().filter((x) => x !== tabId)].slice(0, 10);
    window.localStorage.setItem(GUEST_TABS_KEY, JSON.stringify(ids));
    if (qrUrl) window.localStorage.setItem(guestQrKey(tabId), qrUrl);
  } catch {
    // Private mode: the list forgets it and the QR is minted again on reload.
  }
}

export function forgetGuestTab(tabId: string) {
  try {
    window.localStorage.setItem(GUEST_TABS_KEY, JSON.stringify(readGuestTabIds().filter((x) => x !== tabId)));
    window.localStorage.removeItem(guestQrKey(tabId));
  } catch {
    // Nothing to forget.
  }
}

export function readGuestQr(tabId: string): string | null {
  try {
    return window.localStorage.getItem(guestQrKey(tabId));
  } catch {
    return null;
  }
}

/** A place as the QR and the bill draw it: its name, photo and the guest's
 *  credits there. */
export type CreditPlace = Pick<PayPlace, "place_id" | "name" | "photo" | "currency" | "available_cents" | "pending_cents">;

/** THE GUEST'S CREDITS, ONE READ (MESITA-6057). The QR and the bill used to
 *  load the whole Pay list (consumer-pay-places-list, every place the guest
 *  can pay at) to find one place's name, photo and credits. They read the
 *  Wallet instead, the guest's own places with money, kept under the key
 *  Tickets and Me share, so it is usually in hand already; a balance move
 *  re-reads it. Null while it loads or after a failed read. */
export function useCreditPlaces(): CreditPlace[] | null {
  const getSupabase = useLazyBrowserSupabase();
  const wallet = useCachedQuery<Wallet>(WALLET_CACHE_KEY, () => apiGetWallet(getSupabase()), { ttl: 2 * 60 * 1000 });
  useBalanceLive(wallet.reload);
  const balances = wallet.data?.balances;
  if (!balances) return null;
  return balances.map((b) => ({
    place_id: b.place_id,
    name: b.place?.name ?? null,
    photo: b.place?.photo ?? null,
    currency: b.currency,
    // What the Pay tab can spend there now, the Pay list's available_cents.
    available_cents: b.spendable_cents,
    pending_cents: b.pending_cents,
  }));
}

/** A place's photo for a bill at a place the guest holds no credits at:
 *  the visits read, when one is kept (PayCodeScreen reads it as the bill is
 *  paid). Never a read of its own. */
export function keptVisitPhoto(placeId: string): string | null {
  return readCached<{ visits: GuestVisit[] }>("activity-visits")?.visits.find((v) => v.place.id === placeId)?.place.photo_url ?? null;
}

/** The place's profile picture, or its first letter: always a circle (Pato,
 *  2026-11-24, MESITA-4832: "profile picture must be circular").  */
export function PlacePhoto({ place, className }: { place: Pick<PayPlace, "photo" | "name">; className: string }) {
  return (
    <span className={cn("bg-muted shrink-0 overflow-hidden rounded-full ring-1 ring-black/5", className)} aria-hidden>
      {place.photo ? (
        <SizedImg src={place.photo} size="thumb" alt="" loading="lazy" className="h-full w-full object-cover" />
      ) : (
        <span className="text-muted-foreground flex h-full w-full items-center justify-center text-base font-semibold">
          {(place.name ?? "M").trim().charAt(0).toUpperCase()}
        </span>
      )}
    </span>
  );
}
