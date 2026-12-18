import type { TFunction } from "i18next";
import { Card } from "@/components/shell/Page";
import type { PlacePayments } from "@/lib/api/payments";
import { headline, money } from "@/lib/credit-lines";
import { cn } from "@/lib/utils";

// The balance limit bar (MESITA-7239, MESITA-7407): how much prepaid balance
// guests hold of the limit and what is left to sell, the first thing on Commerce
// › Account and Payments once a limit is live. The one place on the page that
// says it. Server numbers only; CommercePage draws it, so a refresh moves it.
export function CreditBar({ payments, t }: { payments: PlacePayments; t: TFunction }) {
  const limit = payments.credit_limit;
  if (!limit || limit.limit_cents === null || !(payments.credit_lines ?? []).some((l) => l.state === "live")) return null;
  const room = headline(limit.limit_cents, limit.outstanding_cents);
  const used = limit.limit_cents > 0 ? Math.min(100, (limit.outstanding_cents / limit.limit_cents) * 100) : 100;
  return (
    <Card className="flex flex-col gap-3 p-4 sm:p-6" data-credit-bar>
      <p className={cn("text-xl font-semibold tabular-nums sm:text-2xl", room.over && "text-destructive")} data-credit-value>
        {t(room.over ? "credit.bar.over" : "credit.bar.left", { amount: money(room.cents, limit.currency) })}
      </p>
      <div className="bg-muted h-3 w-full overflow-hidden rounded-full" aria-hidden>
        <div className={cn("h-full rounded-full", room.over ? "bg-destructive" : "bg-wine")} style={{ width: `${used}%`, minWidth: limit.outstanding_cents > 0 ? "0.75rem" : 0 }} />
      </div>
      <p className="text-muted-foreground text-sm tabular-nums">
        {t("credit.bar.held", { held: money(limit.outstanding_cents, limit.currency), limit: money(limit.limit_cents, limit.currency) })}
      </p>
    </Card>
  );
}
