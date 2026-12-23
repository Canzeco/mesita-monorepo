"use client";

import Link from "next/link";
import { useState } from "react";
import { TableFoot } from "@/components/place-manage/MonitorFrame";
import { PlainCard, ROW_PAD } from "@/components/place-manage/SettingsRows";
import { StatusBox } from "@/components/place-manage/VoucherBadge";
import { LoadFailed, QUIET_PILL_CLASS } from "@/components/shell/Page";
import { useLanguage, useT } from "@/i18n/useT";
import type { Result } from "@/lib/api/core";
import { listRewardMembers } from "@/lib/api/rewards";
import { attempt } from "@/lib/attempt";
import { day } from "@/lib/format";
import { rewardsError, type RewardMembers } from "@/lib/rewards";
import { rewardsHref } from "@/lib/routes";
import { cn } from "@/lib/utils";

/** Who has the card (MESITA-7708), last visit first, 100 a page. */
export function MembersCard({ placeId, first }: { placeId: string; first: Result<RewardMembers> | null }) {
  const t = useT();
  const { language } = useLanguage();
  const [list, setList] = useState<RewardMembers | null>(first?.ok ? first.data : null);
  const [error, setError] = useState<string | null>(first && !first.ok ? rewardsError(t, first.code) : null);
  const [busy, setBusy] = useState(false);

  async function read(offset: number) {
    if (busy) return;
    setBusy(true);
    setError(null);
    const r = await attempt(listRewardMembers(placeId, offset));
    if (r.ok) {
      // A guest whose visit was counted meanwhile moved up a page: one row each.
      setList((now) => {
        const seen = new Set((offset ? now?.members : null)?.map((m) => m.id));
        return { members: [...(offset ? (now?.members ?? []) : []), ...r.data.members.filter((m) => !seen.has(m.id))], next_offset: r.data.next_offset };
      });
    } else setError(rewardsError(t, r.code));
    setBusy(false);
  }

  return (
    <PlainCard title={t("rewards.label.members")} sub={t("rewards.membersSub")}>
      {!list ? (
        <div className="px-4 pb-5 sm:px-6">
          <LoadFailed inline title={t("rewards.membersError")} message={error} onRetry={() => read(0)} />
        </div>
      ) : list.members.length === 0 ? (
        <div className="border-hairline gap-ds-lg flex flex-col items-center border-t px-6 py-8 text-center">
          <p className="text-ds-muted text-ds-subhead max-w-sm">{t("rewards.noMembers")}</p>
          <Link href={rewardsHref(placeId, "qr")} className={QUIET_PILL_CLASS}>
            {t("rewards.label.openQr")}
          </Link>
        </div>
      ) : (
        <>
          <ul className="divide-hairline border-hairline divide-y border-t">
            {list.members.map((m) => (
              <li key={m.id} className={cn(ROW_PAD, "gap-ds-lg text-ds-subhead flex items-center justify-between")}>
                <div className="min-w-0">
                  <p className="font-semibold break-words">{m.name || t("rewards.guest")}</p>
                  <p className="text-ds-muted text-ds-footnote">
                    {/* The day is already the place's own, so it is printed as it is. */}
                    {m.last_visit_day ? t("rewards.lastVisit", { day: day(m.last_visit_day, "UTC", language) }) : t("rewards.noVisit")}
                  </p>
                </div>
                <div className="gap-ds-md flex shrink-0 flex-wrap items-center justify-end">
                  {m.full ? <StatusBox label={t("rewards.label.full")} color="green" /> : null}
                  <span className="tabular-nums">{t("rewards.short", { n: m.visits, total: m.visits_to_fill })}</span>
                </div>
              </li>
            ))}
          </ul>
          <TableFoot shown={list.members.length} total={list.next_offset === null ? list.members.length : null} more={list.next_offset !== null} busy={busy} error={error} onOlder={() => read(list.next_offset ?? 0)} />
        </>
      )}
    </PlainCard>
  );
}
