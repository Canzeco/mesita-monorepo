import { StyleSheet, View } from "react-native";

import { CreditBadge, GuestAvatar } from "@/components/badges";
import { DetailSheet } from "@/components/detail-sheet";
import { StatGrid } from "@/components/stat-grid";
import { businessColors as colors } from "@/theme";

import type { BusinessT } from "../access/words";

import { giftsAnalytics } from "../monitor/api";
import { cents, count, money, rowStatus, rowTicket, shortId, when, type MonitorRow } from "../monitor/model";
import { useMonitorList } from "../monitor/monitor-list";
import { MonitorCard, MonitorEmpty, MonitorPage } from "../monitor/monitor-page";
import { guestLine, PhoneRows, RowFace, type PhoneRow } from "../monitor/phone-rows";
import { accountLines, accountRowLine } from "../monitor/row-account";

/** MONITOR › GIFTS (web gifts/page.tsx): credit one guest sent another,
 *  who took it, what it was worth. */
export function GiftsScreen({ placeId, id, customer }: { placeId: string; id?: string; customer?: string }) {
  const m = useMonitorList(placeId, "gifts", { id, customer });
  const { t, lng, first, rows, open, timezone } = m;
  const a = !m.filtered && first ? giftsAnalytics.safeParse(first.analytics) : null;
  return (
    <MonitorPage tab="gifts" {...m.pageProps}>
      {first ? (
        <>
          {a?.success ? (
            <StatGrid
              stats={[
                { label: "Gifts sent", value: count(a.data.gifts), note: t("monitor.note.giftsSent") },
                { label: "Received", value: count(a.data.claimed), note: t("monitor.note.received") },
                { label: "Waiting", value: count(a.data.waiting), note: t("monitor.note.waiting") },
                { label: "Taken back", value: count(a.data.taken_back), note: t("monitor.note.takenBack") },
              ]}
            />
          ) : null}
          <MonitorCard>
            {m.head}
            {m.banner}
            {rows.length === 0 ? <MonitorEmpty text={m.emptyText} /> : <PhoneRows rows={rows} describe={(r) => giftRow(r, t, timezone, lng, m.accounts)} fresh={(r) => m.fresh.has(r.id)} onOpen={m.openRow} />}
            {m.foot}
          </MonitorCard>
        </>
      ) : null}
      {open ? (
        <DetailSheet
          open
          onClose={m.close}
          face={<GuestAvatar photo={open.customer ? (open.face?.avatar_url ?? null) : null} instagram={open.customer ? (open.face?.instagram ?? false) : false} size={40} />}
          title={`${open.guest ?? "Deleted guest"} → ${open.other ?? (open.payload.status === "open" ? t("monitor.notTakenYet") : "—")}`}
          badge={<CreditBadge kind="gift" />}
          sub={when(open.at, timezone, lng)}
          figure={money(cents(open, "amount_cents"), open.currency)}
          lines={[
            { label: "Amount", value: money(cents(open, "amount_cents"), open.currency) },
            { label: "Status", value: rowStatus("gifts", open) },
            ...accountLines(open.account),
          ]}
          actions={m.actions(open)}
          id={shortId(open.id)}
        />
      ) : null}
    </MonitorPage>
  );
}

const FACE = 28;
/** The second face tucks 8 under the first: 28 + 20. */
const PAIR = FACE + 20;

/** One gift as the web's phone row (MESITA-6550/6551): both faces and "Ana
 *  to Luis Mora"; an open link shows a dashed empty face and "not taken
 *  yet" on the grey line; the amount and the status box on the right. */
function giftRow(r: MonitorRow, t: BusinessT, timezone: string, lng: string, accounts: number | undefined): PhoneRow {
  const from = r.guest ?? "Deleted guest";
  const open = !r.other && r.payload.status === "open";
  return {
    key: r.id,
    face: (
      <View style={styles.pair}>
        <RowFace face={r.face} customer={r.customer} size={FACE} />
        <View style={styles.second}>
          {r.other ? <RowFace face={r.other_face} customer={r.other_customer} size={FACE} /> : <View style={styles.dashed} />}
        </View>
      </View>
    ),
    faceWidth: PAIR,
    name: r.other ? t("monitor.giftTo", { from, to: r.other }) : from,
    quiet: !r.customer,
    sub: guestLine(r.customer, open ? t("monitor.notTakenYet") : null, when(r.at, timezone, lng)),
    main: money(cents(r, "amount_cents"), r.currency),
    status: { label: rowStatus("gifts", r), tone: rowTicket("gifts", r)?.color ?? "grey" },
    lines: [...accountRowLine(r, accounts), { label: "ID", value: shortId(r.id), mono: true }],
  };
}

const styles = StyleSheet.create({
  pair: { flexDirection: "row", width: PAIR },
  /** The other face overlaps by 8, ringed in the card's white. */
  second: { marginLeft: -10, marginTop: -2, borderRadius: FACE / 2 + 2, borderWidth: 2, borderColor: colors.paper },
  dashed: { width: FACE, height: FACE, borderRadius: FACE / 2, borderWidth: 1, borderStyle: "dashed", borderColor: colors.border, backgroundColor: colors.paper },
});
