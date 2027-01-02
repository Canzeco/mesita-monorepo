// The two Bids pages' shared pieces (MESITA-6781): the guest cell, and the
// colours Pato fixed on MESITA-6544: green only for money the place receives,
// red for what it owes.
import { count } from "@/components/place-manage/AnalyticsCard";
import { GuestAvatar } from "@/components/place-manage/GuestAvatar";
import type { PlaceBid } from "@/lib/api/bids";
import { bidMoney, guestName } from "@/lib/bids";
import { cn } from "@/lib/utils";
import { useT } from "@/i18n/useT";

export const GREEN = "text-status-green-foreground";
export const RED = "text-status-red-foreground";

export function BidGuest({ bid, sub, size = 32 }: { bid: PlaceBid; sub?: React.ReactNode; size?: number }) {
  return (
    <span className={cn("flex min-w-0 items-center", size > 40 ? "gap-4" : "gap-3")}>
      <GuestAvatar face={bid.guest.private ? null : { avatar_url: bid.guest.avatar_url }} size={size} />
      <span className={cn("flex min-w-0 flex-col items-start", size > 40 && "gap-2")}>
        <span className={cn("max-w-full truncate", size > 40 && "text-ds-callout", bid.guest.private ? "text-muted-foreground" : "font-semibold")}>{guestName(bid.guest)}</span>
        {typeof sub === "string" ? <span className="text-muted-foreground truncate text-ds-caption-1">{sub}</span> : sub}
      </span>
    </span>
  );
}

/** Who is bidding (MESITA-7776), under the guest's name on every live bid,
 *  for those who can accept: one line with the bills the guest paid here and
 *  their total. It is always drawn and each of the two always says something:
 *  the server's value, or a word for why there is none. "Private": the guest
 *  bid with Show my profile off, or their privacy is Private (the server sends
 *  nothing of them). "None": no bill paid here. "Not available": the read
 *  failed. */
export function BidWho({ bid, canAccept, className }: { bid: PlaceBid; canAccept: boolean; className?: string }) {
  const t = useT();
  if (!canAccept) return null;
  // `shown`: a guest whose facts the server sent; null, a Private one.
  const shown = bid.guest.private || bid.guest.facts_private === true ? null : bid.guest;
  /** A figure's words: the value, or why there is none. */
  const said = (v: number | null | undefined, show: (n: number) => string) =>
    !shown ? t("bids.label.whoPrivate") : typeof v !== "number" ? t("bids.label.whoUnavailable") : v > 0 ? show(v) : t("bids.label.whoNone");
  return (
    <p className={cn("text-muted-foreground text-ds-footnote min-w-0 tabular-nums", className)}>
      {t("bids.label.visitsHere")}: {said(shown?.visits, count)} · {t("bids.label.spentHere")}:{" "}
      {said(shown?.spent_cents, (n) => bidMoney(n, bid.currency))}
    </p>
  );
}
