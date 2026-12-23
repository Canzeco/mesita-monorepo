import { useInfiniteQuery } from "@tanstack/react-query";
import { usePeriod } from "./period";
import { useRouter, type Href } from "expo-router";
import { useState } from "react";

import type { DetailAction } from "@/components/detail-sheet";
import { FilterBanner } from "@/components/filter-banner";
import { useSession } from "@/features/auth";
import { useLocale } from "@/lib/i18n/useT";

import { useBusinessIdentity } from "../access/queries";
import { useBusinessT } from "../access/words";
import { listMonitor, type MonitorCursor, type MonitorFilter, type VisitPart, type VisitRewards } from "./api";
import { ExportButton } from "./export-button";
import { useLiveRefresh } from "./live";
import { customerParam, knownTotal, monitorHref, rowActions, serverTotal, shortId, TABLE_TITLE, uuidParam, type MonitorKind, type MonitorRow } from "./model";
import { TableFoot, TableHead } from "./monitor-page";

/** One Monitor kind's list (web MonitorList / VisitRows): the pages, the
 *  ?id= / ?customer= filter, the open row, the Export top right, the table's
 *  head (title and count) and foot ("Showing N of M", Older) and the live
 *  re-read on the place's events. A filter to one row opens it, as on
 *  the web. */
export function useMonitorList(placeId: string, kind: MonitorKind, params: { id?: string; customer?: string }, visits: { rewards?: VisitRewards; part?: VisitPart | null; ready?: boolean } = {}) {
  const filter: MonitorFilter = { id: uuidParam(params.id), customer: customerParam(params.customer), rewards: visits.rewards, part: visits.part };
  const router = useRouter();
  const { guestId } = useSession();
  const languageOn = useBusinessIdentity().data?.flags.business_language === true;
  const t = useBusinessT(languageOn);
  const locale = useLocale();
  const lng = languageOn ? locale : "en";
  // MESITA-6754: the rows follow the Analytics period.
  const period = usePeriod();
  const list = useInfiniteQuery({
    queryKey: ["business", "monitor", kind, guestId, placeId, filter.id, filter.customer, period, filter.rewards, filter.part],
    queryFn: ({ pageParam }) => listMonitor(placeId, kind, { ...filter, period }, pageParam),
    enabled: visits.ready !== false,
    initialPageParam: null as MonitorCursor,
    getNextPageParam: (last) => last.next ?? undefined,
  });
  const fresh = useLiveRefresh(placeId, list.data, () => list.refetch(), (d) => d?.pages.flatMap((p) => p.rows.map((r) => r.id)) ?? []);
  const first = list.data?.pages[0];
  const rows = list.data?.pages.flatMap((p) => p.rows) ?? [];
  const [openId, setOpenId] = useState<string | null>(null);
  const [closedDeep, setClosedDeep] = useState(false);
  const wanted = filter.id?.toLowerCase() ?? null;
  const deep = wanted && !closedDeep ? (rows.find((r) => r.id.toLowerCase() === wanted) ?? (rows.length === 1 ? rows[0] : null)) : null;
  const open = openId ? rows.find((r) => r.id === openId) : (deep ?? undefined);
  const filtered = Boolean(filter.id || filter.customer);
  const guest = filter.customer ? (rows.find((r) => r.customer === filter.customer)?.guest ?? t("monitor.thisGuest")) : null;
  const page = kind === "payments" ? "card-payments" : kind;
  const go = (href: string) => router.push(href as Href);
  // Nor does a list with reward visits: the number counts bills.
  // A later page carries no numbers: the first page's say the count.
  const total = knownTotal(first?.rewards ? null : serverTotal(kind, first?.analytics), rows.length, Boolean(list.hasNextPage));

  return {
    t,
    lng,
    list,
    first,
    rows,
    open,
    filtered,
    fresh,
    timezone: first?.timezone ?? "America/Mexico_City",
    /** MESITA-7160: how many Commerce accounts the place has had. */
    accounts: first?.accounts,
    openRow: (row: MonitorRow) => setOpenId(row.id),
    close: () => {
      setOpenId(null);
      setClosedDeep(true);
    },
    actions: (row: MonitorRow): DetailAction[] => rowActions(placeId, kind, row).map((a) => ({ label: a.label, icon: a.icon, onPress: () => go(a.href) })),
    banner: filtered ? (
      <FilterBanner
        sentence={filter.id ? t(`monitor.showingId.${kind}`, { id: shortId(filter.id) }) : t(`monitor.showingGuest.${kind}`, { guest })}
        onClear={() => router.replace(monitorHref(placeId, page) as Href)}
      />
    ) : null,
    emptyText: filtered ? t("monitor.emptyFiltered") : t(filter.part === "reward" ? "monitor.visitPart.emptyReward" : filter.part === "bill" ? "monitor.visitPart.emptyBill" : `monitor.empty.${kind}`),
    head: <TableHead title={TABLE_TITLE[kind]} total={total} />,
    foot: (
      <TableFoot
        t={t}
        shown={rows.length}
        total={total}
        more={Boolean(list.hasNextPage)}
        busy={list.isFetchingNextPage}
        error={list.isFetchNextPageError ? (list.error?.message ?? null) : null}
        onOlder={() => void list.fetchNextPage()}
      />
    ),
    pageProps: {
      t,
      action: <ExportButton placeId={placeId} kind={kind} filter={filter} name={kind} />,
      pending: list.isPending,
      error: list.isFetchNextPageError ? null : list.error,
      refreshing: list.isRefetching && !list.isFetchingNextPage,
      onRefresh: () => void list.refetch(),
    },
  };
}

