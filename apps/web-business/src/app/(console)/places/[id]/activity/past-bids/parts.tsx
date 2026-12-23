// The two Bids pages' shared pieces (MESITA-6781): the guest cell, and the
// colours Pato fixed on MESITA-6544: green only for money the place receives,
// red for what it owes.
import { GuestAvatar } from "@/components/place-manage/GuestAvatar";
import type { PlaceBid } from "@/lib/api/bids";
import { guestName } from "@/lib/bids";
import { cn } from "@/lib/utils";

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
