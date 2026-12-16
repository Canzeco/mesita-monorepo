import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useT } from "@/lib/i18n/useT";
import { Image } from "expo-image";
import { useState } from "react";
import { useRouter } from "expo-router";
import { Linking, Pressable, ScrollView, StyleSheet, View } from "react-native";

import { Button } from "@/components/button";
import { EmptyState } from "@/components/empty-state";
import { ErrorState } from "@/components/error-state";
import { Skeleton } from "@/components/skeleton";
import { Text } from "@/components/text";
import { useErrorCopy } from "@/lib/error-copy";
import { ago } from "@/lib/when";
import { colors, radius, space } from "@/theme";

import { businessWebUrl, openOtherApp } from "@/lib/other-app";
import { openWebFlow } from "@/lib/open-web-flow";
import { listNotices, type Notice } from "../api";
import { noticeSentence } from "../copy";
import { askForPush, pushPermission, usePhoneLanguages, type PushPermission } from "../push";
import { useMarkSeen } from "../seen";

const permissionKey = ["push-permission"] as const;

/** "Allow notifications" while the phone can still ask; nothing once they are
 *  on; after a no, a line and the phone's Settings (MESITA-5992). */
function Allow({ boxed = false }: { boxed?: boolean }) {
  const t = useT();
  const client = useQueryClient();
  const languages = usePhoneLanguages();
  // Read again whenever the app comes back to the front (from Settings).
  const permission = useQuery({ queryKey: permissionKey, queryFn: () => pushPermission(), staleTime: 0 });
  if (!permission.data || permission.data === "granted") return null;
  if (permission.data === "settings") {
    return (
      <View style={[styles.allow, boxed && styles.allowPad]}>
        <Text role="small" tone="muted">{t("me.notifications.off")}</Text>
        <Button kind="grey" label={t("me.notifications.openSettings")} onPress={() => void Linking.openSettings()} />
      </View>
    );
  }
  // The one place the app asks for notifications (MESITA-5626, ../push.ts),
  // which reports its own failure with a code.
  const allow = () => void askForPush(languages).then((next: PushPermission) => client.setQueryData(permissionKey, next));
  const button = <Button kind="grey" label={t("me.notifications.allow")} onPress={allow} />;
  return boxed ? <View style={styles.allowPad}>{button}</View> : button;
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
  // A failed Premier renewal or its end (MESITA-6472): the place.
  else if ("profileId" in view) router.push({ pathname: "/place/[id]", params: { id: view.profileId } });
  // A Premier year renewing in seven days (MESITA-6471): the renewal toggle.
  else if ("plan" in view) router.push("/me/plan");
  // A place's Premier (Business): in the Mesita Business app, else its web.
  else if ("premierPlaceId" in view) {
    const path = `/business/place/${encodeURIComponent(view.premierPlaceId)}/premier`;
    void openOtherApp(path, businessWebUrl(path));
  }
  // A place's Commerce account ended (MESITA-7124): its Commerce page.
  else if ("commercePlaceId" in view) {
    const path = `/business/place/${encodeURIComponent(view.commercePlaceId)}/payments`;
    void openOtherApp(path, businessWebUrl(path));
  }
  // The place they signed for owes (MESITA-7130): what, and paying it.
  else if ("guarantorAccountId" in view) router.push({ pathname: "/me/guarantor", params: { account: view.guarantorAccountId } });
  // A guest's Premier ended with no take-over (MESITA-6479): Business ›
  // Premier on the web, the normal subscription Checkout, in the sheet.
  // A bid that ended, or a won bid's credit (MESITA-6767): the bid's ticket.
  else if ("bidId" in view) router.push({ pathname: "/tickets/bid", params: { id: view.bidId } });
  // Locked credit, and what happened to it since (MESITA-7131).
  else if ("refundId" in view) router.push({ pathname: "/tickets/refund", params: { id: view.refundId } });
  else if ("contact" in view) router.push("/me/contact");
  else if ("subscribePlaceId" in view) void openWebFlow(`https://business.mesita.ai/places/${encodeURIComponent(view.subscribePlaceId)}/premier`, () => undefined, { delaysMs: [] });
  else router.push({ pathname: "/wallet/place/[id]", params: { id: view.placeId } });
}

export function NoticesScreen() {
  const t = useT();
  const router = useRouter();
  const [now] = useState(() => Date.now());
  const query = useQuery({ queryKey: ["notices"], queryFn: ({ signal }) => listNotices(signal) });
  useMarkSeen(query.data);
  const copy = useErrorCopy(query.error);
  if (query.isPending) return <Skeleton style={styles.fill} />;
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
              <Text role="label">View</Text>
            </View>
          ) : null}
        </Pressable>
      ))}
      {query.data.length >= 40 ? <Text role="caption" tone="muted" style={styles.older}>{t("me.notifications.older")}</Text> : null}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  // White, as every web Me page was (MESITA-4000).
  white: { flex: 1, backgroundColor: colors.paper },
  row: { flexDirection: "row", alignItems: "center", gap: space.md, paddingHorizontal: space.lg, paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: colors.border },
  pressed: { backgroundColor: colors.fill },
  photo: { width: 44, height: 44, borderRadius: 22, backgroundColor: colors.fill },
  words: { flex: 1 },
  view: { height: 32, paddingHorizontal: 14, borderRadius: radius.lg, backgroundColor: colors.fill, alignItems: "center", justifyContent: "center" },
  allow: { gap: space.sm },
  empty: { flex: 1, padding: space.lg, backgroundColor: colors.paper },
  allowPad: { padding: space.lg, borderBottomWidth: 1, borderBottomColor: colors.border },
  older: { textAlign: "center", paddingVertical: space.lg },
});
