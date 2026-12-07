// Payments while business-payments-get answers (MESITA-3600), in the page's
// own shape (MESITA-5795): Stripe, one header; Credit, a header over the
// Agreement and Credit line rows (MESITA-6275); Buy Credits
// with its green stripe and four voucher rows; Pay Bill with its blue stripe
// and one row. The stripes are the brand's action tokens, like the page.
import { cn } from "@/lib/utils";
import { BUY_CREDITS, PAY_BILL, STRIPE_BAR } from "./rows";

const CARDS: Array<{ rows: number; stripe?: string }> = [{ rows: 0 }, { rows: 2 }, { rows: 4, stripe: BUY_CREDITS }, { rows: 1, stripe: PAY_BILL }];

export default function PaymentsLoading() {
  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-4 pb-8" aria-busy="true" aria-label="Loading Payments">
      {CARDS.map((card, n) => (
        <div key={n} className="border-border bg-card divide-border flex flex-col divide-y overflow-hidden rounded-2xl border">
          {card.stripe ? <span className={cn(STRIPE_BAR, card.stripe, "opacity-60")} aria-hidden /> : null}
          <div className="flex items-center gap-4 px-5 py-4 sm:px-6">
            <div className="bg-muted size-10 animate-pulse rounded-xl" />
            <div className="bg-muted h-5 w-40 animate-pulse rounded" />
          </div>
          {Array.from({ length: card.rows }, (_, i) => (
            <div key={i} className="flex min-h-20 items-center gap-4 px-5 py-4 sm:px-6">
              <div className="bg-muted size-10 shrink-0 animate-pulse rounded-xl" />
              <div className="flex-1 space-y-2">
                <div className="bg-muted h-4 w-24 animate-pulse rounded" />
                <div className="bg-muted h-3 w-48 max-w-full animate-pulse rounded" />
              </div>
              <div className="bg-muted h-7 w-12 shrink-0 animate-pulse rounded-full" />
            </div>
          ))}
        </div>
      ))}
    </div>
  );
}
