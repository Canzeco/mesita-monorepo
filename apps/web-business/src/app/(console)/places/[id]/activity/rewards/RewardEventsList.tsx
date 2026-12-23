"use client";

// The Monitor pattern's one table over a place's reward events (MESITA-7750).
// The row says everything there is, so it opens nothing.

import { useState } from "react";
import { GuestAvatar } from "@/components/place-manage/GuestAvatar";
import { knownTotal, MonitorCard, MonitorEmpty, TableFoot, TableHead } from "@/components/place-manage/MonitorFrame";
import { MonitorTable } from "@/components/place-manage/MonitorTable";
import { useT } from "@/i18n/useT";
import { listRewardEvents } from "@/lib/api/rewards";
import { attempt } from "@/lib/attempt";
import type { MonitorPeriod } from "@/lib/monitor-period";
import { REWARD_EVENT_COLUMNS, rewardEventGuest, type RewardEventRow, type RewardEventsPage } from "@/lib/reward-events";
import { rewardsHref } from "@/lib/routes";

function Guest({ row, sub }: { row: RewardEventRow; sub?: string | null }) {
  return (
    <span className="flex items-start gap-3 lg:items-center">
      <GuestAvatar face={null} size={32} />
      <span className="flex min-w-0 flex-col">
        <span className="font-semibold break-words lg:max-w-[16rem] lg:truncate">{rewardEventGuest(row)}</span>
        {sub ? <span className="text-muted-foreground text-ds-caption-1 break-words tabular-nums">{sub}</span> : null}
      </span>
    </span>
  );
}

export function RewardEventsList({ placeId, period, initial }: { placeId: string; period: MonitorPeriod; initial: RewardEventsPage }) {
  const t = useT();
  const [rows, setRows] = useState(initial.rows);
  const [next, setNext] = useState(initial.next);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const total = knownTotal(initial.total, rows.length, next !== null);

  async function older() {
    if (next === null || busy) return;
    setBusy(true);
    setError(null);
    const r = await attempt(listRewardEvents(placeId, period, next));
    setBusy(false);
    if (!r.ok) return setError(r.error);
    setRows((all) => [...all, ...r.data.rows]);
    setNext(r.data.next);
  }

  return (
    <MonitorCard>
      <TableHead title={t("tabs.label.rewards")} total={total} />
      {rows.length === 0 ? (
        <MonitorEmpty text={t(period === "all" ? "rewards.eventsEmpty" : "rewards.eventsEmptyPeriod")} link={{ href: rewardsHref(placeId, "card"), label: t("rewards.label.openRewards") }} />
      ) : (
        <MonitorTable
          rows={rows}
          rowKey={(r) => String(r.id)}
          guestLabel="Guest"
          guest={(r, sub) => <Guest row={r} sub={sub} />}
          columns={REWARD_EVENT_COLUMNS}
          timezone={initial.timezone}
        />
      )}
      <TableFoot shown={rows.length} total={total} more={next !== null} busy={busy} error={error} onOlder={() => void older()} />
    </MonitorCard>
  );
}
