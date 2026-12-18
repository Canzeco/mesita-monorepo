import { ScrollView, StyleSheet } from "react-native";

import { SettingsGroup, SettingsRow } from "@/components/settings-row";
import { colors, space } from "@/theme";
import { useT } from "@/lib/i18n/useT";
import { openExternal } from "@/lib/open-external";

const EMAIL = "support@mesita.ai";
const INSTAGRAM = "https://instagram.com/mesita.ai";

/** The web Contact page: email, help, and Instagram. */
export function ContactScreen() {
  const t = useT();
  const mail = (subject?: string) => {
    const query = subject ? `?subject=${encodeURIComponent(subject)}` : "";
    void openExternal(`mailto:${EMAIL}${query}`);
  };
  return (
    <ScrollView style={styles.page} contentContainerStyle={styles.content}>
      <SettingsGroup>
        <SettingsRow icon="mail" label={t("settings.label.emailUs")} sub={EMAIL} onPress={() => mail()} />
        <SettingsRow icon="message" label={t("settings.label.getHelp")} sub={t("me.contact.helpSub")} onPress={() => mail("I need help with Mesita")} />
        <SettingsRow icon="sparkles" label="Instagram" sub="@mesita.ai" onPress={() => void openExternal(INSTAGRAM)} />
      </SettingsGroup>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.page },
  content: { padding: space.lg },
});
