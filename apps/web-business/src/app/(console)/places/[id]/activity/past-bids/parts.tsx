// The two Bids pages' shared pieces (MESITA-6781): the guest cell, and the
// colours Pato fixed on MESITA-6544: green only for money the place receives,
// red for what it owes.
import { count } from "@/components/place-manage/AnalyticsCard";
import { GuestAvatar } from "@/components/place-manage/GuestAvatar";
import type { PlaceBid } from "@/lib/api/bids";
import { bidMoney, guestName } from "@/lib/bids";
import { FOCUS_RING_CLASS } from "@/lib/ui-classes";
import { cn } from "@/lib/utils";
import { useT } from "@/i18n/useT";

export const GREEN = "text-status-green-foreground";
export const RED = "text-status-red-foreground";

export function BidGuest({ bid, sub, size = 32 }: { bid: PlaceBid; sub?: React.ReactNode; size?: number }) {
  return (
    <span className={cn("flex min-w-0 items-center", size > 40 ? "gap-4" : "gap-3")}>
      <GuestAvatar face={bid.guest.private ? null : { avatar_url: bid.guest.avatar_url, instagram: false }} size={size} />
      <span className={cn("flex min-w-0 flex-col items-start", size > 40 && "gap-2")}>
        <span className={cn("max-w-full truncate", size > 40 && "text-ds-callout", bid.guest.private ? "text-muted-foreground" : "font-semibold")}>{guestName(bid.guest)}</span>
        {typeof sub === "string" ? <span className="text-muted-foreground truncate text-ds-caption-1">{sub}</span> : sub}
      </span>
    </span>
  );
}

/** Who is bidding (MESITA-7776), under the guest's name on every live bid,
 *  for those who can accept: Instagram, then one line with the bills the guest
 *  paid here and their total. The row is always drawn and each of the three
 *  always says something: the server's value, or a word for why there is none.
 *  "Private": the guest bid with Show my profile off, or their privacy is
 *  Private (the server sends nothing of them). "None": no Instagram to show,
 *  no bill paid here. "Not available": the read failed. It sits outside the
 *  guest's button: a link cannot live in a button. */
export function BidWho({ bid, canAccept, className }: { bid: PlaceBid; canAccept: boolean; className?: string }) {
  const t = useT();
  if (!canAccept) return null;
  // `shown`: a guest whose facts the server sent; null, a Private one.
  const shown = bid.guest.private || bid.guest.facts_private === true ? null : bid.guest;
  const handle = shown?.instagram || null;
  /** A figure's words: the value, or why there is none. */
  const said = (v: number | null | undefined, show: (n: number) => string) =>
    !shown ? t("bids.label.whoPrivate") : typeof v !== "number" ? t("bids.label.whoUnavailable") : v > 0 ? show(v) : t("bids.label.whoNone");
  const noHandle = !shown ? t("bids.label.whoPrivate") : shown.facts_private === undefined ? t("bids.label.whoUnavailable") : t("bids.label.whoNone");
  return (
    <div className={cn("text-muted-foreground text-ds-footnote flex min-w-0 flex-col items-start gap-1", className)}>
      {handle ? (
        <a
          href={`https://www.instagram.com/${encodeURIComponent(handle)}/`}
          target="_blank"
          rel="noopener noreferrer"
          className={cn("hover:text-foreground max-w-full truncate rounded-sm underline underline-offset-2", FOCUS_RING_CLASS)}
        >
          @{handle}
        </a>
      ) : (
        <p>
          {t("bids.label.instagram")}: {noHandle}
        </p>
      )}
      <p className="tabular-nums">
        {t("bids.label.visitsHere")}: {said(shown?.visits, count)} · {t("bids.label.spentHere")}:{" "}
        {said(shown?.spent_cents, (n) => bidMoney(n, bid.currency))}
      </p>
    </div>
  );
}
