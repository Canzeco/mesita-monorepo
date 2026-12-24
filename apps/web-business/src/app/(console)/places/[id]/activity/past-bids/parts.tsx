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

/** Who is bidding (MESITA-7776): the guest's Instagram username as a link,
 *  then one line with the bills they paid here and their total, under their
 *  name on a live bid. Every value is the server's, which sends them only to
 *  someone who can accept and only for a guest who shows their profile; with
 *  none, nothing is drawn. It sits outside the guest's button: a link cannot
 *  live in a button. */
export function BidWho({ bid, className }: { bid: PlaceBid; className?: string }) {
  const t = useT();
  const g = bid.guest;
  if (g.private) return null;
  const facts = [
    typeof g.visits === "number" ? `${t("bids.label.visitsHere")}: ${count(g.visits)}` : null,
    typeof g.spent_cents === "number" ? `${t("bids.label.spentHere")}: ${bidMoney(g.spent_cents, bid.currency)}` : null,
  ].filter(Boolean);
  if (!g.instagram && facts.length === 0) return null;
  return (
    <div className={cn("text-muted-foreground text-ds-footnote flex min-w-0 flex-col items-start gap-1", className)}>
      {g.instagram ? (
        <a
          href={`https://www.instagram.com/${encodeURIComponent(g.instagram)}/`}
          target="_blank"
          rel="noopener noreferrer"
          className={cn("hover:text-foreground max-w-full truncate rounded-sm underline underline-offset-2", FOCUS_RING_CLASS)}
        >
          @{g.instagram}
        </a>
      ) : null}
      {facts.length > 0 ? <p className="tabular-nums">{facts.join(" · ")}</p> : null}
    </div>
  );
}
