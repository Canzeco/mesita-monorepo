import { Screen } from "@/components/consumer/nav/Screen";
import { GuestPayLoading } from "./GuestPayLoading";
import { PayBillLoading } from "./PayBillLoading";
import { Skeleton } from "@/components/shared/Skeleton";
import { PayHeader } from "./PayHeader";
import { TicketsShortcut } from "./TicketsShortcut";
import { PAY_ROW, PAY_THUMB } from "./pay-sections";
import { MARK_WORD } from "./PayTiles";
import { Tile } from "./PayTile";
import { Wallet as WalletIcon } from "lucide-react";
import { cn } from "@/lib/utils";

/** A Pay screen's frame while it loads: the title in place, the body in
 *  bones (Pato, MESITA-2701: "the placeholders must be similar to the page
 *  you are loading"). Every Pay address draws it (MESITA-3614). */
export function PayFrameLoading({ body = "list" }: { body?: "list" | "bill" | "proof" }) {
  if (body === "list") {
    // /pay: the Wallet's header, its two real tiles and the real black
    // Credits box with its title (MESITA-4846; MESITA-5317: only data is
    // grey, so nothing grows or turns black when the page lands).
    return (
      <div className="bg-card flex h-full min-h-0 flex-col px-2" aria-busy>
        <PayHeader title="Mesita" action={<TicketsShortcut icon />} />
        <div className="mt-2 grid shrink-0 grid-cols-2 gap-2">
          <Tile id="prepay" />
          <Tile id="pay" />
        </div>
        <div className="bg-foreground my-2 flex min-h-0 flex-1 flex-col rounded-2xl px-1.5 pb-1.5">
          <p className={cn(MARK_WORD, "text-background flex h-12 shrink-0 items-center justify-center gap-2")} aria-hidden>
            <WalletIcon className="h-5 w-5" strokeWidth={2.25} />
            Credits
          </p>
          <div className="bg-card min-h-0 flex-1 overflow-hidden rounded-xl">
            <div className="flex flex-col gap-2 p-2">
              <Skeleton className="h-14 w-full rounded-xl" aria-hidden />
              <Skeleton className="h-14 w-full rounded-xl" aria-hidden />
              <Skeleton className="h-14 w-full rounded-xl" aria-hidden />
            </div>
          </div>
        </div>
      </div>
    );
  }
  // A bill: PayTabScreen's ticket header (MESITA-5319). A receipt: the
  // pushed page's own frame (Screen, MESITA-3647), white, its header as
  // itself (MESITA-4068). Both bodies 16px in.
  if (body === "bill") return <PayBillLoading />;
  return (
    <Screen title="Pay" flush paper>
      <div className="flex min-h-0 flex-1 flex-col px-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
        <GuestPayLoading />
      </div>
    </Screen>
  );
}

/** One Loyalty Cards row in bones (MESITA-4560): card, name and amount, one
 *  line since MESITA-4573. No box of its own: it sits in the Loyalty Cards box. */
export function LoyaltyCardBoxSkeleton() {
  return (
    <div aria-hidden>
      <span className={PAY_ROW}>
        <Skeleton className={PAY_THUMB} />
        <Skeleton className="h-4 w-32 rounded" />
        <Skeleton className="ml-auto h-8 w-24 rounded-lg" />
      </span>
    </div>
  );
}
