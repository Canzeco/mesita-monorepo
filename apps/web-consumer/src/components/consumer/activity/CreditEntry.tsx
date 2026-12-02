"use client";

// ONE CREDIT MOVEMENT, ONE PAGE: /me/tickets/credit/<placeId>/<kind>.<ms>
// (MESITA-3782, Tickets 4/10 MESITA-4004). A Vouchers, Gifts or Refunds row
// opens it, built from TicketParts like the Visit page. In boxes since
// MESITA-4118 (the Gift ticket's shape): a centred top box, then each
// section its own panel:
//
//   TicketHero       photo + badge, "+$500.00MX", its state (Available,
//                    Pending · available <date>, Refunded <date>), the place,
//                    when, the Test chip
//   Your credit      Bought · Bonus · Extra credit · Total credit (a gift or a
//                    refund: its Type)
//   Refund           the Refund ticket, when this purchase was refunded
//   At <place>       Available · Pending · You can spend now
//   Purchase         the purchase number with copy
//   Pay here (filled, when spendable) · Open the Loyalty Card (outline)
//   Gift credit      a quiet text link, when sending is allowed
//
// A gift received (MESITA-4006, Tickets 6/10) is shorter: the header reads
// Received (green) or "Pending · Available on <date>" (ink), one line "A
// friend sent you credit at <place>." (the wallet read carries no sender), the
// place's balance, and Pay here (filled) alone.
//
// A gift line forwards to its gift's own page (MESITA-4066): the read now
// carries each gift line's gift_id, and a gift_out / gift_in / gift_back
// whose gift is in the wallet's `gifts` replaces this page with
// /me/tickets/gift/<giftId> (lib/gift-ticket.ts giftOfEntry). Until then a
// sent gift's take-back was paired to a send by amount and order, which could
// swap two same-amount gifts; that pairing is gone. A gift line with no gift
// in the read (past its cap, or an older server) keeps the short page below:
// the header, one line, the place's balance, Open the Loyalty Card.
//
// A Refund page (MESITA-4011, Tickets 10/10): the top box with the amount and
// no sign, Refunded, "Refunded to the card you paid with.", a Timeline box
// (Bought, Refunded), the Refund box (credit taken back when any, the original
// purchase as a link only when its purchase_id finds it, the purchase number
// with copy) and Open the Loyalty Card (outline) alone. Found by purchase_id.
//
// A refunded purchase reads Refunded <date> and links to its Refund ticket by
// purchase_id; the purchase number has a copy button. It reads the wallet
// Tickets already holds (the same cached read); an entry it cannot find any
// more says so and goes back to Tickets.

import { creditEntryTitle } from "@/lib/credit-entry-title";
import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { BadgeDollarSign, Clock3, Copy, Gift } from "lucide-react";
import { readyIn, VoucherSteps } from "./VoucherSteps";
import { clockTime } from "@mesita/place-profile/lib/money";
import { placeClock } from "@mesita/place-profile/lib/offers";
import { useT } from "@/i18n/useT";
import { MeScreen } from "@/components/consumer/me/MeScreen";
import { EmptyState } from "@/components/shared/EmptyState";
import type { TicketRowKind } from "./ActivityRow";
import {
  PlaceMark,
  TicketActions,
  TicketHero,
  TicketLine,
  TicketPage,
  TicketPanel,
  TicketSkeleton,
  TimelinePanel,
  type TicketTone,
} from "./TicketParts";
import { ticketsHref } from "@/lib/ticket-kinds";
import {
  apiGetWallet,
  entryDate,
  entryLabel,
  money,
  WALLET_CACHE_KEY,
  type Wallet,
  type WalletEntry,
} from "@/lib/api/wallet";
import { href, creditEntryHref } from "@/lib/routes/href";
import { backToCard } from "@/lib/ticket-rows";
import { giftOfEntry } from "@/lib/gift-ticket";
import { useLazyBrowserSupabase } from "@/lib/supabase/browser";
import { toast } from "@/lib/toast";
import { useCachedQuery } from "@/lib/use-cached-query";

// The date is already here: clockTime against its own day is the time alone.
const when = (iso: string) =>
  `${new Date(iso).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" })} · ${clockTime(iso, new Date(iso))}`;

const BOUGHT = new Set(["prepay", "voucher"]);

/** The page's entry: by kind and instant; when several share them (a
 *  purchase's reversals), the largest amount (MESITA-4004). */
function findEntry(wallet: Wallet, placeId: string, entryKey: string) {
  const b = wallet.balances.find((x) => x.place_id === placeId);
  const [kind, ms] = entryKey.split(".");
  const e = b?.entries
    .filter((x) => x.kind === kind && String(Date.parse(x.at)) === ms)
    .sort((x, y) => Math.abs(y.amount_cents) - Math.abs(x.amount_cents))[0];
  return { b, e };
}

/** The header's kind badge for an entry. */
function badgeOf(e: WalletEntry): TicketRowKind {
  switch (e.kind) {
    case "bonus":
    case "gift_in":
    case "gift_out":
    case "gift_back":
      return e.kind;
    case "reversal":
    case "refund":
      return "refund";
    default:
      return "voucher";
  }
}

/** The state word and its tone. A purchase with a refund on it reads
 *  Refunded <date>, never as money on its way (MESITA-3753). */
function stateOf(e: WalletEntry, refund: WalletEntry | undefined, bonus?: WalletEntry): [string, TicketTone] {
  if (e.kind === "reversal") return [`Refunded ${entryDate(e.at)}`, "grey"];
  if (refund) return [`Refunded ${entryDate(refund.at)}`, "grey"];
  if (e.kind === "gift_out") return [e.pending ? "Sent · pending" : "Sent", e.pending ? "amber" : "green"];
  if (e.kind === "gift_back") return ["Back in your balance", "green"];
  if (e.kind === "gift_in")
    return e.pending
      ? [e.available_at ? `Pending · Available on ${entryDate(e.available_at)}` : "Pending", e.available_at ? "blue" : "amber"]
      : ["Received", "green"];
  // THE ROW'S WORDS (tickets audit #3, MESITA-5314): a voucher's page wears
  // the status its Tickets row wears (ticket-rows.ts): Pending while the card
  // goes through, Bonus pending while its bonus lands, else Available.
  if (e.pending) return e.kind === "bonus" ? ["Bonus pending", "blue"] : ["Pending", "amber"];
  if (bonus?.pending) return ["Bonus pending", "blue"];
  return ["Available", "green"];
}

/** The purchase number's copy button: the full id goes to the clipboard. */
function CopyPurchaseId({ id }: { id: string }) {
  return (
    <button
      type="button"
      aria-label="Copy the purchase number"
      className="text-muted-foreground hover:bg-muted/60 -mr-2 flex h-9 w-9 shrink-0 items-center justify-center rounded-full transition"
      onClick={() => {
        void navigator.clipboard
          .writeText(id)
          .then(() => toast("Copied"))
          .catch(() => toast.error("Couldn't copy"));
      }}
    >
      <Copy className="h-4 w-4" aria-hidden />
    </button>
  );
}

export function CreditEntry({ placeId, entryKey }: { placeId: string; entryKey: string }) {
  const t = useT();
  const getSupabase = useLazyBrowserSupabase();
  // The same read and key Tickets holds, so a tap from the list paints at once.
  const wallet = useCachedQuery<Wallet>(WALLET_CACHE_KEY, () => apiGetWallet(getSupabase()), {
    ttl: 2 * 60 * 1000,
  });

  // A gift line whose gift the read holds is that gift's page (MESITA-4066).
  const router = useRouter();
  // The wait step counts down from the page's first paint, like the
  // Visit ticket (MESITA-4747); coming back re-reads it.
  const [now] = useState(() => Date.now());
  const found = wallet.data ? findEntry(wallet.data, placeId, entryKey).e : undefined;
  const gift = wallet.data && found ? giftOfEntry(wallet.data, found) : null;
  const forward = gift ? href("gift", { giftId: gift.gift_id }) : null;
  useEffect(() => {
    if (forward) router.replace(forward);
  }, [forward, router]);

  const body = (() => {
    if (forward) return <TicketSkeleton />;
    if (!wallet.data) {
      return wallet.error ? (
        <EmptyState
          icon={BadgeDollarSign}
          title="Couldn't load this credit"
          description="Check your connection and try again."
          action={{ label: "Try again", onClick: () => wallet.reload() }}
        />
      ) : (
        <TicketSkeleton />
      );
    }
    const { b, e } = findEntry(wallet.data, placeId, entryKey);
    if (!b || !e) {
      return (
        <EmptyState
          icon={BadgeDollarSign}
          title="This credit isn't here any more"
          description="It may have moved since the list loaded."
          action={{ label: "Back to Tickets", href: ticketsHref() }}
        />
      );
    }
    const place = b.place?.name ?? "A Mesita place";
    const m = (c: number) => money(c, b.currency);
    const amount = Math.abs(e.amount_cents);

    // A refunded purchase (MESITA-4011, Tickets 10/10): found by its
    // purchase_id, its largest reversal the page's entry, so two reversals at
    // one instant never swap pages. The money went back to the card: no sign.
    if (e.kind === "reversal" && e.purchase_id && !e.payment_id) {
      const pid = e.purchase_id;
      const reversals = b.entries
        .filter((x) => x.kind === "reversal" && !x.payment_id && x.purchase_id === pid)
        .sort((x, y) => Math.abs(y.amount_cents) - Math.abs(x.amount_cents));
      const refund = reversals[0] ?? e;
      const refunded = backToCard(reversals);
      // The credit that left the balance: more than the card money when a
      // bonus came with it, less when some was already spent.
      const taken = reversals.reduce((n, x) => n + Math.abs(x.amount_cents), 0);
      const original = b.entries.find((x) => BOUGHT.has(x.kind) && x.purchase_id === pid);
      return (
        <TicketPage data-credit-entry>
          <TicketHero
            marks={<PlaceMark photo={b.place?.photo} kind="refund" />}
            headline={m(refunded)}
            state="Refunded"
            tone="grey"
            place={place}
            placeHref={b.place?.id ? href("place", { id: b.place.id }) : undefined}
            when={when(refund.at)}
            note="Refunded to the card you paid with."
            test={wallet.data.test_mode}
          />
          <TimelinePanel
            steps={[
              ...(original ? [{ label: "Bought", when: when(original.at), value: m(Math.abs(original.amount_cents)) }] : []),
              { label: "Refunded", when: when(refund.at), value: m(refunded) },
            ]}
          />
          <TicketPanel title="Refund">
            <TicketLine label="Refunded amount" value={m(refunded)} />
            {taken !== refunded ? <TicketLine label="Credit taken back" value={m(taken)} /> : null}
            <TicketLine label="Refunded on" value={entryDate(refund.at)} />
            {original ? (
              <TicketLine
                label="Original purchase"
                sub={when(original.at)}
                value={m(Math.abs(original.amount_cents))}
                href={creditEntryHref(placeId, original)}
              />
            ) : null}
            <TicketLine
              label="Purchase number"
              value={pid.slice(0, 8).toUpperCase()}
              trailing={<CopyPurchaseId id={pid} />}
            />
          </TicketPanel>
          <Link
            href={href("walletPlace", { placeId: placeId })}
            className="border-border bg-card hover:bg-muted/60 flex h-11 items-center justify-center rounded-full border text-sm font-semibold transition"
          >
            Open the Loyalty Card
          </Link>
        </TicketPage>
      );
    }

    const bought = BOUGHT.has(e.kind);
    // The bonus written with this purchase: by its purchase when the read
    // carries one, else by the same instant.
    const bonus = bought
      ? b.entries.find((x) => x.kind === "bonus" && (e.purchase_id ? x.purchase_id === e.purchase_id : x.at === e.at))
      : undefined;
    // The refund of this purchase: its largest reversal.
    const refund = bought && e.purchase_id
      ? b.entries
          .filter((x) => x.kind === "reversal" && x.purchase_id === e.purchase_id)
          .sort((x, y) => Math.abs(y.amount_cents) - Math.abs(x.amount_cents))[0]
      : undefined;
    const [state, tone] = stateOf(e, refund, bought ? bonus : undefined);
    const out = e.kind === "gift_out" || e.kind === "reversal";
    const canGift = wallet.data.can_send === true && b.spendable_cents > 0;
    const loyaltyCard = { label: "Open the Loyalty Card", href: href("walletPlace", { placeId: placeId }) };
    const received = e.kind === "gift_in";
    const given = e.kind === "gift_out" || e.kind === "gift_back";
    return (
      <TicketPage data-credit-entry>
        <TicketHero
          marks={<PlaceMark photo={b.place?.photo} kind={badgeOf(e)} />}
          headline={out ? `−${m(amount)}` : (bought && !refund) || e.kind === "bonus" || e.kind === "gift_in" ? `+${m(amount)}` : m(amount)}
          state={state}
          tone={tone}
          place={place}
          placeHref={b.place?.id ? href("place", { id: b.place.id }) : undefined}
          when={when(e.at)}
          note={
            received
              ? `A friend sent you credit at ${place}.`
              : given
                ? e.kind === "gift_back"
                  ? `You took back ${m(amount)} you had sent. It is in your balance at ${place}.`
                  : `You sent ${m(amount)} of your credit at ${place} to a friend.`
                : null
          }
          test={wallet.data.test_mode}
          dim={e.kind === "reversal" || refund !== undefined}
        />

        {/* THE PREPAY'S STEPS (MESITA-4717, MESITA-4747): only when the
            purchase came with a bonus; a refunded one has none to wait for.
            PAID NOW, BONUS IN 3 HOURS (Pato, 2026-11-28, MESITA-5145): what
            was paid is "Ready now"; the bonus "lands at 18:40", then
            "landed". "Pay · Wait 3 hours · Get Bonus" before. */}
        {/* THE PREPAY'S STEPS (MESITA-4717, MESITA-4747), ONLY WHILE SOMETHING
            IS STILL LANDING (MESITA-5215, Pato 2026-11-29: "better design those
            ugly ass tickets"): once the bonus landed the receipt says it all,
            and the steps only said it twice. PAID NOW, BONUS IN 3 HOURS (Pato,
            2026-11-28, MESITA-5145): what was paid is "Ready now"; the bonus
            "lands at 18:40". */}
        {bought && bonus && !refund && (e.pending || bonus.pending) ? (
          <VoucherSteps
            steps={[
              { key: "pay", Icon: BadgeDollarSign, title: "Ready now", amount: m(amount), state: e.pending ? "current" : "done" },
              {
                key: "wait",
                Icon: Clock3,
                title: bonus.available_at ? `Bonus lands at ${placeClock(bonus.available_at)}` : "Bonus in 3 hours",
                sub: bonus.available_at ? readyIn(Date.parse(bonus.available_at), now) : null,
                state: "current",
              },
              {
                key: "receive",
                Icon: Gift,
                title: "Bonus",
                amount: `+${m(bonus.amount_cents)}`,
                state: undefined,
              },
            ]}
          />
        ) : null}

        {/* ONE RECEIPT (MESITA-5215): what it was, what it came to, the
            refund, the purchase number and the balance at its foot, in one
            box. "Your credit", "Refund", "At <place>" and "Purchase" were four
            boxes, the balance written twice. */}
        {received || given ? null : (
          <TicketPanel title="Receipt">
            {bought ? (
              <>
                <TicketLine label="Paid" value={m(amount)} />
                {bonus ? <TicketLine label="Bonus" value={`+${m(bonus.amount_cents)}`} /> : null}
                {bonus ? <TicketLine label="Total credit" value={m(amount + bonus.amount_cents)} strong /> : null}
              </>
            ) : (
              <TicketLine label="Type" value={entryLabel(e)} />
            )}
            {refund ? (
              <TicketLine
                label="Refund ticket"
                sub={when(refund.at)}
                value={m(refund.refunded_cents ?? Math.abs(refund.amount_cents))}
                href={creditEntryHref(placeId, refund)}
              />
            ) : null}
            {e.purchase_id ? (
              <TicketLine
                label="Purchase number"
                value={e.purchase_id.slice(0, 8).toUpperCase()}
                trailing={<CopyPurchaseId id={e.purchase_id} />}
              />
            ) : null}
            <TicketLine
              label={`Your balance at ${place}`}
              sub={b.pending_cents > 0 ? `+${m(b.pending_cents)} still landing` : null}
              value={m(b.spendable_cents)}
            />
          </TicketPanel>
        )}

        {given ? (
          <TicketActions primary={loyaltyCard} />
        ) : b.spendable_cents > 0 ? (
          // One action (MESITA-5215): Back already returns to the card.
          <TicketActions primary={{ label: t("pay.payBill"), href: href("payCode", { from: placeId }), pay: true }} />
        ) : (
          <Link
            href={loyaltyCard.href}
            className="border-border bg-card hover:bg-muted/60 flex h-11 items-center justify-center rounded-full border text-sm font-semibold transition"
          >
            {loyaltyCard.label}
          </Link>
        )}
        {canGift ? (
          <Link
            href={href("walletPlaceSend", { placeId: placeId })}
            className="text-muted-foreground hover:text-foreground -mt-2 self-center py-2 text-sm font-semibold underline-offset-4 transition hover:underline"
          >
            Gift credit
          </Link>
        ) : null}
      </TicketPage>
    );
  })();

  return <MeScreen title={creditEntryTitle(entryKey)}>{body}</MeScreen>;
}
