import { useQuery } from "@tanstack/react-query";
import { Redirect, type Href } from "expo-router";
import { StyleSheet, View } from "react-native";

import type { StatusTone } from "@/components/badges";
import { Icon } from "@/components/icon";
import { Text } from "@/components/text";
import { useSession } from "@/features/auth";
import { DEFAULT_PLACE_TZ } from "@/generated/shared/lib/place-time";
import { EdgeError } from "@/lib/edge";
import { businessColors as colors, radius, space } from "@/theme";

import { placeHref } from "../access/menu";
import { useBusinessIdentity } from "../access/queries";
import { useBusinessLng, useBusinessT } from "../access/words";
import { listAdvances } from "../monitor/api";
import { day, money } from "../monitor/model";
import { MonitorCard, MonitorEmpty, MonitorPage, TableHead } from "../monitor/monitor-page";
import { PhoneRows } from "../monitor/phone-rows";

const TONE: Record<string, StatusTone> = { selling: "green", sold_out: "blue", paused: "amber", closed: "grey" };
const STATUS: Record<string, string> = { selling: "advances.label.open", sold_out: "advances.label.soldOut", paused: "advances.label.paused", closed: "advances.label.closed" };

/** ACTIVITY › FUNDING (web Advances, MESITA-7762): what Mesita paid the place
 *  ahead for credit it will sell, by bank and outside Stripe. Behind the
 *  `special_vouchers` flag. No period: an old one may still be selling. */
export function AdvancesScreen({ placeId }: { placeId: string }) {
  const { guestId } = useSession();
  const identity = useBusinessIdentity();
  const flags = identity.data?.flags;
  const languageOn = flags?.business_language === true;
  const t = useBusinessT(languageOn);
  const lng = useBusinessLng(languageOn);
  // An identity that failed to read leaves the answer to the server.
  const read = useQuery({ queryKey: ["business", "advances", guestId, placeId], queryFn: () => listAdvances(placeId), enabled: flags ? flags.special_vouchers === true : identity.isError });
  if ((flags && flags.special_vouchers !== true) || (read.error instanceof EdgeError && read.error.code === "not_available")) {
    return <Redirect href={placeHref(placeId, "customers") as Href} />;
  }
  const rows = read.data?.advances ?? [];
  const tz = read.data?.timezone ?? DEFAULT_PLACE_TZ;
  return (
    <MonitorPage tab="advances" t={t} noPeriod pending={read.isPending} error={read.error} refreshing={read.isRefetching} onRefresh={() => void read.refetch()}>
      {rows.length ? (
        <MonitorCard>
          <TableHead title={t("advances.label.advances")} total={rows.length} />
          <Text role="small" tone="muted" style={styles.bank}>
            {t("advances.bank")}
          </Text>
          <PhoneRows
            rows={rows}
            describe={(r) => ({
              key: r.id,
              face: (
                <View style={styles.face}>
                  <Icon name="banknote" size={14} color={colors.muted} />
                </View>
              ),
              name: t("advances.label.forwardSale"),
              sub: t("advances.recordedOn", { date: day(r.recorded_at, tz, lng) }),
              main: r.paid_cents === null ? t("advances.label.formerOwner") : money(r.paid_cents, r.currency),
              status: { label: STATUS[r.status] ? t(STATUS[r.status]) : r.status, tone: TONE[r.status] ?? "grey" },
              lines: [{ label: t("advances.label.creditSold"), value: r.sold_cents === null || r.face_cents === null ? "—" : `${money(r.sold_cents, r.currency)} / ${money(r.face_cents, r.currency)}`, numeric: true }],
            })}
          />
        </MonitorCard>
      ) : (
        <MonitorEmpty text={t("advances.none")} />
      )}
    </MonitorPage>
  );
}

const styles = StyleSheet.create({
  bank: { paddingHorizontal: space.lg, paddingVertical: space.md },
  face: { width: 28, height: 28, borderRadius: radius.full, backgroundColor: colors.fill, alignItems: "center", justifyContent: "center" },
});
