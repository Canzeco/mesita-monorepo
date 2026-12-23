import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useRouter, type Href } from "expo-router";
import { useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";

import { GuestAvatar, VisitBadge } from "@/components/badges";
import { DetailSheet, type DetailLine } from "@/components/detail-sheet";
import { StatGrid } from "@/components/stat-grid";
import { Text } from "@/components/text";
import { useSession } from "@/features/auth";
import { businessColors as colors, radius, shadow, space } from "@/theme";

import { placeHref } from "../access/menu";
import { businessKeys, useCapabilities, useFramePlace } from "../access/queries";
import type { BusinessT } from "../access/words";
import { SetUpPayments } from "../components/set-up-payments";
import { visitsAnalytics, type VisitPart, type VisitRewards } from "../monitor/api";
import { cancelNote, cancelReason, cents, collectedCents, count, isRewardOnly, isSplit, money, rewardText, rowStatus, rowTicket, shortId, when, type MonitorRow } from "../monitor/model";
import { useMonitorList } from "../monitor/monitor-list";
import { MonitorCard, MonitorEmpty, MonitorPage } from "../monitor/monitor-page";
import { guestLine, PhoneRows, RowFace, type PhoneRow, type RowLine } from "../monitor/phone-rows";
import { accountLines, accountRowLine } from "../monitor/row-account";
import { getRewards } from "../rewards/api";

/** The closed row's total: the bill plus the tip, or the shares' sum on a
 *  split bill; nothing yet while the bill is not in. */
function total(row: MonitorRow, t: BusinessT): string {
  if (isRewardOnly(row)) return rewardText(row, t) ?? "—";
  if (isSplit(row)) return money(cents(row, "shares_total_cents"), row.currency);
  if (cancelReason(row, t)) return row.payload.bill_cents == null ? t("monitor.noBill") : money(collectedCents(row), row.currency);
  return row.payload.bill_cents == null ? t("monitor.noBillYet") : money(collectedCents(row), row.currency);
}

function status(row: MonitorRow) {
  const color = rowTicket("visits", row)?.color ?? "grey";
  return { label: isSplit(row) ? `Split · ${cents(row, "shares")}` : rowStatus("visits", row), tone: color };
}

/** MONITOR › VISITS (web visits/page.tsx + VisitRows): every visit, its
 *  status, its total and how it was paid; ?id= and ?customer= filter.
 *
 *  With Rewards on (MESITA-7750) a visit has two parts, its reward and its
 *  bill, and the page follows what the place has:
 *    Payments and Rewards   both parts, and the filter All · Reward · Bill.
 *    Rewards alone          reward visits, with no bill, money or filter.
 *    Payments not activated reward visits once the place has saved its card,
 *                           with the filter, whose Bill is the Activate
 *                           Payments panel; that panel alone before.
 *    Payments alone         bills, as before Rewards. */
export function VisitsScreen({ placeId, id, customer }: { placeId: string; id?: string; customer?: string }) {
  const router = useRouter();
  const client = useQueryClient();
  const { guestId } = useSession();
  const on = useCapabilities(placeId);
  const frame = useFramePlace(placeId);
  const [picked, setPicked] = useState<VisitPart | null>(null);
  const both = on.rewards && on.payments;
  const part = both ? picked : null;
  // An unread place counts as on, as in the frame.
  const waiting = both && frame.data?.onboarded === false;
  const card = useQuery({ queryKey: ["business", "rewards", guestId, placeId], queryFn: ({ signal }) => getRewards(placeId, signal), enabled: waiting });
  const saved = card.data?.settings.saved;
  const locked = waiting && (saved === false || (saved === true && part === "bill"));
  const shown: VisitRewards | undefined = on.rewards ? (both && !waiting ? "both" : "only") : undefined;
  const m = useMonitorList(placeId, "visits", { id, customer }, { rewards: shown, part, ready: !both || (!frame.isPending && (!waiting || (saved === true && !locked))) });
  const { t, lng, first, rows, open, timezone } = m;
  const page = locked
    ? { ...m.pageProps, action: undefined, pending: false, error: null, refreshing: card.isRefetching, onRefresh: () => void card.refetch() }
    : waiting && card.isError && !card.data
      ? { ...m.pageProps, pending: false, error: card.error, refreshing: card.isRefetching, onRefresh: () => void card.refetch() }
      : shown === "only"
        ? {
            ...m.pageProps,
            // The list may have failed because Rewards went off: what the
            // place has is read again with it.
            onRefresh: () => {
              void client.invalidateQueries({ queryKey: businessKeys.identity(guestId) });
              m.pageProps.onRefresh();
            },
          }
        : m.pageProps;
  // One visit by its id is not a part of the list.
  const filter = both && !id && !(waiting && !saved) ? <PartFilter value={part} onPick={setPicked} t={t} /> : null;
  const a = !m.filtered && first ? visitsAnalytics.safeParse(first.analytics) : null;
  return (
    <MonitorPage tab="visits" {...page} above={filter}>
      {locked ? <SetUpPayments t={t} onOpen={() => router.replace(placeHref(placeId, "payments") as Href)} /> : null}
      {first && !locked ? (
        <>
          {a?.success ? (
            <StatGrid
              stats={[
                { label: "Visits", value: count(a.data.visits), note: t(first.rewards ? "monitor.note.visitsWithRewards" : "monitor.note.visits") },
                { label: "Bills", value: money(a.data.billed_cents, first.currency), note: t("monitor.note.bills") },
                { label: "Paid in credit", value: a.data.credit_cents === undefined ? "—" : money(a.data.credit_cents, first.currency), note: t("monitor.note.paidInCredit") },
                { label: "Tips", value: money(a.data.tips_cents, first.currency), note: t("monitor.note.tips") },
              ]}
            />
          ) : null}
          <MonitorCard>
            {m.head}
            {m.banner}
            {rows.length === 0 ? (
              <MonitorEmpty text={m.emptyText} />
            ) : (
              <PhoneRows rows={rows} describe={(row) => visitRow(row, timezone, lng, m.accounts, shown, t)} fresh={(row) => m.fresh.has(row.id)} onOpen={m.openRow} />
            )}
            {m.foot}
          </MonitorCard>
        </>
      ) : null}
      {open ? (
        <DetailSheet
          open
          onClose={m.close}
          face={<GuestAvatar photo={open.customer ? (open.face?.avatar_url ?? null) : null} instagram={open.customer ? (open.face?.instagram ?? false) : false} size={40} />}
          title={open.guest ?? "Deleted guest"}
          badge={<VisitBadge status={status(open)} />}
          sub={[when(open.at, timezone, lng), open.payload.ticket ? `Ticket ${String(open.payload.ticket)}` : null].filter(Boolean).join(" · ")}
          figure={total(open, t)}
          struck={cancelReason(open, t) !== null}
          lines={[...breakdown(open, t), ...accountLines(open.account)]}
          actions={m.actions(open)}
          id={`Visit ${shortId(open.id)}`}
        />
      ) : null}
    </MonitorPage>
  );
}

const PARTS = [null, "reward", "bill"] as const;

/** All · Reward · Bill (web VisitFilter), the system's SegmentedControl. */
function PartFilter({ value, onPick, t }: { value: VisitPart | null; onPick: (part: VisitPart | null) => void; t: BusinessT }) {
  return (
    <View accessibilityRole="radiogroup" accessibilityLabel={t("monitor.visitPart.show")} style={styles.track}>
      {PARTS.map((p) => (
        <Pressable key={p ?? "all"} accessibilityRole="radio" accessibilityState={{ checked: value === p }} onPress={() => onPick(p)} style={[styles.segment, value === p && styles.on]}>
          <Text role="label">{t(`monitor.visitPart.${p ?? "all"}`)}</Text>
        </Pressable>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  track: { flexDirection: "row", padding: space.xs, borderRadius: radius.md, backgroundColor: colors.fill },
  segment: { flex: 1, minHeight: 44, alignItems: "center", justifyContent: "center", borderRadius: radius.sm },
  on: { backgroundColor: colors.paper, boxShadow: shadow.segment },
});

/** The visit sheet's lines (web VisitBreakdown): split, cancelled, or paid. */
function breakdown(row: MonitorRow, t: BusinessT): DetailLine[] {
  const part = (k: string) => (cents(row, k) > 0 ? money(cents(row, k), row.currency) : "—");
  const cashback: DetailLine[] = cents(row, "cashback_cents") > 0 ? [{ label: "Cashback earned", value: part("cashback_cents"), muted: true }] : [];
  const reward = rewardText(row, t);
  const rewardLine: DetailLine[] = reward ? [{ label: t("monitor.visitPart.reward"), value: reward }] : [];
  if (isRewardOnly(row)) return rewardLine;
  if (isSplit(row)) {
    return [
      { label: "Shares", value: String(cents(row, "shares")) },
      { label: "Tip", value: part("tip_cents") },
      ...cashback,
      { label: "Total", value: money(cents(row, "shares_total_cents"), row.currency), strong: true, rule: true },
    ];
  }
  const billed = row.payload.bill_cents != null;
  const bill = billed ? money(cents(row, "bill_cents"), row.currency) : "—";
  const why = cancelReason(row, t);
  if (why) {
    const note = cancelNote(row, t);
    return [
      { label: "Why", value: why },
      ...(note ? [{ label: "Note", value: note, muted: true }] : []),
      { label: "Bill", value: bill },
      { label: "Tip", value: part("tip_cents") },
      { label: "Collected", value: "Nothing", strong: true, rule: true },
    ];
  }
  return [
    ...rewardLine,
    { label: "Bill", value: bill },
    { label: "Tip", value: part("tip_cents") },
    { label: "Outside Mesita", value: part("outside_cents") },
    { label: "Card in Mesita", value: part("card_cents") },
    { label: "Credit in Mesita", value: part("credit_cents") },
    ...cashback,
    { label: "Total", value: billed ? money(collectedCents(row), row.currency) : "—", strong: true, rule: true },
  ];
}

/** One visit as the web's phone row (MESITA-6550/6551): the face, the name
 *  and "#code · when"; the total and the status box on the right; Outside
 *  Mesita, In Mesita · Card, In Mesita · Credit, Tip and ID as lines under it.
 *  With Rewards, Reward and Bill first; or the reward alone, with no money. */
function visitRow(row: MonitorRow, timezone: string, lng: string, accounts: number | undefined, shown: VisitRewards | undefined, t: BusinessT): PhoneRow {
  const reward = rewardText(row, t) ?? "—";
  const id = { label: "ID", value: shortId(row.id), mono: true };
  const split = isSplit(row);
  const dash = (k: string) => (split || cents(row, k) <= 0 ? "—" : money(cents(row, k), row.currency));
  const who = {
    key: row.id,
    face: <RowFace face={row.face} customer={row.customer} />,
    name: row.guest ?? "Deleted guest",
    quiet: !row.customer,
    sub: guestLine(row.customer, when(row.at, timezone, lng)),
  };
  if (shown === "only") return { ...who, main: reward, lines: [...accountRowLine(row, accounts), id] };
  const parts: RowLine[] =
    shown === "both"
      ? [
          { label: t("monitor.visitPart.reward"), value: reward },
          { label: t("monitor.visitPart.bill"), value: row.payload.bill_cents == null ? "—" : money(cents(row, "bill_cents"), row.currency), numeric: true },
        ]
      : [];
  return {
    ...who,
    main: split ? money(cents(row, "shares_total_cents"), row.currency) : row.payload.bill_cents == null ? "—" : money(collectedCents(row), row.currency),
    status: status(row),
    lines: [
      ...parts,
      { label: "Outside Mesita", value: dash("outside_cents"), numeric: true },
      { label: "In Mesita · Card", value: dash("card_cents"), numeric: true },
      { label: "In Mesita · Credit", value: dash("credit_cents"), numeric: true },
      { label: "Tip", value: cents(row, "tip_cents") > 0 ? money(cents(row, "tip_cents"), row.currency) : "—", numeric: true },
      ...accountRowLine(row, accounts),
      id,
    ],
  };
}
