import { Pressable, ScrollView, StyleSheet, View } from "react-native";

import { ErrorState } from "@/components/error-state";
import { Icon } from "@/components/icon";
import { Skeleton } from "@/components/skeleton";
import { Text } from "@/components/text";
import { useMyProfile } from "@/features/auth";
import { useErrorCopy } from "@/lib/error-copy";
import { useT } from "@/lib/i18n/useT";
import { colors, pressedStyle, radius, space } from "@/theme";

import { welcomeItems, type WelcomeItemId } from "../welcome";

export type WelcomeNav = Record<WelcomeItemId, () => void>;

/** Me › Welcome (Genesis C2, MESITA-5748), the web's WelcomePage: three
 *  rows, each done or to do, each a door to where it is finished: Phone,
 *  Instagram, Profile's photo. Read from the kept profile, so a row turns
 *  done the moment its page saves. Not the auth feature's WelcomeScreen
 *  (the signed-out first screen). */
export function WelcomeListScreen({ nav }: { nav: WelcomeNav }) {
  const t = useT();
  const profile = useMyProfile();
  const copy = useErrorCopy(profile.error);
  if (!profile.data && (profile.isError || profile.fetchStatus === "paused")) {
    return (
      <ErrorState
        title={t("welcome.errorTitle")}
        message={copy.message}
        offline={profile.fetchStatus === "paused" || copy.offline}
        requestId={copy.requestId}
        onRetry={() => void profile.refetch()}
      />
    );
  }
  return (
    <ScrollView style={styles.page} contentContainerStyle={styles.content}>
      <Text role="small" tone="muted">{t("welcome.unlocks")}</Text>
      {profile.data ? (
        <View style={styles.list}>
          {welcomeItems(profile.data).map((item, i) => (
            <Pressable
              key={item.id}
              testID={`welcome-${item.id}`}
              accessibilityRole="button"
              accessibilityLabel={`${t(`welcome.${item.id}`)}, ${item.done ? t("welcome.done") : t("welcome.todo")}`}
              onPress={nav[item.id]}
              style={({ pressed }) => [styles.row, i > 0 && styles.divided, pressed && pressedStyle]}
            >
              <View style={[styles.mark, item.done && styles.markDone]}>
                {item.done ? <Icon name="check" size={12} strokeWidth={3.5} color={colors.onInk} /> : null}
              </View>
              <Text role="label" style={styles.label}>{t(`welcome.${item.id}`)}</Text>
              <Text role="caption" tone="muted">{item.done ? t("welcome.done") : t("welcome.todo")}</Text>
              <Icon strokeWidth={2.25} name="chevron-right" size={16} color={colors.muted} />
            </Pressable>
          ))}
        </View>
      ) : (
        <Skeleton style={styles.loading} />
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.page },
  content: { padding: space.lg, gap: space.md },
  list: { backgroundColor: colors.paper, borderRadius: radius["2xl"], borderWidth: 1, borderColor: colors.border, overflow: "hidden" },
  row: { minHeight: 56, flexDirection: "row", alignItems: "center", gap: space.md, paddingHorizontal: space.lg, paddingVertical: space.md },
  divided: { borderTopWidth: 1, borderTopColor: colors.border },
  mark: { width: 24, height: 24, borderRadius: 12, borderWidth: 1, borderColor: colors.border, alignItems: "center", justifyContent: "center" },
  markDone: { backgroundColor: colors.ink, borderColor: colors.ink },
  label: { flex: 1 },
  loading: { height: 168, borderRadius: radius["2xl"] },
});
