"use client";

import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { ChevronLeft } from "lucide-react";
import {
  readyClock,
  VouchersPane,
  type OffersTab,
  type PlaceActions,
} from "@mesita/place-profile";
import { useHydrated } from "@/components/consumer/console-layout";
import { usePlaceVouchers } from "@/components/consumer/member-place-actions";
import { money } from "@/lib/api/wallet";
import {
  placePath,
  payCodePath,
  walletPlacePath,
} from "@/lib/consumer-route-contract";
import { goBack, navigateTo, replaceAddress } from "@/lib/navigate";
import { useKeptScroll } from "@/lib/use-kept-scroll";
import { useConsumerProfile } from "@/lib/use-consumer-profile";
import { instagramVipLine } from "@/lib/vip";
import type { PlaceDetail } from "@/lib/place-detail";

/** The guest's credit here (MESITA-4224): spendable now, and the pending
 *  part with the time the next of it lands (MESITA-4714: "+$X lands at
 *  <time>"). The server's cents, formatted, never added. Null when no
 *  balance was read (signed out). `clock` is false in the server's HTML and
 *  while hydrating (MESITA-4805): the server would write the time in its own
 *  timezone and React refuses the mismatch (error 418). */
function creditHere(place: PlaceDetail, clock: boolean): { label: string; ready: string; pending: string | null } | null {
  const balance = place.money?.balance;
  if (!balance) return null;
  const currency = place.money?.currency ?? "mxn";
  const ready = money(balance.spendable_cents, currency);
  const at = clock && balance.next_ready_at ? readyClock(balance.next_ready_at) : "";
  const waiting = balance.pending_cents > 0 ? `+${money(balance.pending_cents, currency)}` : null;
  // Shown "+$X pending" inline after the balance (MESITA-5144, D4); spoken
  // with its time.
  const pending = waiting ? `${waiting} pending` : null;
  const spoken = waiting ? `${waiting} ${at ? `lands at ${at}` : "lands soon"}` : null;
  return { label: `Credits ${ready}${spoken ? `. ${spoken}` : ""}`, ready, pending };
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

/** THE TAB IS IN THE ADDRESS (MESITA-4710): `?rewards=` names it, so a
 *  reload or Back from Pay Bill returns to the same tab. `prepayment` and
 *  `special` (the carousel's and the Wallet's links) open Prepay, `cashback`
 *  Pay; anything else (an old `post` or `earned` link: Post is gone,
 *  MESITA-5134), or none, Prepay. An asked voucher opens Prepay
 *  whatever this says (the pane decides that). */
function tabOf(rewards: string | null): OffersTab {
  if (rewards === "cashback") return "pay";
  return "prepay";
}

/** The `?rewards=` value a tab writes back. */
const REWARDS_PARAM: Record<OffersTab, string> = { prepay: "prepayment", pay: "cashback" };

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
  const profileRead = useConsumerProfile();
  const profile = profileRead.data;
  const fromWallet = useSyncExternalStore(noopSubscribe, readFromWallet, () => false);
  const fromPay = useSyncExternalStore(noopSubscribe, readFromPay, () => false);
  // READ ONCE, AT MOUNT (MESITA-4710): the tab and the asked voucher
  // (`?pick=`, an old ticket link, MESITA-4647; `?voucher=`, the Add a card
  // round trip, MESITA-4230). `pick` stays a constant, so dropping it from
  // the address never empties an untouched basket.
  const params = useSearchParams();
  const [initialTab] = useState<OffersTab>(() => tabOf(params?.get("rewards") ?? null));
  const [pick] = useState<string | null>(() => params?.get("pick") ?? params?.get("voucher") ?? null);
  // A switch rewrites `?rewards=` in place (no push, no server round trip),
  // keeps `from=` and drops `pick=`/`voucher=`.
  const onTabChange = useCallback((t: OffersTab) => {
    const q = new URLSearchParams(window.location.search);
    q.set("rewards", REWARDS_PARAM[t]);
    q.delete("pick");
    q.delete("voucher");
    replaceAddress(`${window.location.pathname}?${q.toString()}`);
  }, []);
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
    if (fromPay) goBack(router, payCodePath(fetched.id));
    else if (fromWallet) goBack(router, walletPlacePath(fetched.id));
    else navigateTo(router, walletPlacePath(fetched.id), { replace: true, motion: "push" });
  }, [router, fromPay, fromWallet, fetched.id]);
  const { load, loadCards } = vouchers;
  useEffect(() => {
    void load();
    void loadCards();
  }, [load, loadCards]);

  const back = useCallback(
    () => goBack(router, fromPay ? payCodePath(fetched.id) : fromWallet ? walletPlacePath(fetched.id) : placePath(fetched.id)),
    [router, fromPay, fromWallet, fetched.id],
  );
  const place: PlaceDetail = vouchers.money ? { ...fetched, money: vouchers.money } : fetched;
  const credit = creditHere(place, useHydrated());

  const actions: PlaceActions = {
    // MESITA-4699: Checkout's purple Pay Bill (MESITA-4710), a push to this
    // place's bill; Back returns here.
    onPay: () => navigateTo(router, payCodePath(fetched.id), { motion: "drill" }),
    onBuyVoucher: vouchers.buy,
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
    // The guest's facts for VIP's locked line (MESITA-4640).
    ...(profile
      ? {
        guest: {
          instagramLinked: Boolean(profile.instagram_handle),
          guestClass: profile.guest_class === "vip" ? "vip" : "regular",
          vipNote: instagramVipLine(profile),
          // MESITA-4662: the emulated count when the emulator is on (test mode).
          instagramFollowers:
            (profile.emulator_available ? profile.instagram_followers_emulated : null) ??
            profile.instagram_followers_count ??
            null,
        },
      }
      : {}),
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
          (PlaceActionRow) in black: Back, the place's photo, its name over
          the guest's credits here, and "Offers" at the right where the row's
          chevron sits, so the page says what it is. It replaces the white
          name bar (MESITA-4224, 4881) and the black Credits card under it
          (MESITA-4725, 4727, 4895). Signed out there is no balance (D6): the
          name alone, centred in the box. The amount only, no link
          (MESITA-4633): Offers never opens the Loyalty Card. 16px in, 12px
          to the tabs, as between the tabs and the list. */}
      <header className="bg-card z-20 flex shrink-0 flex-col px-4 pt-3">
        <div
          className="bg-foreground text-paper flex min-h-16 shrink-0 items-center gap-2 rounded-2xl py-2 pr-4 pl-1"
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
            // eslint-disable-next-line @next/next/no-img-element
            <img src={place.profilePhoto} alt="" className="bg-paper/10 h-8 w-12 shrink-0 rounded-md object-cover max-[359px]:hidden" />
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
                <span className="shrink-0">{credit.ready}</span>
                {credit.pending ? (
                  <span className="text-paper/70 min-w-0 truncate text-xs" data-offers-pending>
                    · {credit.pending}
                  </span>
                ) : null}
              </span>
            ) : null}
          </div>
          {/* A WHITE PILL (MESITA-5144, D2): the page reads as Offers at a
              glance, where the Wallet row's chevron sat. */}
          <span className="type-eyebrow bg-paper text-foreground shrink-0 rounded-full px-2.5 py-1">Offers</span>
        </div>
      </header>
      {/* ALL WHITE (Pato, 2026-11-23, MESITA-4727: "I DON'T WANT GRAY
          BACKGROUNDS"): the grey page of MESITA-4196 is gone. */}
      <div
        ref={keep}
        className="scrollbar-thin-dark bg-card flex min-h-0 flex-1 flex-col overflow-y-auto px-4 pt-3"
      >
        <div className="flex flex-1 shrink-0 flex-col">
          <VouchersPane
            place={place}
            actions={actions}
            pick={pick}
            initialTab={initialTab}
            onTabChange={onTabChange}
          />
        </div>
      </div>
      {/* The pay-with-a-card sheet the vouchers hook owns (MESITA-3552). */}
      {vouchers.sheet}
    </div>
  );
}
