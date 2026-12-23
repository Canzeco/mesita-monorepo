"use client";

// The bid ticket, Business side (MESITA-6544): the Monitor row modal
// (RowModal, opened by ?open=<bidId>, as every Monitor row) for one bid.
// "Bid from Ana" and its status box, what this place answered (Not now, or
// the guest's card declined here), The deal (the pie and its rows: Size ·
// Guest paid · Bonus · You owe Ana, in red · You receive in green), then
// What happened, the server's timeline. No "Credit Ana has used" line: a
// spend is tied to a payment, not to the purchase a bid made, so the figure
// cannot be exact (decision on MESITA-6544).

import { AccountLines, Line, RowModal } from "@/components/place-manage/RowModal";
import { GuestAvatar } from "@/components/place-manage/GuestAvatar";
import { StatusBox } from "@/components/place-manage/VoucherBadge";
import { when } from "@/lib/monitor";
import type { PlaceBid } from "@/lib/api/bids";
import { BID_TIMEZONE, answerKey, bidBox, bidMoney, guestFirst, pctLabel, sizeKey } from "@/lib/bids";
import { useLanguage, useT } from "@/i18n/useT";
import { BidPie } from "./BidPie";

const STEP_KEY = { sent: "bids.stepSent", accepted: "bids.stepAccepted", bonus: "bids.stepBonus", ended: "bids.stepEnded" } as const;

export function BidTicket({ bid, secondsLeft, onClose }: { bid: PlaceBid; secondsLeft: number | null; onClose: () => void }) {
  const t = useT();
  const { language } = useLanguage();
  const cur = bid.currency;
  const name = guestFirst(bid.guest);
  const box = bidBox(bid.status, secondsLeft);
  // MESITA-6766: what happened to the money after the win, under the badge.
  // MESITA-7662: a bid this place passed on, or whose card was declined here,
  // is closed for it whatever its status says.
  const passed = bid.your_answer === "not_now" || bid.your_answer === "card_declined" ? answerKey(bid.your_answer) : null;
  const note = bid.status === "refunded" ? t("bids.refundedNote") : bid.status === "disputed" ? t("bids.disputedNote") : passed ? t(passed) : null;
  return (
    <RowModal
      face={<GuestAvatar face={bid.guest.private ? null : { avatar_url: bid.guest.avatar_url, instagram: false }} size={40} />}
      title={t("bids.label.bidFrom", { name })}
      badge={box ? <StatusBox label={box.label} color={box.color} /> : null}
      sub={when(bid.created_at, BID_TIMEZONE, language)}
      id={bid.id.slice(0, 8)}
      onClose={onClose}
    >
      {note ? <p className="text-muted-foreground mb-3 text-ds-subhead">{note}</p> : null}
      <section aria-label={t("bids.label.theDeal")} className="flex flex-col gap-3">
        <h3 className="text-ds-subhead font-semibold">{t("bids.label.theDeal")}</h3>
        <div className="flex flex-wrap items-center gap-5">
          <BidPie
            placeCents={bid.place_cents}
            giveCents={bid.give_cents}
            creditCents={bid.credit_cents}
            currency={cur}
            label={t("bids.pieLabel", { credit: bidMoney(bid.credit_cents, cur), cash: bidMoney(bid.place_cents, cur), give: bidMoney(bid.give_cents, cur) })}
            size={120}
          />
          <dl className="min-w-48 flex-1">
            {bid.size ? <Line label={t("bids.label.size")} value={t(sizeKey(bid.size))} /> : null}
            <Line label={t("bids.label.guestPaid")} value={bidMoney(bid.amount_cents, cur)} />
            <Line label={t("bids.label.bonus")} value={`${bidMoney(bid.bonus_cents, cur)} · +${pctLabel(bid.bonus_bps)}`} />
            <Line label={t("bids.creditOwe", { name })} value={<span className="text-status-red-foreground font-semibold">{bidMoney(bid.credit_cents, cur)}</span>} />
            <Line label={t("bids.label.youReceive")} value={<span className="text-status-green-foreground font-semibold">{bidMoney(bid.place_cents, cur)}</span>} top />
          </dl>
        </div>
      </section>
      <section aria-label={t("bids.label.whatHappened")} className="border-border mt-3 border-t pt-3">
        <h3 className="text-ds-subhead font-semibold">{t("bids.label.whatHappened")}</h3>
        <ol className="mt-1">
          {bid.timeline.map((s) => (
            <li key={s.key} className="flex items-baseline justify-between gap-4 py-2 text-ds-subhead">
              <span className="text-muted-foreground">{t(STEP_KEY[s.key])}</span>
              <span className="tabular-nums">{when(s.at, BID_TIMEZONE, language)}</span>
            </li>
          ))}
        </ol>
      </section>
      <AccountLines account={bid.account} />
    </RowModal>
  );
}
