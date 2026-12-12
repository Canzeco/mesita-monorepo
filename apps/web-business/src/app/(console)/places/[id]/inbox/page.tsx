import Link from "next/link";
import { ArrowRightIcon, BankIcon, HandCoinsIcon, TagIcon } from "@phosphor-icons/react/dist/ssr";
import { getBids, getPayouts, getPlacePayments, type PlaceBid } from "@/lib/business-api";
import { flagOn } from "@/lib/identity";
import { onboardSteps, placeOnboarded } from "@/lib/onboarding";
import { getManagePlace } from "@/lib/place-view";
import { placeTabHref } from "@/lib/routes";
import { bidMoney, clockLabel, guestName } from "@/lib/bids";
import { money } from "@/lib/monitor";
import { FOCUS_RING_CLASS } from "@/lib/ui-classes";
import { cn } from "@/lib/utils";

export const dynamic = "force-dynamic";
export const metadata = { title: "Inbox" };

// INBOX (MESITA-6731, Pato 2026-12-11: "Home sends what matters; don't put
// stupid things there"; "you decide what goes in Inbox"). The first menu row
// and where a place opens. Only what needs the owner now, most urgent first:
//
//   1 Live bids     the biggest thing on the page: each live bid, what the
//                   place receives, the credit it owes, time left, and one
//                   wine button to the Bids page's Accept ("there's this live
//                   bid, do you accept it or not?"). Bids flag only.
//   2 Payments      while the place is not onboarded: the step now, one
//                   button to Payments (the steps live there, MESITA-6730).
//   3 Payouts       the last three payouts Stripe lists, linking Payouts.
//
// Never here: Gifts, Visits, Vouchers, Views, Customers (Analytics has them).
// Nothing pending reads one quiet line. Every figure is the server's.

const WINE = "#940543";
const BUTTON = cn(
  "inline-flex h-12 shrink-0 items-center gap-2 rounded-full px-6 text-base font-semibold text-paper transition hover:opacity-90",
  FOCUS_RING_CLASS,
);
const CARD = "bg-card border-border flex flex-col overflow-hidden rounded-2xl border";
const HEAD = "flex items-center gap-2.5 px-5 py-4 text-base font-semibold sm:px-6";
const STEP_TITLE = { stripe: "Connect Stripe", account: "Sign the Credit Account", line: "Request a credit line" } as const;

/** "11 Dec": a payout's day. */
function day(iso: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "" : d.toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
}

export default async function InboxPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const bidsOn = await flagOn("bids");
  const [manage, payments, bids, payouts] = await Promise.all([
    getManagePlace(id),
    getPlacePayments(id),
    bidsOn ? getBids(id) : Promise.resolve(null),
    getPayouts(id),
  ]);

  const live: PlaceBid[] = bids?.ok ? bids.data.live : [];
  const onboarding = manage?.onboarding ?? null;
  const setup = onboarding && !placeOnboarded(onboarding) ? onboardSteps(onboarding, payments.ok ? (payments.data.credit_lines ?? []) : []) : null;
  const stepNow = setup ? (["stripe", "account", "line"] as const).find((k) => setup[k] !== "done") ?? null : null;
  const stepN = stepNow ? (["stripe", "account", "line"] as const).indexOf(stepNow) + 1 : null;
  const recent = payouts.ok && payouts.data.state === "ok" ? payouts.data.payouts.slice(0, 3) : [];
  const nothing = live.length === 0 && !stepNow && recent.length === 0;

  return (
    <div className="flex flex-col gap-6 pb-8">
      {live.length > 0 ? (
        <section className="flex flex-col gap-3" data-inbox-bids>
          <h2 className="flex items-center gap-2 text-xl font-bold">
            <HandCoinsIcon size={24} weight="fill" aria-hidden style={{ color: WINE }} />
            {live.length === 1 ? "A guest is bidding for your place" : `${live.length} guests are bidding for your place`}
          </h2>
          {live.map((b) => (
            <div key={b.id} className="bg-card flex flex-wrap items-center gap-x-8 gap-y-4 rounded-[20px] border-2 px-6 py-5 sm:px-7" style={{ borderColor: WINE }}>
              <div className="flex min-w-0 flex-[1_1_220px] flex-col gap-1">
                <span className="text-xs font-bold" style={{ color: WINE }}>
                  LIVE · {clockLabel(b.seconds_left)} LEFT
                </span>
                <span className="text-xl font-semibold">{guestName(b.guest)}</span>
              </div>
              <div className="flex gap-8">
                <div className="flex flex-col">
                  <span className="text-muted-foreground text-xs font-semibold">You receive</span>
                  <span className="text-status-green-foreground text-xl font-bold tabular-nums">{bidMoney(b.amount_cents, b.currency)}</span>
                </div>
                <div className="flex flex-col">
                  <span className="text-muted-foreground text-xs font-semibold">Credit you owe</span>
                  <span className="text-destructive text-xl font-bold tabular-nums">{bidMoney(b.credit_cents, b.currency)}</span>
                </div>
              </div>
              <Link href={`${placeTabHref(id, "bids")}?open=${encodeURIComponent(b.id)}`} className={BUTTON} style={{ background: WINE }}>
                Accept or pass
                <ArrowRightIcon size={18} weight="bold" aria-hidden />
              </Link>
            </div>
          ))}
        </section>
      ) : null}

      {stepNow && stepN ? (
        <section className={CARD} data-inbox-payments>
          <div className="flex flex-wrap items-center gap-x-6 gap-y-4 px-5 py-5 sm:px-6">
            <div className="flex min-w-0 flex-[1_1_300px] flex-col gap-1">
              <span className="text-xs font-bold" style={{ color: WINE }}>
                SET UP PAYMENTS · STEP {stepN} OF 3
              </span>
              <span className="text-lg font-semibold">{STEP_TITLE[stepNow]}</span>
              <span className="text-muted-foreground text-sm">Then guests can pay you, buy vouchers and bid for your place.</span>
            </div>
            <Link href={placeTabHref(id, "payments")} className={BUTTON} style={{ background: WINE }}>
              <TagIcon size={18} weight="bold" aria-hidden />
              {STEP_TITLE[stepNow]}
            </Link>
          </div>
        </section>
      ) : null}

      {recent.length > 0 ? (
        <section className={CARD} data-inbox-payouts>
          <div className={cn(HEAD, "justify-between")}>
            <span className="flex items-center gap-2.5">
              <BankIcon size={20} aria-hidden />
              Payouts
            </span>
            <Link href={placeTabHref(id, "payouts")} className="text-muted-foreground hover:text-foreground text-sm font-semibold">
              See all
            </Link>
          </div>
          <ul className="border-border divide-border divide-y border-t">
            {recent.map((p) => (
              <li key={p.id} className="flex items-center justify-between gap-4 px-5 py-3.5 text-sm sm:px-6">
                <span className="text-muted-foreground">
                  {day(p.arrival_date ?? p.created)}
                  {p.bank ? ` · ${p.bank}` : ""}
                </span>
                <span className="flex items-center gap-3">
                  <span className="text-muted-foreground capitalize">{p.status.replace(/_/g, " ")}</span>
                  <span className="font-semibold tabular-nums">{money(p.amount_cents, p.currency)}</span>
                </span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {nothing ? <p className="text-muted-foreground text-base">Nothing needs you right now.</p> : null}
    </div>
  );
}
