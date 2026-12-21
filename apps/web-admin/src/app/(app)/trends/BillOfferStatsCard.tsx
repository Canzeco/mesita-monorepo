import { ChartBarIcon } from "@phosphor-icons/react/dist/ssr";
import { EmptyState, Notice, SectionCard, Stat } from "@/components/admin-ui";
import type { ActionResult } from "@/lib/action-result";
import type { BillOfferStats } from "../payments/actions";

// THE PAY BILL OFFER, MEASURED (MESITA-5145): the last `window_days` days
// (the server's window, 30 today) of the box that offers Buy Credits on the
// guest's bill, read through admin-bill-offer-stats-get. Nothing here writes.
// The leftover share shows only once the oldest bill-offer purchase is a full
// window old, so a young number never reads as a verdict.

const DAY_MS = 24 * 60 * 60 * 1000;

/** The leftover share has a full window (`windowDays`) behind it. */
function leftoverShareReady(oldest: string | null, windowDays: number, now: Date = new Date()): boolean {
  if (!oldest) return false;
  const t = new Date(oldest).getTime();
  return Number.isFinite(t) && now.getTime() - t >= windowDays * DAY_MS;
}

const days = (n: number) => `${n} ${n === 1 ? "day" : "days"}`;

export function BillOfferStatsCard({ stats }: { stats: ActionResult<{ stats: BillOfferStats }> }) {
  return (
    <SectionCard
      icon={<ChartBarIcon aria-hidden />}
      title="Pay Bill offer"
      subtitle={stats.ok ? `The Buy Credits box on a guest's bill, last ${days(stats.stats.window_days)}.` : "The Buy Credits box on a guest's bill."}
      id="bill-offer-stats"
    >
      {!stats.ok ? (
        <Notice className="mt-ds-lg">Couldn&apos;t load the bill-offer numbers: {stats.error}</Notice>
      ) : (
        <BillOfferBody s={stats.stats} />
      )}
    </SectionCard>
  );
}

function BillOfferBody({ s }: { s: BillOfferStats }) {
  const ready = leftoverShareReady(s.oldest_purchase_at, s.window_days);
  const span = days(s.window_days);
  return (
    <div className="mt-ds-lg flex flex-col gap-ds-md text-ds-subhead" data-admin-bill-offer>
      {s.capped ? (
        <Notice tone="warning">The read hit its ceiling: these counts are a floor, not exact.</Notice>
      ) : null}
      {/* The three counts as stat blocks: three across even at 375 px. */}
      <div className="grid grid-cols-3 gap-ds-md" data-bill-offer-counts>
        <Stat label="Shown" value={s.shown} hint={s.shown === 1 ? "bill" : "bills"} />
        <Stat label="Bought" value={s.bought} />
        <Stat label="Not now" value={s.dismissed} />
      </div>
      {s.bought === 0 ? (
        <div data-bill-offer-empty>
          <EmptyState className="py-ds-sm">No bill-offer purchases yet.</EmptyState>
        </div>
      ) : (
        <>
          <p data-bill-offer-net-cost>
            Net cost to the place per bill-offer purchase:{" "}
            {s.net_cost_share === null ? "—" : `${Math.round(s.net_cost_share * 100)}% of the bill`} (its bonus at menu price, over the bill it paid).
          </p>
          {ready && s.leftover_share !== null ? (
            <p data-bill-offer-leftover>
              Leftover follow-through: {Math.round(s.leftover_share * 100)}% of the leftover came back within {span}.
              {s.review ? " Under half: review the bill box and the tiers." : ""}
            </p>
          ) : (
            <p className="text-ds-muted" data-bill-offer-leftover-wait>
              Leftover follow-through shows once the oldest bill-offer purchase is {span} old.
            </p>
          )}
        </>
      )}
      <p className="text-ds-muted">
        Credit at a place is one shared pot, so follow-through compares each bill-offer guest&apos;s balance at that place right after the bill with what
        they spend there in the next {span}. If fewer than half the leftovers come back, Pato reviews the bill box and the tiers.
      </p>
    </div>
  );
}
