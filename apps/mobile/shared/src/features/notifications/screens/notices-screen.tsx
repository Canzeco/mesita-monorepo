import { useQuery } from "@tanstack/react-query";
import { useT } from "@/lib/i18n/useT";
import { Image } from "expo-image";
import { useState } from "react";
import { useRouter } from "expo-router";
import { Alert, Pressable, ScrollView, StyleSheet, View } from "react-native";

import { PageLoading } from "@/components/page-loading";
import { EmptyState } from "@/components/empty-state";
import { ErrorState } from "@/components/error-state";
import { Text } from "@/components/text";
import { useErrorCopy } from "@/lib/error-copy";
import { ago } from "@/lib/when";
import { buttonHeight, colors, radius, space } from "@/theme";

import { businessWebUrl, openOtherApp } from "@/lib/other-app";
import { answerPlaceOpen, listNotices, type Notice } from "../api";
import i18n from "@/lib/i18n/config";
import { AllowPush, usePushPermission } from "../components/allow-push";
import { noticeSentence } from "../copy";
import { useMarkSeen } from "../seen";

/** The shared button, with this list's padding. */
function Allow({ boxed = false }: { boxed?: boolean }) {
  const permission = usePushPermission();
  if (!permission || permission === "granted") return null;
  return (
    <View style={[styles.allow, boxed && styles.allowPad]}>
      <AllowPush />
    </View>
  );
}

function openNotice(router: ReturnType<typeof useRouter>, row: Notice) {
  const view = row.view;
  if (!view) return;
  if ("reservationId" in view) router.push({ pathname: "/reservations/[id]", params: { id: view.reservationId } });
  // A ticket that ended (MESITA-5236): Pay's QR, as on the web.
  else if ("payCode" in view) router.push("/pay/code");
  // A paid bill (MESITA-5809): its visit's ticket, as on the web.
  else if ("visitId" in view) router.push({ pathname: "/tickets/visit", params: { id: view.visitId } });
  // A paid bill with no visit id: Tickets › Visits (MESITA-6292).
  else if ("visits" in view) router.push({ pathname: "/tickets", params: { tab: "visits" } });
  // A place's Commerce account ended (MESITA-7124): its Commerce page.
  else if ("commercePlaceId" in view) {
    const path = `/business/place/${encodeURIComponent(view.commercePlaceId)}/payments`;
    void openOtherApp(path, businessWebUrl(path));
  }
  // The place they signed for owes (MESITA-7130): what, and paying it.
  else if ("guarantorAccountId" in view) router.push({ pathname: "/me/guarantor", params: { account: view.guarantorAccountId } });
  // A bid that ended, or a won bid's credit (MESITA-6767): the bid's ticket.
  else if ("bidId" in view) router.push({ pathname: "/tickets/bid", params: { id: view.bidId } });
  // Locked credit, and what happened to it since (MESITA-7131).
  else if ("refundId" in view) router.push({ pathname: "/tickets/refund", params: { id: view.refundId } });
  else if ("contact" in view) router.push("/me/contact");
  // Bids opened (MESITA-7607): Send a bid.
  else if ("sendBid" in view) router.push("/pay/bid");
  // Guests reported the place (MESITA-7658): its team answers that it is
  // open. Mesita reads the answer; it changes nothing by itself.
  else if ("reportedPlaceId" in view) {
    const placeId = view.reportedPlaceId;
    Alert.alert(i18n.t("notifications.reportedAsk"), i18n.t("notifications.reportedAskLine"), [
      { text: i18n.t("notifications.reportedNotNow"), style: "cancel" },
      {
        text: i18n.t("notifications.reportedOpen"),
        onPress: () => {
          answerPlaceOpen(placeId).then(
            () => Alert.alert(i18n.t("notifications.reportedThanks")),
            () => Alert.alert(i18n.t("notifications.reportedFailed")),
          );
        },
      },
    ]);
  }
  else router.push({ pathname: "/wallet/place/[id]", params: { id: view.placeId } });
}

export function NoticesScreen() {
  const t = useT();
  const router = useRouter();
  const [now] = useState(() => Date.now());
  const query = useQuery({ queryKey: ["notices"], queryFn: ({ signal }) => listNotices(signal) });
  useMarkSeen(query.data);
  const copy = useErrorCopy(query.error);
  if (query.isPending) return <PageLoading />;
  if (query.isError) {
    return (
      <ErrorState
        title={t("me.notifications.loadFailed")}
        message={t("pay.checkConnection")}
        offline={copy.offline}
        requestId={copy.requestId}
        onRetry={() => void query.refetch()}
      />
    );
  }
  // THE WEB'S LAST ME › NOTIFICATIONS (MESITA-6345, its NotificationsList on
  // a white page): empty is Liked's page (MESITA-6344), Allow above it; rows run edge
  // to edge, a hairline under each, every row one size with a grey View.
  if (query.data.length === 0) {
    return (
      // Liked's empty page (MESITA-6344); Allow stays on top, as on the list.
      <View style={styles.empty}>
        <Allow />
        <EmptyState icon="bell" title={t("me.notifications.empty")} message={t("me.notifications.emptyLine")} />
      </View>
    );
  }
  return (
    <ScrollView style={styles.white}>
      <Allow boxed />
      {query.data.map((row) => (
        <Pressable
          key={row.id}
          accessibilityRole={row.view ? "button" : undefined}
          disabled={!row.view}
          onPress={() => openNotice(router, row)}
          style={({ pressed }) => [styles.row, pressed && styles.pressed]}
        >
          {row.photo ? <Image source={row.photo} style={styles.photo} contentFit="cover" /> : <View style={styles.photo} />}
          <Text role="small" style={styles.words}>
            {noticeSentence(row.kind, row.payload)}{" "}
            <Text role="small" tone="muted">{ago(row.when, now)}</Text>
          </Text>
          {row.view ? (
            <View style={styles.view}>
              <Text role="label">{t("app.label.view")}</Text>
            </View>
          ) : null}
        </Pressable>
      ))}
      {query.data.length >= 40 ? <Text role="caption" tone="muted" style={styles.older}>{t("me.notifications.older")}</Text> : null}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  // White, as every web Me page was (MESITA-4000).
  white: { flex: 1, backgroundColor: colors.paper },
  row: { flexDirection: "row", alignItems: "center", gap: space.md, paddingHorizontal: space.lg, paddingVertical: space.md, borderBottomWidth: 1, borderBottomColor: colors.border },
  pressed: { backgroundColor: colors.fill },
  photo: { width: 44, height: 44, borderRadius: radius.full, backgroundColor: colors.fill },
  words: { flex: 1 },
  view: { height: buttonHeight.small, paddingHorizontal: space.md, borderRadius: radius.full, backgroundColor: colors.fill, alignItems: "center", justifyContent: "center" },
  allow: { gap: space.sm },
  empty: { flex: 1, padding: space.lg, backgroundColor: colors.paper },
  allowPad: { padding: space.lg, borderBottomWidth: 1, borderBottomColor: colors.border },
  older: { textAlign: "center", paddingVertical: space.lg },
});
