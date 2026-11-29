import { ChartBarIcon } from "@phosphor-icons/react/dist/ssr";
import { Notice, SectionCard } from "@/components/admin-ui";
import type { ActionResult } from "@/lib/action-result";
import type { BillOfferStats } from "./actions";

// THE PAY BILL OFFER, MEASURED (MESITA-5145): the last 30 days of the box
// that offers a Prepay on the guest's bill, read through
// admin-web-get-bill-offer-stats. Nothing here writes. The leftover share
// shows only once the oldest bill-offer purchase is 30 days old, so a young
// number never reads as a verdict.

const DAY_MS = 24 * 60 * 60 * 1000;

/** The leftover share has a full 30 days behind it. */
export function leftoverShareReady(oldest: string | null, now: Date = new Date()): boolean {
  if (!oldest) return false;
  const t = new Date(oldest).getTime();
  return Number.isFinite(t) && now.getTime() - t >= 30 * DAY_MS;
}

export function BillOfferStatsCard({ stats }: { stats: ActionResult<{ stats: BillOfferStats }> }) {
  return (
    <SectionCard icon={<ChartBarIcon aria-hidden />} title="Pay Bill offer" subtitle="The Prepay box on a guest's bill, last 30 days." id="bill-offer-stats">
      {!stats.ok ? (
        <Notice className="mt-4">Couldn&apos;t load the bill-offer numbers: {stats.error}</Notice>
      ) : (
        <BillOfferBody s={stats.stats} />
      )}
    </SectionCard>
  );
}

function BillOfferBody({ s }: { s: BillOfferStats }) {
  const ready = leftoverShareReady(s.oldest_purchase_at);
  return (
    <div className="mt-4 flex flex-col gap-2 text-sm" data-admin-bill-offer>
      <p className="tabular-nums" data-bill-offer-counts>
        Shown on {s.shown} {s.shown === 1 ? "bill" : "bills"} · bought {s.bought} · Not now {s.dismissed}
      </p>
      {s.bought === 0 ? (
        <p className="text-muted-foreground" data-bill-offer-empty>
          No bill-offer purchases yet
        </p>
      ) : (
        <>
          <p data-bill-offer-net-cost>
            Net cost to the place per bill-offer purchase:{" "}
            {s.net_cost_share === null ? "—" : `${Math.round(s.net_cost_share * 100)}% of the bill`} (its bonus at menu price, over the bill it paid).
          </p>
          {ready && s.leftover_share !== null ? (
            <p data-bill-offer-leftover>
              Leftover follow-through: {Math.round(s.leftover_share * 100)}% of the leftover came back within 30 days.
              {s.review ? " Under half: review the bill box and the tiers." : ""}
            </p>
          ) : (
            <p className="text-muted-foreground" data-bill-offer-leftover-wait>
              Leftover follow-through shows once the oldest bill-offer purchase is 30 days old.
            </p>
          )}
        </>
      )}
      <p className="text-muted-foreground">
        Credit at a place is one shared pot, so follow-through compares each bill-offer guest&apos;s balance at that place right after the bill with what
        they spend there in the next 30 days. If fewer than half the leftovers come back, Pato reviews the bill box and the tiers.
      </p>
    </div>
  );
}
