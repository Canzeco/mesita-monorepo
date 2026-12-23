import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { usePeriod } from "../monitor/period";
import * as WebBrowser from "expo-web-browser";
import { useRouter, type Href } from "expo-router";
import { useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";

import type { StatusTone } from "@/components/badges";
import { DetailSheet } from "@/components/detail-sheet";
import { ErrorState } from "@/components/error-state";
import { Icon } from "@/components/icon";
import { Skeleton } from "@/components/skeleton";
import { StatGrid } from "@/components/stat-grid";
import { Text } from "@/components/text";
import { useSession } from "@/features/auth";
import { useLocale } from "@/lib/i18n/useT";
import { businessColors as colors, disabledOpacity, radius, space } from "@/theme";

import { useBusinessIdentity } from "../access/queries";
import { useBusinessT, type BusinessT } from "../access/words";
import { getPayouts, listMonitor, openPaymentDashboard, paymentsState, type FromMesitaRow, type Payout } from "../monitor/api";
import { day, knownTotal, money, moneyLines, monitorHref, payoutStatus, when } from "../monitor/model";
import { MonitorCard, MonitorEmpty, MonitorPage, TableFoot, TableHead } from "../monitor/monitor-page";
import { PhoneRows, type PhoneRow } from "../monitor/phone-rows";
import { accountLines, accountRowLine } from "../monitor/row-account";
import { ExportButton } from "../monitor/export-button";

/** A payout has no guest: Export reads every payout. */
const NO_FILTER = { id: null, customer: null };

/** Payouts are not tickets: the word is payoutStatus's, only the box is coloured. */
const PAYOUT_TONE: Record<string, StatusTone> = { paid: "green", in_transit: "blue", pending: "amber", failed: "red", canceled: "grey" };

function arrival(p: Payout, t: BusinessT, lng: string): string | null {
  if (!p.arrival_date) return null;
  return t(p.status === "paid" ? "payouts.arrived" : "payouts.arrives", { date: day(p.arrival_date, "UTC", lng) });
}

function Bank({ size }: { size: number }) {
  return (
    <View style={[styles.bank, { width: size, height: size, borderRadius: size / 2 }]}>
      <Icon name="landmark" size={size / 2} color={colors.muted} />
    </View>
  );
}

/** MONITOR › PAYOUTS (web PayoutsPage + Payouts): money Stripe sends to
 *  the place's bank. The payments list is the door (an editor gets the
 *  owner-only card) and gives the place's timezone. */
export function PayoutsScreen({ placeId }: { placeId: string }) {
  const router = useRouter();
  const { guestId } = useSession();
  const languageOn = useBusinessIdentity().data?.flags.business_language === true;
  const t = useBusinessT(languageOn);
  const locale = useLocale();
  const lng = languageOn ? locale : "en";
  const door = useQuery({ queryKey: ["business", "monitor", "payments", guestId, placeId, null, null, "door"], queryFn: () => listMonitor(placeId, "payments", { id: null, customer: null }) });
  const stripe = useQuery({ queryKey: ["business", "payments-state", guestId, placeId], queryFn: () => paymentsState(placeId) });
  // MESITA-6754: payouts created in the period; the balance stays now.
  const period = usePeriod();
  const list = useInfiniteQuery({
    queryKey: ["business", "payouts", guestId, placeId, period],
    // A later page that is not "ok" is an error, as the web's older() makes it:
    // the foot shows it, Older stays to retry, and the count stays "N of more".
    queryFn: async ({ pageParam }) => {
      const r = await getPayouts(placeId, pageParam, period);
      if (pageParam && r.state !== "ok") throw new Error(t("payouts.stripeError"));
      return r;
    },
    initialPageParam: null as string | null,
    getNextPageParam: (last) => (last.state === "ok" ? (last.next ?? undefined) : undefined),
    enabled: door.isSuccess,
  });
  const [openId, setOpenId] = useState<string | null>(null);
  const [opening, setOpening] = useState(false);
  const [openError, setOpenError] = useState<string | null>(null);
  const first = list.data?.pages[0];
  const rows = list.data?.pages.flatMap((p) => (p.state === "ok" ? p.payouts : [])) ?? [];
  const incomplete = list.data?.pages.some((p) => p.state === "ok" && p.incomplete) ?? false;
  const open = openId ? rows.find((p) => p.id === openId) : undefined;
  // The count is every payout Stripe lists, from the first answer (web Payouts).
  const total = first?.state === "ok" ? knownTotal(first.analytics?.listed, rows.length, Boolean(list.hasNextPage)) : null;
  const tz = door.data?.timezone ?? "America/Mexico_City";
  const hasAccount = stripe.data ? stripe.data.hasAccount : false;
  const off = stripe.data ? !stripe.data.takesCards : false;
  const toPayments = () => router.push(monitorHref(placeId, "payments") as Href);

  async function openStripe() {
    setOpening(true);
    setOpenError(null);
    try {
      await WebBrowser.openBrowserAsync(await openPaymentDashboard(placeId));
    } catch (e) {
      setOpenError(e instanceof Error ? e.message : String(e));
    } finally {
      setOpening(false);
    }
  }

  // MESITA-6549/6551: Export on every Monitor page; Payouts adds Open Stripe.
  const action = hasAccount ? (
    <>
      <ExportButton placeId={placeId} kind="payouts" filter={NO_FILTER} name="payouts" timezone={tz} />
      <View style={styles.actionCol}>
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ busy: opening, disabled: opening }}
          disabled={opening}
          onPress={() => void openStripe()}
          style={({ pressed }) => [styles.stripe, (pressed || opening) && styles.dim]}
        >
          <Text role="button" style={styles.onStripe}>
            {opening ? "Opening…" : "Open Stripe"}
          </Text>
          <Icon name="square-arrow-out-up-right" size={16} color={colors.onBusiness} />
        </Pressable>
        {openError ? (
          <Text role="caption" tone="danger" accessibilityRole="alert">
            {openError}
          </Text>
        ) : null}
      </View>
    </>
  ) : undefined;

  return (
    <MonitorPage
      tab="payouts"
      t={t}
      action={action}
      pending={door.isPending || stripe.isPending}
      error={door.error}
      refreshing={list.isRefetching && !list.isFetchingNextPage}
      onRefresh={() => {
        void door.refetch();
        void stripe.refetch();
        void list.refetch();
      }}
    >
      {door.isSuccess ? (
        <>
          {/* MESITA-7160: with no Stripe account now the list says so itself, and
              the payouts of the ones before still show. */}
          {off && hasAccount ? (
            <Text role="small" tone="muted">
              {t("monitor.offStripe")}.{" "}
              <Text role="small" style={styles.link} onPress={toPayments} accessibilityRole="link">
                Turn on in Payments
              </Text>
            </Text>
          ) : null}
          {first?.state === "ok" && first.analytics ? (
            <StatGrid
              stats={[
                { label: "Available", value: moneyLines(first.analytics.available), note: t("monitor.note.available") },
                { label: "Pending", value: moneyLines(first.analytics.pending), note: t("monitor.note.pending") },
                { label: "On the way", value: moneyLines(first.analytics.in_transit), note: t("monitor.note.onTheWay") },
                { label: "Paid out", value: moneyLines(first.analytics.paid), note: t("monitor.note.paidOut") },
              ]}
            />
          ) : null}
          <MonitorCard>
            <TableHead title="Payouts" total={total} />
            {list.isPending ? (
              <View accessibilityLabel="Loading payouts">
                {[0, 1, 2].map((i) => (
                  <View key={i} style={[styles.row, i > 0 && styles.divider]}>
                    <Skeleton style={styles.boneFace} />
                    <View style={styles.flex}>
                      <Skeleton style={styles.boneLine} />
                      <Skeleton style={styles.boneShort} />
                    </View>
                  </View>
                ))}
              </View>
            ) : (list.isError && !list.isFetchNextPageError) || first?.state === "stripe_error" ? (
              <View style={styles.pad}>
                <ErrorState title={t("payouts.failed")} message={list.error?.message ?? t("payouts.stripeError")} onRetry={() => void list.refetch()} />
              </View>
            ) : first?.state === "no_account" ? (
              <View style={styles.offFrame}>
                <Bank size={44} />
                <Text role="small" tone="muted" style={styles.center}>
                  {t("payouts.noAccount")}
                </Text>
                <Pressable accessibilityRole="button" onPress={toPayments} style={({ pressed }) => [styles.business, pressed && styles.dim]}>
                  <Text role="button" style={styles.onStripe}>
                    Payments
                  </Text>
                </Pressable>
              </View>
            ) : rows.length === 0 ? (
              <MonitorEmpty text={t("payouts.empty")} />
            ) : (
              <PhoneRows rows={rows} describe={(p) => payoutRow(p, t, tz, lng, first?.state === "ok" ? first.accounts : undefined)} onOpen={(p) => setOpenId(p.id)} />
            )}
            {/* MESITA-7160: one of the place's Stripe accounts did not answer. */}
            {incomplete ? (
              <Text role="small" tone="muted" style={styles.incomplete} accessibilityRole="alert">
                {t("payouts.incomplete")}
              </Text>
            ) : null}
            {first?.state === "ok" ? (
              <TableFoot
                t={t}
                shown={rows.length}
                total={total}
                more={Boolean(list.hasNextPage) || list.isFetchNextPageError}
                busy={list.isFetchingNextPage}
                error={list.isFetchNextPageError ? t("payouts.stripeError") : null}
                onOlder={() => void list.fetchNextPage()}
              />
            ) : null}
          </MonitorCard>
          <FromMesita rows={first?.from_mesita} t={t} tz={tz} lng={lng} />
        </>
      ) : null}
      {open ? (
        <DetailSheet
          open
          onClose={() => setOpenId(null)}
          face={<Bank size={40} />}
          title={open.bank ?? t("payouts.yourBank")}
          sub={arrival(open, t, lng) ?? undefined}
          figure={money(open.amount_cents, open.currency)}
          struck={open.status === "failed"}
          lines={[
            { label: "Status", value: payoutStatus(open.status) },
            ...(open.created ? [{ label: "Started", value: when(open.created, tz, lng) }] : []),
            ...(open.arrival_date ? [{ label: open.status === "paid" ? "Arrived" : "Arrives", value: day(open.arrival_date, "UTC", lng) }] : []),
            ...(open.failure_message ? [{ label: "Why", value: open.failure_message }] : []),
            ...accountLines(open.account),
          ]}
          id={open.id}
        />
      ) : null}
    </MonitorPage>
  );
}

/** The phone row's grey line (web payoutSub, MESITA-6550): "Started 9 Dec ·
 *  arrives 11 Dec", the start in the place's time, the arrival Stripe's UTC
 *  date. */
function payoutSub(p: Payout, t: BusinessT, tz: string, lng: string): string | null {
  const parts = [
    p.created ? t("payouts.started", { date: day(p.created, tz, lng) }) : null,
    p.arrival_date ? t(p.status === "paid" ? "payouts.arrivedLower" : "payouts.arrivesLower", { date: day(p.arrival_date, "UTC", lng) }) : null,
  ];
  return parts.filter(Boolean).join(" · ") || null;
}

/** One payout as the web's phone row (MESITA-6550/6551): the bank and its
 *  dates on the left, the amount and the status box on the right. */
function payoutRow(p: Payout, t: BusinessT, tz: string, lng: string, accounts: number | undefined): PhoneRow {
  return {
    key: p.id,
    face: <Bank size={28} />,
    name: p.bank ?? t("payouts.yourBank"),
    sub: payoutSub(p, t, tz, lng),
    // Struck only in its sheet, as the web (MESITA-6550).
    main: money(p.amount_cents, p.currency),
    status: { label: payoutStatus(p.status), tone: PAYOUT_TONE[p.status] ?? "grey" },
    lines: accountRowLine(p, accounts),
  };
}

const FROM_TONE: Record<string, StatusTone> = { selling: "green", sold_out: "blue", paused: "amber", closed: "grey" };
const FROM_STATUS: Record<string, string> = {
  selling: "payouts.label.fromMesitaOpen",
  sold_out: "payouts.label.fromMesitaSoldOut",
  paused: "payouts.label.fromMesitaPaused",
  closed: "payouts.label.fromMesitaClosed",
};

/** What Mesita paid the place ahead for a forward sale (web FromMesita,
 *  MESITA-7762): its own card, apart from Stripe's payouts and numbers, only
 *  when the server sent it and there is one. */
function FromMesita({ rows, t, tz, lng }: { rows: FromMesitaRow[] | null | undefined; t: BusinessT; tz: string; lng: string }) {
  if (rows === undefined || rows?.length === 0) return null;
  return (
    <MonitorCard>
      <TableHead title={t("payouts.label.fromMesita")} total={rows?.length ?? null} />
      <Text role="small" tone="muted" style={styles.fromSub} accessibilityRole={rows ? undefined : "alert"}>
        {t(rows ? "payouts.fromMesitaSub" : "payouts.fromMesitaFailed")}
      </Text>
      {rows ? (
        <PhoneRows
          rows={rows}
          describe={(r) => ({
            key: r.id,
            face: <Bank size={28} />,
            name: t("payouts.label.forwardSale"),
            sub: day(r.recorded_at, tz, lng),
            main: money(r.paid_cents, r.currency),
            status: { label: FROM_STATUS[r.status] ? t(FROM_STATUS[r.status]) : r.status, tone: FROM_TONE[r.status] ?? "grey" },
            lines: [
              {
                label: t("payouts.label.creditSold"),
                value: `${money(r.sold_cents, r.currency)} / ${money(r.face_cents, r.currency)}`,
                numeric: true,
              },
            ],
          })}
        />
      ) : null}
    </MonitorCard>
  );
}

const styles = StyleSheet.create({
  fromSub: { paddingHorizontal: space.lg, paddingVertical: space.md },
  bank: { backgroundColor: colors.fill, alignItems: "center", justifyContent: "center" },
  actionCol: { alignItems: "flex-start", gap: space.xs },
  stripe: { height: 44, flexDirection: "row", alignItems: "center", gap: space.sm, paddingHorizontal: 20, borderRadius: radius.full, backgroundColor: colors.stripe },
  business: { height: 44, flexDirection: "row", alignItems: "center", gap: space.sm, paddingHorizontal: 20, borderRadius: radius.full, backgroundColor: colors.business },
  onStripe: { color: colors.onBusiness },
  dim: { opacity: disabledOpacity },
  offFrame: { alignItems: "center", gap: space.md, paddingHorizontal: space.xl, paddingVertical: 48 },
  center: { textAlign: "center" },
  link: { color: colors.ink, textDecorationLine: "underline" },
  pad: { padding: space.lg },
  incomplete: { borderTopWidth: 1, borderTopColor: colors.hairline, paddingHorizontal: space.lg, paddingVertical: space.md },
  /** The loading bones' rows. */
  row: { flexDirection: "row", alignItems: "flex-start", gap: space.md, paddingHorizontal: space.lg, paddingVertical: space.md, minHeight: 56 },
  divider: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
  flex: { flex: 1, minWidth: 0, gap: space.xs },
  boneFace: { width: 32, height: 32, borderRadius: 16 },
  boneLine: { height: 16, width: 128, borderRadius: radius.md },
  boneShort: { height: 12, width: 96, borderRadius: radius.md },
});
