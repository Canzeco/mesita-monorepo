"use client";

// ONE CREDIT MOVEMENT, ONE PAGE: /me/tickets/credit/<placeId>/<kind>.<ms>
// (MESITA-3782, Tickets 4/10 MESITA-4004). A Vouchers, Gifts or Refunds row
// opens it, built from TicketParts like the Visit page. In boxes since
// MESITA-4118 (the Gift ticket's shape): a centred top box, then each
// section its own panel:
//
//   TicketHero       photo + badge, "+MX$500", its one status from the catalog
//                    (Paid, bonus pending · Completed · Refunded), the place,
//                    when, the Test chip
//   Your credit      a purchase with a bonus, its two parts (MESITA-5602):
//                    Paid · Available now, Bonus · Available at 18:40 (then
//                    Available), Total credit
//   Receipt          Paid · Bonus · Total credit when there are no parts (a
//                    gift or a refund: its Type), the Refund ticket, the
//                    purchase number with copy, the balance at the place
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
import { useRouter } from "next/navigation";
import { BadgeDollarSign } from "lucide-react";
import { readyIn } from "./VoucherSteps";
import { voucherParts } from "@mesita/place-profile/lib/offers";
import { useLocale, useT } from "@/i18n/useT";
import { checkoutCopyFrom, checkoutLines } from "@mesita/place-profile/lib/credits-help";
import { MeScreen } from "@/components/consumer/me/MeScreen";
import { EmptyState } from "@/components/shared/EmptyState";
import { PushLink } from "@/components/consumer/nav/PushLink";
import type { TicketRowKind } from "./ActivityRow";
import {
  CopyId,
  PlaceMark,
  TicketActions,
  TicketHero,
  TicketLine,
  TicketPage,
  TicketPanel,
  TicketSkeleton,
  TimelinePanel,
  when,
} from "./TicketParts";
import { ticketsHref } from "@/lib/ticket-kinds";
import { goBack } from "@/lib/navigate";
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
import { backToCard, voucherStatus } from "@/lib/ticket-rows";
import { GIFT_KINDS, giftEntryStatus, giftOfEntry } from "@/lib/gift-ticket";
import { catalogStatus, type TicketStatus } from "@/lib/ticket-status";
import { useLazyBrowserSupabase } from "@/lib/supabase/browser";
import { useBalanceLive } from "@/lib/realtime/use-balance-live";
import { useCachedQuery } from "@/lib/use-cached-query";

const BOUGHT = new Set(["prepay", "voucher"]);

/** The page's entry: by its ledger id ("<kind>.<id>", MESITA-6106); a link
 *  made before that names kind and instant, and when several share them (a
 *  purchase's reversals) the largest amount wins (MESITA-4004). */
function findEntry(wallet: Wallet, placeId: string, entryKey: string) {
  const b = wallet.balances.find((x) => x.place_id === placeId);
  const [kind, ms] = entryKey.split(".");
  const byId = b?.entries.find((x) => x.id && x.kind === kind && x.id === ms);
  if (byId) return { b, e: byId };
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

/** THE PAGE'S ONE STATUS, THE ROW'S (MESITA-5314), FROM THE CATALOG
 *  (MESITA-5580): a gift line wears its gift's status, every other credit
 *  line its purchase's voucher status. A refund reads Refunded; its date is
 *  on the receipt, never in the status. */
function statusOfEntry(
  wallet: Wallet,
  e: WalletEntry,
  refund: WalletEntry | undefined,
  bonus: WalletEntry | undefined,
): TicketStatus {
  if (GIFT_KINDS.has(e.kind)) return giftEntryStatus(wallet, e);
  if (e.kind === "reversal") return catalogStatus("voucher", "refunded");
  const isBonus = e.kind === "bonus";
  return voucherStatus({
    ticket_status: e.ticket_status,
    refunded: refund !== undefined,
    paying: !isBonus && e.pending,
    bonus: isBonus ? e : bonus,
  });
}

export function CreditEntry({ placeId, entryKey }: { placeId: string; entryKey: string }) {
  const t = useT();
  const locale = useLocale();
  const getSupabase = useLazyBrowserSupabase();
  // The same read and key Tickets holds, so a tap from the list paints at once.
  const wallet = useCachedQuery<Wallet>(WALLET_CACHE_KEY, () => apiGetWallet(getSupabase()), {
    ttl: 2 * 60 * 1000,
  });
  // LIVE (MESITA-5803): the ticket follows the server: a bonus turned
  // Available or a refund at this place re-reads it.
  useBalanceLive(wallet.reload, { placeId, purchases: true });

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
          title={t("tickets.credit.loadFailed")}
          description={t("pay.checkConnection")}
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
          title={t("tickets.credit.gone")}
          description={t("tickets.moved")}
          // Back pops: the list is under this page.
          action={{ label: "Back to Tickets", onClick: () => goBack(router, ticketsHref()) }}
        />
      );
    }
    const place = b.place?.name ?? t("pay.code.aPlace");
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
            state={catalogStatus("voucher", "refunded").label}
            tone={catalogStatus("voucher", "refunded").tone}
            place={place}
            placeHref={b.place?.id ? href("place", { id: b.place.id }) : undefined}
            when={when(refund.at, locale)}
            note={t("tickets.credit.refundedToCard")}
            test={wallet.data.test_mode}
          />
          <TimelinePanel
            steps={[
              ...(original ? [{ label: t("tickets.credit.bought"), when: when(original.at, locale), value: m(Math.abs(original.amount_cents)) }] : []),
              { label: "Refunded", when: when(refund.at, locale), value: m(refunded) },
            ]}
          />
          <TicketPanel title={t("tickets.entry.refund")}>
            <TicketLine label={t("tickets.credit.refundedAmount")} value={m(refunded)} />
            {taken !== refunded ? <TicketLine label={t("tickets.credit.takenBack")} value={m(taken)} /> : null}
            <TicketLine label={t("tickets.credit.refundedOn")} value={entryDate(refund.at, locale)} />
            {original ? (
              <TicketLine
                label={t("tickets.credit.original")}
                sub={when(original.at, locale)}
                value={m(Math.abs(original.amount_cents))}
                href={creditEntryHref(placeId, original)}
              />
            ) : null}
            <TicketLine
              label={t("tickets.credit.number")}
              value={pid.slice(0, 8).toUpperCase()}
              trailing={<CopyId id={pid} label={t("tickets.credit.copyNumber")} />}
            />
          </TicketPanel>
          <PushLink
            href={href("walletPlace", { placeId: placeId })}
            className="border-border bg-card hover:bg-muted/60 flex h-11 items-center justify-center rounded-full border text-sm font-semibold transition"
          >
            Open the Loyalty Card
          </PushLink>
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
    const status = statusOfEntry(wallet.data, e, refund, bought ? bonus : undefined);
    // The purchase's two parts, when it came with a bonus and still stands.
    const parts = bought && bonus && !refund
      ? voucherParts(
          {
            paidCents: amount,
            paidPending: e.pending,
            bonusCents: bonus.amount_cents,
            bonusPending: bonus.pending,
            bonusAt: bonus.available_at,
            currency: b.currency,
          },
          { now: new Date(now), locale },
        )
      : null;
    const out = e.kind === "gift_out" || e.kind === "reversal";
    const canGift = wallet.data.can_send === true && b.spendable_cents > 0;
    const loyaltyCard = { label: "Open the Loyalty Card", href: href("walletPlace", { placeId: placeId }) };
    const legal = bought && !refund ? checkoutLines(checkoutCopyFrom(wallet.data.checkout_copy), locale) : null;
    const received = e.kind === "gift_in";
    const given = e.kind === "gift_out" || e.kind === "gift_back";
    return (
      <TicketPage data-credit-entry>
        <TicketHero
          marks={<PlaceMark photo={b.place?.photo} kind={badgeOf(e)} />}
          headline={out ? `−${m(amount)}` : (bought && !refund) || e.kind === "bonus" || e.kind === "gift_in" ? `+${m(amount)}` : m(amount)}
          state={status.label}
          tone={status.tone}
          place={place}
          placeHref={b.place?.id ? href("place", { id: b.place.id }) : undefined}
          when={when(e.at, locale)}
          note={
            received
              ? t("tickets.credit.friendSent", { place })
              : given
                ? e.kind === "gift_back"
                  ? t("tickets.credit.tookBack", { amount: m(amount), place })
                  : t("tickets.credit.youSent", { amount: m(amount), place })
                : null
          }
          test={wallet.data.test_mode}
          dim={e.kind === "reversal" || refund !== undefined}
        />

        {/* THE TWO PARTS (Pato, 2026-12-04, MESITA-5602): what was paid is
            credit at once, the bonus 3 hours later, and the ticket says so for
            each, before and after the release: "Paid MX$1,000 · Available
            now", "Bonus +MX$150 · Available at 18:40" with the wait under it,
            then "Available". Their sum is the Total credit at the foot. The
            words are the shared rule (place-profile lib/offers.ts
            voucherParts), the phone's too; whether a part is on hold is the
            wallet line's own `pending`. The three steps (MESITA-4717,
            MESITA-5145) said this only while the bonus waited, and never
            which part could be spent. A refunded purchase has no parts: its
            credit was taken back, and the receipt below says what it was. */}
        {parts ? (
          <TicketPanel title={t("tickets.credit.yourCredit")}>
            {parts.parts.map((p) => (
              <TicketLine
                key={p.key}
                label={p.label}
                sub={p.releaseAt ? readyIn(Date.parse(p.releaseAt), now, locale) : null}
                value={p.amount}
                state={p.words}
                // A note beside the status, never a second one: ink once it
                // can be spent, grey while it waits (TicketParts).
                tone={p.available ? "ink" : "grey"}
              />
            ))}
            <TicketLine label={t("tickets.credit.total")} value={parts.total} strong />
          </TicketPanel>
        ) : null}

        {/* ONE RECEIPT (MESITA-5215): what it was, what it came to, the
            refund, the purchase number and the balance at its foot, in one
            box. "Your credit", "Refund", "At <place>" and "Purchase" were four
            boxes, the balance written twice. With the two parts above
            (MESITA-5602) the amounts are theirs alone. */}
        {received || given ? null : (
          <TicketPanel title={t("tickets.credit.receipt")}>
            {parts ? null : bought ? (
              <>
                <TicketLine label="Paid" value={m(amount)} />
                {bonus ? <TicketLine label={t("tickets.entry.bonus")} value={`+${m(bonus.amount_cents)}`} /> : null}
                {bonus ? <TicketLine label={t("tickets.credit.total")} value={m(amount + bonus.amount_cents)} strong /> : null}
              </>
            ) : (
              <TicketLine label={t("tickets.credit.type")} value={entryLabel(e, locale)} />
            )}
            {refund ? (
              <TicketLine
                label={t("tickets.credit.refundTicket")}
                sub={when(refund.at, locale)}
                value={m(refund.refunded_cents ?? Math.abs(refund.amount_cents))}
                href={creditEntryHref(placeId, refund)}
              />
            ) : null}
            {e.purchase_id ? (
              <TicketLine
                label={t("tickets.credit.number")}
                value={e.purchase_id.slice(0, 8).toUpperCase()}
                trailing={<CopyId id={e.purchase_id} label={t("tickets.credit.copyNumber")} />}
              />
            ) : null}
            <TicketLine
              label={t("tickets.credit.balanceAt", { place })}
              sub={b.pending_cents > 0 ? t("tickets.credit.landing", { amount: `+${m(b.pending_cents)}` }) : null}
              value={m(b.spendable_cents)}
            />
          </TicketPanel>
        )}

        {/* NOT REFUNDABLE, INVOICE FROM THE PLACE (Genesis B6, MESITA-5655):
            a purchase's ticket prints the two lines Buy Credits prints, in
            the guest's language, from the wallet read's checkout_copy
            (consumer-wallet-get, money_config.checkout_copy); an older answer
            without it prints the defaults. */}
        {legal ? (
          <p className="text-muted-foreground flex flex-col text-center text-xs" data-credit-legal>
            <span>{legal.noRefund}</span>
            <span>{legal.invoice}</span>
          </p>
        ) : null}

        {given ? (
          <TicketActions primary={loyaltyCard} />
        ) : b.spendable_cents > 0 ? (
          // One action (MESITA-5215): Back already returns to the card.
          <TicketActions primary={{ label: t("pay.payBill"), href: href("payCode", { from: placeId }), pay: true }} />
        ) : (
          <PushLink
            href={loyaltyCard.href}
            className="border-border bg-card hover:bg-muted/60 flex h-11 items-center justify-center rounded-full border text-sm font-semibold transition"
          >
            {loyaltyCard.label}
          </PushLink>
        )}
        {canGift ? (
          <PushLink
            href={href("walletPlaceSend", { placeId: placeId })}
            className="text-muted-foreground hover:text-foreground -mt-2 self-center py-2 text-sm font-semibold underline-offset-4 transition hover:underline"
          >
            Gift credit
          </PushLink>
        ) : null}
      </TicketPage>
    );
  })();

  return <MeScreen title={creditEntryTitle(entryKey)}>{body}</MeScreen>;
}
