import { useInfiniteQuery } from "@tanstack/react-query";
import { usePeriod } from "../monitor/period";
import { useRouter, type Href } from "expo-router";
import { useState } from "react";

import { GuestAvatar } from "@/components/badges";
import { DetailSheet } from "@/components/detail-sheet";
import { FilterBanner } from "@/components/filter-banner";
import { StatGrid } from "@/components/stat-grid";
import { useSession } from "@/features/auth";
import { useLocale } from "@/lib/i18n/useT";

import { useBusinessIdentity, useCapabilities } from "../access/queries";
import { useBusinessT } from "../access/words";
import { listCustomers, type CustomerRow } from "../monitor/api";
import { ExportButton } from "../monitor/export-button";
import { useLiveRefresh } from "../monitor/live";
import { count, customerLabel, customerParam, customerListHref, knownTotal, monitorHref, money, when } from "../monitor/model";
import { MonitorCard, MonitorEmpty, MonitorPage, TableFoot, TableHead } from "../monitor/monitor-page";
import { ReportGuest } from "../monitor/report-guest";
import { guestLine, PhoneRows, RowFace, type PhoneRow } from "../monitor/phone-rows";

/** MONITOR › CUSTOMERS (web-business customers/page.tsx + CustomersList):
 *  guests with money rows here, what the place owes each; ?id= shows one. */
export function CustomersScreen({ placeId, customerId }: { placeId: string; customerId?: string }) {
  const customer = customerParam(customerId);
  const router = useRouter();
  const { guestId } = useSession();
  const languageOn = useBusinessIdentity().data?.flags.business_language === true;
  const t = useBusinessT(languageOn);
  // MESITA-7700 (the web's customerColumns): no money figure and no link to a
  // money list while Payments is off.
  const paymentsOn = useCapabilities().payments;
  const locale = useLocale();
  const lng = languageOn ? locale : "en";
  // MESITA-6754: the guests seen in the period; what each is owed stays now.
  const period = usePeriod();
  const list = useInfiniteQuery({
    queryKey: ["business", "customers", guestId, placeId, customer, period],
    queryFn: ({ pageParam }) => listCustomers(placeId, customer, pageParam, false, period),
    initialPageParam: null as Parameters<typeof listCustomers>[2],
    getNextPageParam: (last) => last.next ?? undefined,
  });
  const fresh = useLiveRefresh(placeId, list.data, () => list.refetch(), (d) => d?.pages.flatMap((p) => p.rows.map((r) => r.customer)) ?? []);
  const first = list.data?.pages[0];
  const rows = list.data?.pages.flatMap((p) => p.rows) ?? [];
  const [openKey, setOpenKey] = useState<string | null>(null);
  // Filtered to one guest, their card opens by itself, as on the web.
  const [closedAuto, setClosedAuto] = useState(false);
  // MESITA-7148: the report's form takes the guest's figures' place.
  const [reporting, setReporting] = useState(false);
  const shownKey = openKey ?? (customer && rows.length === 1 && !closedAuto ? rows[0].customer : null);
  const open = shownKey ? rows.find((r) => r.customer === shownKey) : undefined;
  const tz = first?.timezone ?? "America/Mexico_City";
  const go = (href: string) => router.push(href as Href);
  // The server counts every customer on every read (the guest filter too).
  const total = first ? knownTotal(first.count, rows.length, Boolean(list.hasNextPage)) : null;

  return (
    <MonitorPage
      tab="customers"
      t={t}
      action={<ExportButton placeId={placeId} kind="customers" filter={{ id: customer, customer: null }} name="customers" paymentsOn={paymentsOn} />}
      pending={list.isPending}
      error={list.error}
      refreshing={list.isRefetching && !list.isFetchingNextPage}
      onRefresh={() => void list.refetch()}
    >
      {first ? (
        <>
          {first.analytics && paymentsOn ? (
            <StatGrid
              stats={[
                { label: "Customers", value: count(first.analytics.customers), note: t("monitor.note.customers") },
                { label: "Visits", value: count(first.analytics.visits), note: t("monitor.note.customerVisits") },
                { label: "Spent", value: money(first.analytics.spent_cents, first.currency), note: t("monitor.note.spent") },
                { label: "You owe", value: money(first.analytics.owed_cents, first.currency), note: t("monitor.note.owe") },
              ]}
            />
          ) : null}
          <MonitorCard>
            <TableHead title="Customers" total={total} />
            {customer ? (
              <FilterBanner sentence={t("customers.showing", { guest: rows[0]?.guest ?? t("customers.oneGuest") })} onClear={() => router.replace(monitorHref(placeId, "customers") as Href)} />
            ) : null}
            {rows.length === 0 ? (
              <MonitorEmpty text={customer ? t("customers.guestEmpty") : t("customers.empty")} />
            ) : (
              <PhoneRows rows={rows} describe={(c) => customerRow(c, tz, lng, paymentsOn)} fresh={(c) => fresh.has(c.customer)} onOpen={(c) => setOpenKey(c.customer)} />
            )}
            <TableFoot
              t={t}
              shown={rows.length}
              total={total}
              more={Boolean(list.hasNextPage)}
              busy={list.isFetchingNextPage}
              error={list.isFetchNextPageError ? (list.error?.message ?? null) : null}
              onOlder={() => void list.fetchNextPage()}
            />
          </MonitorCard>
        </>
      ) : null}
      {open ? (
        <DetailSheet
          open
          onClose={() => {
            setOpenKey(null);
            setClosedAuto(true);
            setReporting(false);
          }}
          face={<GuestAvatar photo={open.face?.avatar_url ?? null} instagram={open.face?.instagram ?? false} size={40} />}
          title={open.guest}
          sub={`${customerLabel(open.customer)} · ${t("customers.lastSeen", { when: when(open.last_seen, tz, lng) })}`}
          figure={reporting || !paymentsOn ? undefined : money(open.spent_cents, open.currency)}
          lines={reporting ? [] : [
            { label: "Liked", value: open.saved ? "Yes" : "No" },
            ...(paymentsOn
              ? [
                  { label: "Visits", value: count(open.visits) },
                  { label: "Spent", value: money(open.spent_cents, open.currency) },
                  { label: "Credit (you owe)", value: money(open.owed_cents, open.currency) },
                  { label: "Vouchers", value: count(open.vouchers) },
                ]
              : []),
          ]}
          actions={reporting ? [] : [
            ...(paymentsOn
              ? [
                  { label: "Visits", icon: "receipt" as const, onPress: () => go(customerListHref(placeId, "visits", open.customer)) },
                  { label: "Vouchers", icon: "ticket" as const, onPress: () => go(customerListHref(placeId, "vouchers", open.customer)) },
                ]
              : []),
            { label: t("common.label.clicks"), icon: "eye" as const, onPress: () => go(customerListHref(placeId, "views", open.customer)) },
            ...(paymentsOn
              ? [
                  { label: "Gifts", icon: "gift" as const, onPress: () => go(customerListHref(placeId, "gifts", open.customer)) },
                  { label: "Card payments", icon: "card" as const, onPress: () => go(customerListHref(placeId, "card-payments", open.customer)) },
                ]
              : []),
            { label: t("customers.report"), icon: "flag" as const, onPress: () => setReporting(true) },
          ]}
        >
          {reporting ? <ReportGuest placeId={placeId} customer={open.customer} t={t} onBack={() => setReporting(false)} /> : null}
        </DetailSheet>
      ) : null}
    </MonitorPage>
  );
}

/** One guest as the web's phone row (MESITA-6550/6551): "#code · last
 *  seen" under the name, the credit they hold on the right, then Liked,
 *  Visits, Spent and Vouchers. */
function customerRow(c: CustomerRow, timezone: string, lng: string, paymentsOn: boolean): PhoneRow {
  return {
    key: c.customer,
    face: <RowFace face={c.face} customer={c.customer} />,
    name: c.guest,
    sub: guestLine(c.customer, when(c.last_seen, timezone, lng)),
    ...(paymentsOn ? { main: money(c.owed_cents, c.currency) } : {}),
    lines: [
      { label: "Liked", value: c.saved ? "Yes" : "—" },
      ...(paymentsOn
        ? [
            { label: "Visits", value: String(c.visits), numeric: true },
            { label: "Spent", value: money(c.spent_cents, c.currency), numeric: true },
            { label: "Vouchers", value: String(c.vouchers), numeric: true },
          ]
        : []),
    ],
  };
}

