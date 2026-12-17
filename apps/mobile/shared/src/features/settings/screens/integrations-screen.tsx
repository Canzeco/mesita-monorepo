import { ScrollView, StyleSheet } from "react-native";

import { colors, space } from "@/theme";

import { Calendars } from "../components/calendars";

/** The guest's calendars, as Reservations › Calendar has them. */
export function IntegrationsScreen() {
  return (
    <ScrollView style={styles.page} contentContainerStyle={styles.content}>
      <Calendars />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.page },
  content: { padding: space.lg, gap: space.md },
});
