import { useQuery } from "@tanstack/react-query";
import { useT } from "@/lib/i18n/useT";
import { Image } from "expo-image";
import { useState } from "react";
import { useRouter } from "expo-router";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";

import { Button } from "@/components/button";
import { ErrorState } from "@/components/error-state";
import { Skeleton } from "@/components/skeleton";
import { Text } from "@/components/text";
import { useErrorCopy } from "@/lib/error-copy";
import { report } from "@/lib/report";
import { colors, space } from "@/theme";

import { listNotices, type Notice } from "../api";
import { noticeSentence } from "../copy";
import { askForPush, usePhoneLanguages } from "../push";
import { useMarkSeen } from "../seen";
import { shortAgo } from "../when";

function openNotice(router: ReturnType<typeof useRouter>, row: Notice) {
  const view = row.view;
  if (!view) return;
  if ("reservationId" in view) router.push({ pathname: "/reservations/[id]", params: { id: view.reservationId } });
  // A ticket that ended (MESITA-5236): Pay's QR, as on the web.
  else if ("payCode" in view) router.push("/pay/code");
  // A paid bill (MESITA-5809): its visit's ticket, as on the web.
  else if ("visitId" in view) router.push({ pathname: "/me/visit", params: { id: view.visitId } });
  else router.push({ pathname: "/wallet/place/[id]", params: { id: view.placeId } });
}

export function NoticesScreen() {
  const t = useT();
  const router = useRouter();
  const languages = usePhoneLanguages();
  // The one place the app asks for notifications (MESITA-5626, ../push.ts).
  const allow = () => void askForPush(languages).catch((err) => report(err, { name: "push_register" }));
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
  if (query.data.length === 0) {
    return (
      <ScrollView contentContainerStyle={styles.page}>
        <Text role="body">{t("me.notifications.empty")}</Text>
        <Button label="Find a place" onPress={() => router.push("/")} />
        <Button kind="secondary" label="Allow notifications" onPress={allow} />
      </ScrollView>
    );
  }
  return (
    <ScrollView contentContainerStyle={styles.page}>
      <Button kind="secondary" label="Allow notifications" onPress={allow} />
      {query.data.map((row) => (
        <View key={row.id} style={styles.row}>
          {row.photo ? <Image source={row.photo} style={styles.photo} contentFit="cover" /> : <View style={styles.photo} />}
          <View style={styles.words}>
            <Text role="body">{[noticeSentence(row.kind, row.payload), shortAgo(row.when, now)].filter(Boolean).join(" ")}</Text>
          </View>
          {row.view ? (
            <Pressable accessibilityRole="button" onPress={() => openNotice(router, row)} style={styles.view}>
              <Text role="label">View</Text>
            </Pressable>
          ) : null}
        </View>
      ))}
      {query.data.length >= 40 ? <Text role="caption" tone="muted" style={styles.older}>{t("me.notifications.older")}</Text> : null}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  page: { padding: space.lg, gap: space.md },
  row: { gap: space.sm, flexDirection: "row", alignItems: "center" },
  photo: { width: 44, height: 44, borderRadius: 22, backgroundColor: colors.fill },
  words: { flex: 1, gap: 2 },
  view: { minHeight: 32, paddingHorizontal: space.md, borderRadius: 8, backgroundColor: colors.fill, alignItems: "center", justifyContent: "center" },
  older: { textAlign: "center", paddingVertical: space.lg },
});
