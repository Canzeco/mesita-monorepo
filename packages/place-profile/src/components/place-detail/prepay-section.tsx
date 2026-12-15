"use client";

import type { ReactNode } from "react";
import { ChevronDown, CreditCard, Lock } from "lucide-react";
import type { PlaceActions } from "../../actions";
import { usePlaceProfileLocale, usePlaceProfileT } from "../../i18n";
import { cn } from "../../lib/cn";
import { GREEN_FADED, OFFERS_PAGE_TONE, prepayRowWords } from "../../lib/offers";
import type { MoneyVoucherKey } from "../../money-state";
import { PrepayHowItWorks } from "./offers-how-it-works";
import type { Checkout } from "./use-offer-checkout";
import type { basketTotals, Product } from "./voucher-basket";
import { CARD, payGetAmounts, UNREAD } from "./voucher-money";

/** PREPAY (MESITA-4710): the four vouchers as rows and the pay bar. A
 *  section of its own, so a page that stacks the sections again can reuse it;
 *  the selection stays in VouchersPane. */
export function PrepaySection({
  products,
  co,
  selected,
  locked,
  count,
  totals,
  failed,
  actions,
  onSelect,
  onPay,
  fine,
}: {
  /** The fine print (in person, never expire, no refund, invoice): inside
   *  the pay bar, under the button (Pato, 2026-12-06, MESITA-6219, D3). */
  fine: ReactNode;
  products: Product[];
  co: Checkout;
  /** The one row the guest picked, or null. */
  selected: MoneyVoucherKey | null;
  locked: boolean;
  count: number;
  totals: ReturnType<typeof basketTotals>;
  /** No offer was read at all (list-vouchers failed, or none came): the
   *  rows stay and a notice offers Retry. */
  failed: boolean;
  actions: PlaceActions | undefined;
  onSelect: (k: MoneyVoucherKey) => void;
  onPay: () => void;
}) {
  const { loading, dim, buyable, catalog, currency, stockOf } = co;
  // The pay button reads in the guest's language (MESITA-5650).
  const t = usePlaceProfileT();
  const locale = usePlaceProfileLocale();
  // MESITA-5300: the place sold all its credit; the rows stay, each Sold out.
  const notice = co.notice ?? (co.soldOutAll ? t("soldOutAll") : null);
  const chosen = selected && count > 0 ? catalog[selected] : undefined;
  // SOLD OUT GOES LAST (Pato, 2026-12-06, MESITA-6219, D6): a pack that
  // can't be bought never sits between two that can. A stable sort.
  const ordered = [...products].sort((a, b) => Number(stockOf(a.key)?.state === "sold_out") - Number(stockOf(b.key)?.state === "sold_out"));
  return (
    <>
      {notice ? (
        <p className={cn(CARD, "text-foreground shrink-0 px-4 py-3 text-sm font-semibold")} role="status" data-offers-notice>
          {notice}
        </p>
      ) : null}
      {/* A FAILED READ KEEPS THE FOUR ROWS (MESITA-5439) and says so, with
          Retry above them (MESITA-6154). */}
      {failed && !loading && actions?.onLoadVouchers ? (
        <p className={cn(CARD, "text-foreground flex shrink-0 items-center justify-between gap-3 px-4 py-3 text-sm")} role="status" data-offers-failed>
          <span>{t("offersLoadFailed")}</span>
          <button type="button" onClick={actions.onLoadVouchers} className="text-foreground min-h-9 shrink-0 font-semibold underline underline-offset-2">
            {t("retry")}
          </button>
        </p>
      ) : null}
      {/* ONE COLUMN OF FOUR LOW ROWS, ONE WAY TO BUY (Pato, 2026-12-04,
          Genesis B3, MESITA-5584: "the catalog is one column of four rows …
          it should feel like buying packs"): Welcome, Small, Medium, Big,
          each a white card. Left, the offer's colour with its name and the
          bonus percent. Middle, "Pay MX$1,000 · Get MX$1,150" and under it
          "MX$1,000 now · +MX$150 in 3 h" (B5: the split on every voucher,
          before the purchase). Right, the pick mark. A tap picks the row,
          one at a time; the bar's button then reads the row's own words. A
          voucher that can't be bought keeps its row, grey, with its word and
          a lock (B2). Two columns of tiles with − n + before (MESITA-5360);
          the server's basket is untouched, the screen sends one line of one. */}
      <section className="shrink-0" aria-label="Offers" data-promos="all">
        {/* THE PLACE'S CREDIT, ONE THIN LINE (Pato, 2026-12-04, Genesis B4,
            MESITA-5599): "MX$4,000 of MX$6,000 credits available", the
            server's amounts, above the rows. No line when the read carries
            none. */}
        {!loading && co.creditLine ? (
          <p className="text-muted-foreground mb-2 px-1 text-xs tabular-nums" data-place-credit>
            {co.creditLine}
          </p>
        ) : null}
        <ul className="flex flex-col gap-4" data-voucher-catalog>
          {ordered.map((p) => {
            const line = catalog[p.key];
            const can = !loading && buyable(p.key);
            const words = line ? prepayRowWords(line, currency, locale) : null;
            const stock = stockOf(p.key);
            const soldOut = stock?.state === "sold_out";
            const blocked = !loading && !can;
            // A voucher this guest can't buy here (not sold out): the grey card.
            const shut = blocked && !soldOut;
            const why = shut ? co.lockWord(p.key).replace(/\.$/, "") : "";
            // The rule: Welcome keeps "Only one per guest"; the others say
            // nothing while they fit (Pato, 2026-12-01, MESITA-5362: "Yes,
            // drop it"; "Few left" went with MESITA-5583, Genesis B4).
            const rules = p.brief ? [t(p.brief)] : [];
            const picked = selected === p.key && can;
            // Three flags, kept apart (MESITA-6429): `selectable` can be
            // picked; a blocked card is shown but never picked; `locked` is a
            // charge in flight.
            const selectable = can && co.live;
            // THE H1 CARD (Pato, 2026-12-08, MESITA-6429: "Pay X / Get Y right
            // now / Get Z in 3 hours", the bonus "bigger", in a black square
            // that says Bonus): the whole card green, the size in capitals,
            // three lines, the square on the right. Sold out fades the green
            // and the square, never the words; a voucher shut here is grey
            // with its reason and a lock. The "Pay X · Get Y" row went.
            const pay = words ? words.payAmount : UNREAD;
            const now = words ? words.now : t("cardNow", { amount: UNREAD });
            const later = words ? words.later : t("cardLater", { amount: UNREAD, wait: UNREAD });
            const pct = words?.pct ?? UNREAD;
            const note = shut ? why : !blocked && rules.length ? rules.join(" · ") : "";
            const label = [p.short, `Pay ${pay}`, now, later, soldOut ? "Sold out" : shut ? why : `${pct} ${t("cardBonus")}`].filter(Boolean).join(", ");
            const tone = shut ? "bg-foreground/10 text-muted-foreground" : soldOut ? GREEN_FADED : OFFERS_PAGE_TONE[p.key];
            const card = (
              <>
                <span className="flex min-w-0 flex-1 flex-col text-base leading-[22px] tabular-nums">
                  <span className="mb-1 text-xs leading-4 font-bold tracking-[0.08em] uppercase">{p.short}</span>
                  <span data-voucher-pay>
                    Pay <b className="font-bold">{pay}</b>
                  </span>
                  <span className="font-bold" data-voucher-now>
                    {now}
                  </span>
                  {later ? (
                    <span className="font-bold" data-voucher-later>
                      {later}
                    </span>
                  ) : null}
                  {note ? (
                    <span className={cn("mt-1 text-[13px] leading-[18px]", shut ? "font-semibold" : "opacity-70")} data-voucher-why={shut || undefined} data-voucher-limit={!shut || undefined}>
                      {note}
                    </span>
                  ) : null}
                </span>
                <span
                  className={cn(
                    "flex size-24 shrink-0 flex-col items-center justify-center gap-1 self-center rounded-[6px] text-white max-[379px]:size-20",
                    shut ? "bg-foreground/20" : soldOut ? "bg-neutral-950/50" : "bg-neutral-950",
                  )}
                  aria-hidden
                  data-offer-bonus
                >
                  {soldOut ? (
                    <span className="px-1 text-center text-[13px] leading-4 font-semibold" data-voucher-stock="sold_out">
                      Sold out
                    </span>
                  ) : shut ? (
                    <Lock className="text-muted-foreground h-6 w-6" strokeWidth={2.5} data-voucher-locked />
                  ) : (
                    <>
                      <span className="text-3xl leading-none font-bold tabular-nums max-[379px]:text-2xl">{pct}</span>
                      <span className="text-[13px] leading-4 font-semibold">{t("cardBonus")}</span>
                    </>
                  )}
                </span>
              </>
            );
            return (
              <li
                key={p.key}
                data-voucher={p.key}
                data-picked={picked || undefined}
                className={cn("overflow-hidden rounded-[10px]", tone, picked && "ring-[3px] ring-neutral-950 ring-inset", shut && dim && "opacity-50")}
              >
                {selectable ? (
                  <button
                    type="button"
                    aria-pressed={picked}
                    aria-label={label}
                    disabled={locked}
                    onClick={() => onSelect(p.key)}
                    className="focus-visible:outline-foreground flex w-full items-center gap-4 rounded-[10px] p-4 text-left focus-visible:outline-2 focus-visible:outline-offset-2 active:opacity-90"
                    data-offer-pick
                  >
                    {card}
                  </button>
                ) : (
                  <div className="flex items-center gap-4 p-4" role="group" aria-label={label}>
                    {card}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      </section>
      <PrepayHowItWorks products={products} co={co} />
      {/* THE PAY BAR, ONE BUTTON (MESITA-5584): sticky at the bottom. With
          no row picked it reads "Select an offer", disabled, ALWAYS, even
          with nothing to buy (Pato, 2026-12-02, MESITA-5439). With a row
          picked it reads the row's own words, "Pay MX$1,000 · Get
          MX$1,150", and one tap opens the confirmation (MESITA-5354). Every
          word on the button is the catalog's, English or Spanish, around the
          row's own two amounts (MESITA-5650). The
          saved card is one quiet line over it; a tap steps to the next card.
          The three sums (To use now · Bonus · You get) and the split
          card | amount button (MESITA-4669) went: the row says both. */}
      {(() => {
        // No bar (still reading, or a page that can't buy): the fine print
        // stays under the list.
        if (loading || !co.live) return <div className="mt-auto pt-2">{fine}</div>;
        const bar = "bg-card border-border sticky bottom-0 z-10 -mx-4 mt-auto -mb-4 flex flex-col gap-1 border-t px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]";
        const green = "flex h-12 w-full items-center justify-center rounded-full bg-[#00D66F] text-base font-semibold tabular-nums text-neutral-950";
        // NOTHING TO PICK (Pato, 2026-12-06, MESITA-6219, D7): a pack is
        // picked on open, so this shows only when none can be bought; solid
        // grey, never a faded green that reads as broken.
        if (count === 0) {
          return (
            <div className={bar} data-offer-pay-bar>
              <button type="button" disabled className="bg-foreground/10 text-muted-foreground flex h-12 w-full items-center justify-center rounded-full text-base font-semibold" data-offer-select>
                {t("selectOffer")}
              </button>
              {fine}
            </div>
          );
        }
        const payDisabled = locked || totals === null || (co.payCards !== undefined && co.payCards.state !== "ready");
        return (
          <div className={bar} data-offer-pay-bar>
            {co.payCards?.state === "error" ? (
              <p className="flex items-center justify-between text-sm" role="alert">
                <span className="text-foreground">{t("cardsLoadFailed")}</span>
                <button type="button" onClick={actions?.onRetryPayCards} className="text-foreground min-h-9 shrink-0 font-semibold underline underline-offset-2">
                  {t("retry")}
                </button>
              </p>
            ) : null}
            {co.payCard && !co.signedOut ? (
              <button
                type="button"
                disabled={!co.canChange || locked}
                onClick={co.nextCard}
                className="text-muted-foreground flex min-h-9 items-center justify-center gap-1.5 self-center px-2 text-sm disabled:cursor-default"
                aria-label={co.canChange ? `Paying with ${co.payCard.label} ending ${co.payCard.last4}. Change card` : `Paying with ${co.payCard.label} ending ${co.payCard.last4}`}
                data-pay-card-line
              >
                <CreditCard className="h-4 w-4 shrink-0" aria-hidden />
                <span className="truncate">
                  {co.payCard.label} •••• {co.payCard.last4}
                </span>
                {co.canChange ? <ChevronDown className="h-4 w-4 shrink-0" aria-hidden /> : null}
              </button>
            ) : null}
            <button type="button" disabled={payDisabled} onClick={onPay} className={cn(green, "hover:bg-[#00c265] disabled:opacity-60")} data-offer-pay>
              {locked ? t("paying") : co.needsCard ? t("addCard") : chosen ? t("payOnly", { pay: payGetAmounts(chosen, currency).pay }) : t("pay")}
            </button>
            {fine}
          </div>
        );
      })()}
    </>
  );
}
