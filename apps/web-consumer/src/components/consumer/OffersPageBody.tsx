"use client";

import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { ChevronLeft } from "lucide-react";
import {
  readyClock,
  SizedImg,
  VouchersPane,
  type PlaceActions,
  type VoucherBasketItem,
  type VoucherBuyOutcome,
} from "@mesita/place-profile";
import { useHydrated } from "@/components/consumer/console-layout";
import { GuestHintWarningDialog } from "@/components/consumer/GuestHintWarningDialog";
import { usePlaceVouchers } from "@/components/consumer/member-place-actions";
import { money } from "@/lib/api/wallet";
import { href } from "@/lib/routes/href";
import { goBack, navigateTo } from "@/lib/navigate";
import { useKeptScroll } from "@/lib/use-kept-scroll";
import { useConsumerProfile } from "@/lib/use-consumer-profile";
import { createBuyHold, guestHintMismatches } from "@/lib/guest-hint";
import type { PlaceDetail } from "@/lib/place-detail";
import { say } from "@/i18n/say";
import { useLocale } from "@/i18n/useT";

/** The guest's credit here (MESITA-4224): spendable now, and the pending
 *  part with the time the next of it lands (MESITA-4714: "+$X lands at
 *  <time>"). The server's cents, formatted, never added. Null when no
 *  balance was read (signed out). `clock` is false in the server's HTML and
 *  while hydrating (MESITA-4805): the server would write the time in its own
 *  timezone and React refuses the mismatch (error 418). */
function creditHere(place: PlaceDetail, clock: boolean, lng: string): { label: string; yours: string; ready: string; pending: string | null } | null {
  const balance = place.money?.balance;
  if (!balance) return null;
  const currency = place.money?.currency ?? "mxn";
  const ready = money(balance.spendable_cents, currency);
  const at = clock && balance.next_ready_at ? readyClock(balance.next_ready_at, undefined, lng) : "";
  const waiting = balance.pending_cents > 0 ? `+${money(balance.pending_cents, currency)}` : null;
  // Shown "+$X pending" inline after the balance (MESITA-5144, D4); spoken
  // with its time. Both in the guest's language (MESITA-5954).
  const pending = waiting ? say("pay.offersCredit.pending", { amount: waiting }, lng) : null;
  const spoken = waiting
    ? at
      ? say("pay.offersCredit.landsAt", { amount: waiting, time: at }, lng)
      : say("pay.offersCredit.landsSoon", { amount: waiting }, lng)
    : null;
  // LABELLED (Pato, 2026-12-06, MESITA-6219, D4): "Your credit MX$260", so
  // the amount can't be read as a price or the place's stock.
  const yours = say("pay.offersCredit.yours", {}, lng);
  return { label: `${yours} ${ready}${spoken ? `. ${spoken}` : ""}`, yours, ready, pending };
}

function noopSubscribe() {
  return () => {};
}

/** `from=wallet` (MESITA-3883, MESITA-4601): Offers was opened by a wallet
 *  screen that wants the guest back (a Loyalty Card's Offers tile, Send
 *  Gift's Buy Credits). A paid offer pops to that screen instead of
 *  replacing Offers with the card, and a cold-open Back falls to the card.
 *  No forward control reads it. */
function readFromWallet(): boolean {
  return new URLSearchParams(window.location.search).get("from") === "wallet";
}

/** Opened from Pay Bill's prepay offer (MESITA-4599): paid or Back, the bill. */
function readFromPay(): boolean {
  return new URLSearchParams(window.location.search).get("from") === "pay";
}

// THE OFFERS PAGE (MESITA-4379, Pato: "when i click to see a profile, why the
// fuck are you showing me that … why it needs to pass across that page"):
// Offers was a full-screen sheet over the place profile at
// /place/<id>?rewards=…, so every Offers tap loaded the profile first and
// slid the sheet in over it. Now it is the place's own page, like Reserve:
// it slides in over whatever it was opened from, and Back uncovers that
// screen. The reads are the place's vouchers and the guest's saved cards
// (usePlaceVouchers), the same a voucher's ticket uses.
export function OffersPageBody({ place: fetched }: { place: PlaceDetail }) {
  const router = useRouter();
  const locale = useLocale();
  const profileRead = useConsumerProfile();
  const profile = profileRead.data;
  const fromWallet = useSyncExternalStore(noopSubscribe, readFromWallet, () => false);
  const fromPay = useSyncExternalStore(noopSubscribe, readFromPay, () => false);
  // READ ONCE, AT MOUNT (MESITA-4710): the asked voucher
  // (`?pick=`, an old ticket link, MESITA-4647; `?voucher=`, the Add a card
  // round trip, MESITA-4230). `pick` stays a constant, so dropping it from
  // the address never empties an untouched basket.
  const params = useSearchParams();
  const [pick] = useState<string | null>(() => params?.get("pick") ?? params?.get("voucher") ?? null);
  // `?appGuest=`, the phone's signed-in guest (MESITA-5113), read once the
  // same way: a reload never retriggers the warning mid-basket.
  const [appGuestHint] = useState<string | null>(() => params?.get("appGuest") ?? null);
  const [pendingBuy, setPendingBuy] = useState<{ items: VoucherBasketItem[]; cardId: string | null } | null>(null);
  // The held charge's promise (MESITA-6058): open while the warning asks.
  const [held] = useState(() => createBuyHold<VoucherBuyOutcome>("failed"));
  const keep = useKeptScroll<HTMLDivElement>();

  // A PAID VOUCHER ENDS ON THE LOYALTY CARD (Pato, MESITA-4055: "don't
  // redirect to prepay, maybe redirect to wallet … and don't leave that
  // open"). Asked from the card, Back returns to it; otherwise the card
  // replaces this page, so Back from it never reopens Offers.
  // THE SHOP (MESITA-4647): the basket is bought here, and its receipt's
  // Done returns where Offers was opened from: from=pay the bill, from=wallet
  // the Loyalty Card; otherwise the Loyalty Card replaces Offers.
  const vouchers = usePlaceVouchers(fetched.id);
  const finish = useCallback(() => {
    if (fromPay) goBack(router, href("payCode", { from: fetched.id }));
    else if (fromWallet) goBack(router, href("walletPlace", { placeId: fetched.id }));
    else navigateTo(router, href("walletPlace", { placeId: fetched.id }), { replace: true, motion: "push" });
  }, [router, fromPay, fromWallet, fetched.id]);
  const { load, loadCards } = vouchers;
  useEffect(() => {
    void load();
    void loadCards();
  }, [load, loadCards]);

  const back = useCallback(
    () => goBack(router, fromPay ? href("payCode", { from: fetched.id }) : fromWallet ? href("walletPlace", { placeId: fetched.id }) : href("place", { id: fetched.id })),
    [router, fromPay, fromWallet, fetched.id],
  );
  const place: PlaceDetail = vouchers.money ? { ...fetched, money: vouchers.money } : fetched;
  const credit = creditHere(place, useHydrated(), locale);

  // THE GUEST-HINT WARNING (MESITA-5113): a charge this signed-in guest
  // differs from the phone's holds here first, asking Continue or Cancel,
  // instead of silently charging this web account.
  // THE PANE WAITS FOR THE ANSWER (MESITA-6058): the pane gets a promise
  // held open until the dialog answers. Continue runs the purchase and
  // answers it with that outcome, so Pay stays busy through the charge and
  // the receipt shows; Cancel, or leaving the page, answers "failed".
  const { buy } = vouchers;
  const handleBuyVoucher = useCallback(
    async (items: VoucherBasketItem[], cardId: string | null): Promise<VoucherBuyOutcome> => {
      if (guestHintMismatches(profile?.id ?? null, appGuestHint)) {
        setPendingBuy({ items, cardId });
        return held.hold();
      }
      return buy(items, cardId);
    },
    [buy, held, profile?.id, appGuestHint],
  );
  useEffect(() => () => held.cancel(), [held]);

  const actions: PlaceActions = {
    // MESITA-4699: Checkout's purple Pay Bill (MESITA-4710), a push to this
    // place's bill; Back returns here.
    onPay: () => navigateTo(router, href("payCode", { from: fetched.id }), { motion: "drill" }),
    onBuyVoucher: handleBuyVoucher,
    onOfferOpened: vouchers.opened,
    onOffersDone: finish,
    buyingVoucher: vouchers.buying,
    // The checkout in the page (MESITA-4065): the saved cards and their pick.
    ...(vouchers.payCards ? { payCards: vouchers.payCards } : {}),
    payCardId: vouchers.payCardId,
    onSelectPayCard: vouchers.selectCard,
    onAddPayCard: () => vouchers.addCard(),
    onRetryPayCards: () => void vouchers.loadCards(),
    onLoadVouchers: vouchers.load,
    vouchersLoading: vouchers.loading,
    // MESITA-5785: the grey Welcome row that names what is missing opens
    // Me › Welcome; Back returns here and the offer is read again on mount.
  };

  return (
    <div className="bg-card flex h-full min-h-0 flex-1 flex-col" data-offers-route>
      {/* ONE LINE (Pato, 2026-11-17, MESITA-4224: "the header must only have
          one line ... the place name and profile picture"), then the black
          Balance card in the same white block (MESITA-4727). TALLER, A LINE
          UNDER IT (Pato, 2026-11-24, MESITA-4881): the name row and its hairline
          part the header from the page, signed in or out. */}
      {/* ONE BLACK HEADER (Pato, 2026-11-28, MESITA-5134: "to save space
          balance and header must be the same. like make a black header and
          there mention the amount … without the gift button there, just to
          return and keep everything super clean"). The Wallet's place row
          (pay/PlaceActionRow, not the Search result row) in black: Back, the place's photo, its name over
          the guest's credits here, and "Offers" at the right where the row's
          chevron sits, so the page says what it is. It replaces the white
          name bar (MESITA-4224, 4881) and the black Credits card under it
          (MESITA-4725, 4727, 4895). Signed out there is no balance (D6): the
          name alone, centred in the box. The amount only, no link
          (MESITA-4633): Offers never opens the Loyalty Card.
          A REAL HEADER, THE FULL WIDTH (Pato, 2026-11-29, MESITA-5169: "the
          header must actually be a header, 100% wide"): no inset, no
          corners; the list starts 12px under it. */}
      <header className="z-20 flex shrink-0 flex-col">
        <div
          className="bg-foreground text-paper flex min-h-16 shrink-0 items-center gap-2 py-2 pr-4 pl-1"
          data-offers-header
        >
          <button
            type="button"
            aria-label="Back"
            onClick={back}
            className="hover:bg-paper/10 focus-visible:ring-paper flex h-11 w-11 shrink-0 items-center justify-center rounded-full transition focus-visible:ring-2 focus-visible:outline-none"
          >
            <ChevronLeft className="h-6 w-6" strokeWidth={2.25} />
          </button>
          {place.profilePhoto ? (
            <SizedImg src={place.profilePhoto} size="thumb" alt="" className="bg-paper/10 h-8 w-12 shrink-0 rounded-md object-cover max-[359px]:hidden" />
          ) : null}
          <div
            className="min-w-0 flex-1"
            {...(credit ? { role: "group", "aria-label": `${place.name}. ${credit.label}`, "data-offers-balance": true } : {})}
          >
            {/* Heard as "Offers at <place>" (MESITA-5144, D3). */}
            <h1 className="truncate text-base leading-tight font-semibold">
              <span className="sr-only">Offers at </span>
              {place.name}
            </h1>
            {/* TWO LINES, ALWAYS (MESITA-5144, D4): pending sits after the
                balance, "$X · +$Y pending" at 70%, and truncates first. */}
            {credit ? (
              <span className="flex min-w-0 items-baseline gap-1 text-base leading-tight font-semibold tabular-nums">
                <span className="text-paper/70 shrink-0 font-normal">{credit.yours}</span>
                <span className="shrink-0">{credit.ready}</span>
                {credit.pending ? (
                  <span className="text-paper/70 min-w-0 truncate text-xs" data-offers-pending>
                    · {credit.pending}
                  </span>
                ) : null}
              </span>
            ) : null}
          </div>
          {/* PLAIN WORDS, NO PILL (Pato, 2026-12-06, MESITA-6219, D4): the
              white pill of MESITA-5144 read as a button; the page still says
              what it is at a glance. */}
          <span className="text-paper/70 shrink-0 text-base font-semibold" aria-hidden>
            Offers
          </span>
        </div>
      </header>
      {/* A GREY GROUND UNDER WHITE OFFER CARDS (Pato, 2026-11-30, MESITA-5254:
          "better design ... don't just divide by lines"), the Buy Credits
          and Pay Bill lists' ground (MESITA-5249). All white under
          MESITA-4727 ("I DON'T WANT GRAY BACKGROUNDS"), grey under MESITA-4196. */}
      <div
        ref={keep}
        className="scrollbar-thin-dark bg-muted flex min-h-0 flex-1 flex-col overflow-y-auto px-4 pt-3"
      >
        <div className="flex flex-1 shrink-0 flex-col">
          <VouchersPane
            place={place}
            actions={actions}
            pick={pick}
          />
        </div>
      </div>
      {/* The pay-with-a-card sheet the vouchers hook owns (MESITA-3552). */}
      <GuestHintWarningDialog
        open={pendingBuy !== null}
        onCancel={() => {
          setPendingBuy(null);
          held.cancel();
        }}
        onConfirm={() => {
          const asked = pendingBuy;
          setPendingBuy(null);
          if (asked) held.confirm(() => buy(asked.items, asked.cardId));
          else held.cancel();
        }}
      />
    </div>
  );
}
