// Payments while business-payments-get answers (MESITA-3600), in the page's
// own shape (MESITA-5795; two columns on a wide screen since MESITA-6279):
// Stripe, one header; Credit, a header over the Agreement and Credit line
// rows; Pay Bill with its blue stripe and one row; beside them Buy Credits
// with its green stripe and three voucher rows. The stripes are the brand's
// action tokens, like the page.
import { cn } from "@/lib/utils";
import { BUY_CREDITS, PAY_BILL, STRIPE_BAR } from "./rows";

type Skeleton = { rows: number; stripe?: string };
const COLUMNS: Skeleton[][] = [
  [{ rows: 0 }, { rows: 2 }, { rows: 1, stripe: PAY_BILL }],
  [{ rows: 3, stripe: BUY_CREDITS }],
];

export default function PaymentsLoading() {
  return (
    <div className="mx-auto grid w-full max-w-7xl items-start gap-4 pb-8 xl:grid-cols-2 xl:gap-6" aria-busy="true" aria-label="Loading Payments">
      {COLUMNS.map((cards, c) => (
        <div key={c} className="flex min-w-0 flex-col gap-4">
          {cards.map((card, n) => (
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
      ))}
    </div>
  );
}
