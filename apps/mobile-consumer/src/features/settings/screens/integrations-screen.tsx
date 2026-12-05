import { ScrollView, StyleSheet } from "react-native";

import { SettingsGroup, SettingsRow } from "@/components/settings-row";
import { colors, space } from "@/theme";
import { useT } from "@/lib/i18n/useT";

/** Calendar opens the guest's own feeds. MCP is not ready. */
export function IntegrationsScreen({ onCalendar }: { onCalendar: () => void }) {
  const t = useT();
  return (
    <ScrollView style={styles.page} contentContainerStyle={styles.content}>
      <SettingsGroup>
        <SettingsRow icon="calendar" label="Calendar" sub={t("me.integrations.calendarSub")} onPress={onCalendar} />
        <SettingsRow icon="plug" label="MCP" badge="Soon" sub={t("me.integrations.mcpSub")} />
      </SettingsGroup>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.page },
  content: { padding: space.lg },
});
