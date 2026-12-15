import { ScrollView, StyleSheet } from "react-native";

import { SettingsGroup, SettingsRow } from "@/components/settings-row";
import { useT } from "@/lib/i18n/useT";
import { colors, space } from "@/theme";

import { Calendars } from "../components/calendars";

/** The guest's calendars, then MCP, which is not ready. */
export function IntegrationsScreen() {
  const t = useT();
  return (
    <ScrollView style={styles.page} contentContainerStyle={styles.content}>
      <Calendars />
      <SettingsGroup>
        <SettingsRow icon="plug" label="MCP" badge="Soon" sub={t("me.integrations.mcpSub")} />
      </SettingsGroup>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.page },
  content: { padding: space.lg, gap: space.md },
});
