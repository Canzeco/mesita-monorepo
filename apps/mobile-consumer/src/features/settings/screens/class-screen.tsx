import { ScrollView, StyleSheet, View } from "react-native";

import { Button } from "@/components/button";
import { SettingsGroup, SettingsRow } from "@/components/settings-row";
import { Text } from "@/components/text";
import { useMyProfile } from "@/features/auth";
import { colors, radius, space } from "@/theme";
import { useT } from "@/lib/i18n/useT";

export type ClassNav = {
  onInstagram: () => void;
  onCode: () => void;
  onAgency: () => void;
  onExplore: () => void;
};

/** The web Class page: the gold card, then the three ways in. */
export function ClassScreen({ nav }: { nav: ClassNav }) {
  const t = useT();
  const profile = useMyProfile().data;
  const vip = profile?.isVip === true;
  const name = profile?.firstName?.trim() || t("me.class.guest");
  return (
    <ScrollView style={styles.page} contentContainerStyle={styles.content}>
      <View style={styles.card}>
        <Text role="tag" tone="onPhoto">{vip ? "VIP" : "CLASS"}</Text>
        <Text role="title" tone="onPhoto">{vip ? t("me.class.vipName", { name }) : name}</Text>
        <Text role="small" tone="onPhotoSoft">
          {vip ? t("me.class.vipLine") : t("me.class.regularLine")}
        </Text>
      </View>
      {profile && !vip ? (
        <View style={styles.upgrade}>
          <Text role="small" tone="muted">{t("me.class.regularNow")}</Text>
          <Text role="strong">{t("me.class.upgrade")}</Text>
          <SettingsGroup>
            <SettingsRow icon="sparkles" label="Instagram" sub={t("me.class.instagramSub")} onPress={nav.onInstagram} />
            <SettingsRow icon="ticket" label="Invitation code" sub={t("me.class.codeSub")} onPress={nav.onCode} />
          </SettingsGroup>
        </View>
      ) : null}
      {profile && vip ? (
        <View style={styles.upgrade}>
          <Button label="Explore places" onPress={nav.onExplore} />
          {profile.instagramHandle ? (
            <SettingsGroup>
              <SettingsRow icon="sparkles" label="Instagram" sub={`@${profile.instagramHandle}`} onPress={nav.onInstagram} />
            </SettingsGroup>
          ) : null}
        </View>
      ) : null}
      <SettingsGroup>
        <SettingsRow icon="user" label="Bring your people" sub={t("me.class.agencySub")} onPress={nav.onAgency} />
      </SettingsGroup>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.page },
  content: { padding: space.lg, gap: space.lg },
  card: { backgroundColor: colors.ink, borderRadius: radius["2xl"], padding: space.lg, gap: space.sm, borderWidth: 1, borderColor: colors.premierGold },
  upgrade: { gap: space.md, alignSelf: "stretch" },
});
