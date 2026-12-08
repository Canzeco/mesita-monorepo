// Payments while business-payments-get answers (MESITA-3600), in the page's
// own shape (one full-width column since MESITA-6298): Stripe, one header;
// Credit, its closed header; Buy Credits with its green stripe and three
// voucher tiles in a row; Pay Bill with its blue stripe. The stripes are the
// brand's action tokens, like the page.
import { cn } from "@/lib/utils";
import { BUY_CREDITS, PAY_BILL, STRIPE_BAR } from "./rows";

type Skeleton = { tiles: number; stripe?: string };
const CARDS: Skeleton[] = [{ tiles: 0 }, { tiles: 0 }, { tiles: 3, stripe: BUY_CREDITS }, { tiles: 0, stripe: PAY_BILL }];

export default function PaymentsLoading() {
  return (
    <div className="flex w-full flex-col gap-4 pb-8" aria-busy="true" aria-label="Loading Payments">
      {CARDS.map((card, n) => (
        <div key={n} className="border-border bg-card flex flex-col overflow-hidden rounded-2xl border">
          {card.stripe ? <span className={cn(STRIPE_BAR, card.stripe, "opacity-60")} aria-hidden /> : null}
          <div className="flex items-center gap-4 px-5 py-4 sm:px-6">
            <div className="bg-muted size-10 animate-pulse rounded-xl" />
            <div className="bg-muted h-5 w-40 animate-pulse rounded" />
          </div>
          {card.tiles ? (
            <div className="border-border grid grid-cols-1 gap-4 border-t p-5 sm:p-6 md:grid-cols-3">
              {Array.from({ length: card.tiles }, (_, i) => (
                <div key={i} className="border-border flex min-w-0 flex-col gap-4 rounded-xl border p-4">
                  <div className="flex items-center gap-3">
                    <div className="bg-muted size-10 shrink-0 animate-pulse rounded-xl" />
                    <div className="flex-1 space-y-2">
                      <div className="bg-muted h-4 w-20 animate-pulse rounded" />
                      <div className="bg-muted h-3 w-32 max-w-full animate-pulse rounded" />
                    </div>
                    <div className="bg-muted h-7 w-12 shrink-0 animate-pulse rounded-full" />
                  </div>
                  <div className="bg-muted h-24 animate-pulse rounded-xl" />
                </div>
              ))}
            </div>
          ) : null}
        </div>
      ))}
    </div>
  );
}
