"use client";

import { KeptScroll } from "@/components/consumer/nav/KeptScroll";
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useState, type ReactNode } from "react";
import { ChevronRight, X } from "lucide-react";
import { money } from "@/lib/api/wallet";
import { cn } from "@/lib/utils";
import { href as hrefTo } from "@/lib/routes/href";
import { hasInAppBack, lastMoveWasTraverse, navigateTo, noteTraverse, replaceAddress } from "@/lib/navigate";
import { LocalSheet } from "@/components/consumer/overlay/LocalOverlay";
import { PlacePhoto } from "./pay-common";
import { roundLocation, usePayLocation, type Loc } from "./pay-location";
import { useActiveLocation } from "@/lib/active-location";
import { useUserLocation } from "@/lib/use-user-location";
import { useOpenBill } from "./use-open-bill";
import { billCanCancel, pendingTicketLine, ticketClock, type GuestBill } from "@/lib/api/pay-bill";
import { PayHeader } from "./PayHeader";
import { PayFrameLoading } from "./PayFrameLoading";
import { TILES } from "./PayTiles";
import { Tile } from "./PayTile";
import { PlaceList, prepayPath } from "./PayPick";
import { TicketsShortcut } from "./TicketsShortcut";
import { type PayModal, payModalPath, readPayModal, SECTION_CARD, SECTION_ROWS, SECTION_TITLE } from "./pay-sections";
import { Screen } from "@/components/consumer/nav/Screen";
import { PushLink } from "@/components/consumer/nav/PushLink";
import { GiftClaimSheet } from "@/components/consumer/wallet/SendCredit";
import { WalletSection } from "@/components/consumer/wallet/WalletSection";
import { useWallet } from "@/components/consumer/wallet/use-wallet";
import { PayMethodCard } from "./PayMethodCard";
import { useLocale, useT } from "@/i18n/useT";

// THE WALLET, /pay (Pato, 2026-11-24, MESITA-4846, /plan-design-review: "Build
// A, full page"):
//
//   Mesita ................................ [Tickets]
//   Pending Tickets                  only with an open bill (MESITA-4625)
//   [(%) Offers ] [(▦) Pay Bill ]    half each, 96px; each opens its modal
//   Payment method   [Visa •••• 4242 ›]   one row (MESITA-6212)
//   Credits                           the Loyalty Cards, to the bar,
//   [ row ] [ row ] [+ Add ]          scrolling inside
//
// THE REDESIGN (Pato, 2026-12-06, MESITA-6212: "redesign pay page and all
// that shit" / "Add payment method here"): the two square tiles became one
// row of wide buttons, the payment method got its own card, and Credits is
// a white card with its title like Pending Tickets; a black frame before.
//
// ONE MODAL, TWO DOORS (Pato, 2026-11-29, MESITA-5197: "Prepay and Pay must
// be the same page, entered from two different buttons"): both tiles open
// the same search and list of places; a place's green boxes open its Offers,
// its blue box the QR (/pay/code) for that place. Pay Bill went straight to
// the QR under MESITA-5194. With an open bill, Pay Bill opens that bill (one
// at a time, MESITA-3772). The page paints whole: it stays the loading frame until every
// read answered (MESITA-4586).

export function PayPage({
  giftToken = null,
}: {
  /** /wallet/gift/<token>: a friend's credit link opens over Credits. */
  giftToken?: string | null;
} = {}) {
  const t = useT();
  const router = useRouter();
  const modal = readPayModal(useSearchParams().get("tab"));
  // The last tile opened: the list keeps its title and order while it slides away.
  const [door, setDoor] = useState<PayModal>("pay");
  if (modal && modal !== door) setDoor(modal);
  const openQr = () => navigateTo(router, hrefTo("payCode"), { motion: "drill" });
  const openModal = (m: PayModal) => {
    if (openNow() === m) return;
    noteTraverse(false);
    window.history.pushState(null, "", payModalPath(m));
  };
  // ✕ is Back; a modal opened cold (an old address) has only the Wallet under it.
  const closeModal = () => {
    if (openNow() === null) return;
    if (hasInAppBack()) router.back();
    else replaceAddress(hrefTo("pay"));
  };
  // THE PICK TAKES THE LIST'S PLACE (Pato, 2026-11-24, MESITA-4896: "if i press
  // x, redirect to main pay page, not to the second page"): ✕, Back and Done
  // from the QR or the offers land here with no list open.
  const pick = (href: string) => navigateTo(router, href, { replace: true, motion: "push" });
  const { loc: phone, askLocation, notNow } = usePayLocation({ prime: true });
  // HOME'S LOCATION, THE SAME BOX (Pato, 2026-11-24, MESITA-4908): a saved
  // location chosen in it, or the phone's fix, sorts both lists.
  const chosen = useActiveLocation();
  const fix = useUserLocation();
  const point = chosen ?? fix;
  const loc: Loc = point ? { state: "on", at: roundLocation(point) } : phone;
  // The places are read by the list itself, one batch at a time and only
  // while it is open (MESITA-5312); the page under it reads none.
  // The guest's one open bill (MESITA-4823); undefined while it is read.
  // Its countdown runs on the server's clock (MESITA-6053).
  const { bill, skew } = useOpenBill();

  // ONE WALLET READ for Credits and the Payment method card (MESITA-6212).
  const walletState = useWallet({ withCards: true });
  const [walletReady, setWalletReady] = useState(false);
  const onWalletReady = useCallback(() => setWalletReady(true), []);
  const allReady = walletReady && bill !== undefined;
  const [shown, setShown] = useState(false);
  if (allReady && !shown) setShown(true);
  // A friend's credit link (MESITA-3292, /wallet/gift/<token>) is its own
  // screen; closing it leaves for the Wallet's address.
  const [gift, setGift] = useState(giftToken);
  const closeGift = useCallback(() => {
    setGift(null);
    navigateTo(router, hrefTo("pay"), { replace: true });
  }, [router]);

  const list = {
    loc,
    onUseLocation: askLocation,
    onNotNow: notNow,
  };

  if (gift) {
    return (
      <Screen title={t("pay.send.creditFromFriend")} paper scrolls>
        <GiftClaimSheet token={gift} onClose={closeGift} onClaimed={closeGift} />
      </Screen>
    );
  }

  return (
    <>
      {shown ? null : <PayFrameLoading />}
      {/* GREY GROUND, WHITE CARDS (Pato, 2026-12-06, MESITA-6257: "make body
          background color gray … payment box must be white. loyalty card
          must be white"): the page sits on --page grey; the header band, the
          Payment method and Credits cards stay white, the tiles their colour. */}
      <div className={cn("bg-background flex h-full min-h-0 flex-col px-2", !shown && "hidden")}>
        <PayHeader title="Mesita" action={<TicketsShortcut />} />
        {bill ? (
          <section className={cn(SECTION_CARD, "shrink-0")} aria-label="Pending Tickets" data-pay-pending>
            <h2 className={SECTION_TITLE}>Pending Tickets</h2>
            <div className={SECTION_ROWS}>
              <OpenBillPanel bill={bill} skew={skew} />
            </div>
          </section>
        ) : null}
        <div className="mt-2 grid shrink-0 grid-cols-2 gap-2" data-pay-tiles>
          <Tile id="prepay" onClick={() => openModal("prepay")} />
          <Tile id="pay" onClick={bill ? openQr : () => openModal("pay")} />
        </div>
        <PayMethodCard wallet={walletState.wallet} failed={walletState.failed} />
        {/* CREDITS, A WHITE CARD WITH ITS TITLE (MESITA-6212), like Pending
            Tickets and Payment method; it takes the rest of the screen and
            scrolls inside. */}
        <section className={cn(SECTION_CARD, "mb-2 flex min-h-0 flex-1 flex-col")} aria-labelledby="pay-credits" data-pay-credits>
          <h2 id="pay-credits" className={cn(SECTION_TITLE, "shrink-0")}>
            Loyalty Cards
          </h2>
          <KeptScroll className="scrollbar-thin-dark min-h-0 flex-1 overflow-y-auto overscroll-contain">
            <WalletSection onReady={onWalletReady} state={walletState} />
          </KeptScroll>
        </section>
      </div>
      <PlaceModal open={modal !== null} door={door} onClose={closeModal}>
        <PlaceList {...list} door={door} open={modal !== null} onPick={(id, voucher) => pick(prepayPath(id, voucher))} onPay={(id) => pick(hrefTo("payCode", { from: id }))} />
      </PlaceModal>
    </>
  );
}

/** The modal the address names right now. */
function openNow(): PayModal | null {
  return readPayModal(new URLSearchParams(window.location.search).get("tab"));
}

function focusTitle(el: HTMLElement | null) {
  el?.focus({ preventScroll: true });
}

/** A FULL-PAGE MODAL (Pato, 2026-11-24, MESITA-4846): from the bottom over the
 *  whole app, its title and ✕ alone (Pato, MESITA-4929: "header must be only
 *  header"; ✕ left and Home's location box right under MESITA-4908), then
 *  PlaceList: the search, then the places (MESITA-4969: Home's location
 *  sorts them; this modal has no location control). A reload on it
 *  shows it at once. */
function PlaceModal({
  open,
  door,
  onClose,
  children,
}: {
  open: boolean;
  door: PayModal;
  onClose: () => void;
  children: ReactNode;
}) {
  const [back] = useState(() => open && lastMoveWasTraverse());
  // THE TITLE IS THE TILE'S (Pato, 2026-11-29, MESITA-5207): "Prepay
  // Credits" or "Pay Bill"; one "Prepay or Pay" under MESITA-5197.
  const { word } = TILES[door];
  return (
    <LocalSheet open={open} onClose={onClose} ariaLabel={word} startShown={back}>
      <div className="border-border bg-card text-foreground shrink-0 border-b pt-[env(safe-area-inset-top)]" data-pay-modal>
        <div className="flex h-14 items-center gap-1 pr-1.5 pl-4">
          {/* Focus lands on the title, so no ring is drawn on ✕ at opening. */}
          <h2 ref={focusTitle} tabIndex={-1} className="min-w-0 flex-1 truncate text-xl font-semibold outline-none">
            {word}
          </h2>
          <button type="button" onClick={onClose} aria-label="Close" className="hover:bg-muted flex h-11 w-11 shrink-0 items-center justify-center rounded-xl transition">
            <X className="h-6 w-6" strokeWidth={2.25} aria-hidden />
          </button>
        </div>
      </div>
      {children}
    </LocalSheet>
  );
}

/** The open bill on /pay (MESITA-4086, MESITA-4823): one row of Pending
 *  Tickets: the place, what it waits for (the banner's line, MESITA-6053)
 *  with the time left, the amount. The time left is the QR screen's: the
 *  ticket's deadline_at on the server's clock, drawn only once a read gave
 *  that clock and only while the ticket can still be cancelled (confirming
 *  has none). */
function OpenBillPanel({ bill, skew }: { bill: GuestBill; skew: number | null }) {
  const t = useT();
  const locale = useLocale();
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);
  const clock = billCanCancel(bill) && skew !== null ? ticketClock(bill.deadline_at ?? bill.expires_at, skew, now, bill.state, locale) : null;
  const what = pendingTicketLine(bill.state, locale);
  const line = clock ? `${what} · ${clock.text}` : what;
  const amount = bill.quote ? bill.quote.outside_cents : (bill.bill_cents ?? 0) + bill.tip_cents;
  return (
    <PushLink href={hrefTo("payCode")} className={PENDING_ROW} data-pay-open-bill>
      <PlacePhoto place={{ photo: bill.place.photo_url, name: bill.place.name }} className="h-8 w-8" />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-base font-semibold">{bill.place.name ?? t("pay.pending.yourBill")}</span>
        <span className={PENDING_LINE} role="timer" aria-live="off" data-pay-open-bill-timer>
          {line}
        </span>
      </span>
      <span className="shrink-0 text-base font-semibold tabular-nums">{money(amount, bill.currency)}</span>
      <ChevronRight className="text-muted-foreground h-5 w-5 shrink-0" strokeWidth={2.25} aria-hidden />
    </PushLink>
  );
}

/** A Pending Tickets row and its one grey line (MESITA-4632): white, like
 *  the Loyalty Card rows under it; the line never wraps. */
const PENDING_ROW =
  "hover:bg-muted/40 flex min-h-14 w-full items-center gap-3 px-3 py-2.5 text-left transition";
const PENDING_LINE = "text-muted-foreground block truncate text-sm tabular-nums";
