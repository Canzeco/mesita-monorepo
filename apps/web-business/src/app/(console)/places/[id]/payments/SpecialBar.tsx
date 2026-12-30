import type { TFunction } from "i18next";
import Link from "next/link";
import { Card, CARD_TITLE_CLASS } from "@/components/shell/Page";
import { commerceHref, type CommerceView } from "@/lib/routes";
import { headline, money } from "@/lib/credit-lines";
import type { SpecialPayments } from "@/lib/special";
import { cn } from "@/lib/utils";

// The Mesita Capital bar (MESITA-7726): the first
// thing on Partner › Capital (MESITA-8162), or on Account while the place is in
// its steps. `view` is that page: it holds the row Request more opens. Prepaid capacity (./CreditBar) is what
// the place sells to its guests; Mesita Capital is what Mesita pays for up
// front, a Mesita Capital purchase. How much of it is in use and how much is free for a
// new Mesita Capital purchase. Server numbers only (business-payments-get's `special`);
// CommercePage draws it, and only when the server sent that block, so with
// the Special gate off there is no such card.
export function SpecialBar({ placeId, view, special, t }: { placeId: string; view: CommerceView; special: SpecialPayments; t: TFunction }) {
  const cap = special.capacity;
  const partial = special.capacity_partial;
  if (!special.lines.some((l) => l.state === "live")) return null;
  // MESITA-7792: while a purchase paid to a former owner is open the server
  // sends no whole figure, so there is no "free" amount and no bar to draw.
  if (!cap) {
    if (!partial) return null;
    return (
      <Card className="flex flex-col gap-3 p-4 sm:p-6" data-special-bar="partial">
        <div className="min-w-0">
          <h2 className={CARD_TITLE_CLASS}>{t("credit.special.bar.title")}</h2>
          <p className="text-muted-foreground mt-0.5 text-ds-subhead">{t("credit.special.bar.sub")}</p>
        </div>
        <p className="text-muted-foreground text-ds-subhead tabular-nums">
          {t("credit.special.bar.heldPartial", { held: money(partial.used_cents, partial.currency), limit: money(partial.limit_cents, partial.currency) })}
        </p>
      </Card>
    );
  }
  const room = headline(cap.limit_cents, cap.used_cents);
  const used = cap.limit_cents > 0 ? Math.min(100, (cap.used_cents / cap.limit_cents) * 100) : 100;
  return (
    <Card className="flex flex-col gap-3 p-4 sm:p-6" data-special-bar>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className={CARD_TITLE_CLASS}>{t("credit.special.bar.title")}</h2>
          <p className="text-muted-foreground mt-0.5 text-ds-subhead">{t("credit.special.bar.sub")}</p>
        </div>
        {special.catalog?.can_request ? (
          <Link href={commerceHref(placeId, view, "special-capacity")} className="border-border hover:bg-muted inline-flex h-[30px] shrink-0 items-center rounded-full border px-4 text-ds-subhead font-semibold">
            {t("credit.bar.requestMore")}
          </Link>
        ) : null}
      </div>
      <p className={cn("text-ds-title-3 font-semibold tabular-nums sm:text-ds-title-2", room.over && "text-destructive")} data-special-value>
        {t(room.over ? "credit.special.bar.over" : "credit.special.bar.left", { amount: money(room.cents, cap.currency) })}
      </p>
      <div className="bg-muted h-3 w-full overflow-hidden rounded-full" aria-hidden>
        <div className={cn("h-full rounded-full", room.over ? "bg-destructive" : "bg-wine")} style={{ width: `${used}%`, minWidth: cap.used_cents > 0 ? "0.75rem" : 0 }} />
      </div>
      <p className="text-muted-foreground text-ds-subhead tabular-nums">
        {t("credit.special.bar.held", { held: money(cap.used_cents, cap.currency), limit: money(cap.limit_cents, cap.currency) })}
      </p>
    </Card>
  );
}
