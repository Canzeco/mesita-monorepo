import { ScrollView, StyleSheet, View } from "react-native";

import { Button } from "@/components/button";
import { Text } from "@/components/text";
import { openExternal } from "@/lib/open-external";
import { colors, radius, space } from "@/theme";

import { useBusinessIdentity } from "../access/queries";
import { useBusinessT } from "../access/words";

const WEB = "https://business.mesita.ai";

/** A Business page the app does not draw yet (A2 §13: the web stays live
 *  until parity): the page's header, and the same page on the web. */
export function ComingScreen({ title, line, webPath }: { title: string; line: string | null; webPath: string }) {
  const flags = useBusinessIdentity().data?.flags;
  const t = useBusinessT(flags?.business_language === true);
  return (
    <ScrollView style={styles.page} contentContainerStyle={styles.content}>
      <View style={styles.head}>
        <Text role="title" accessibilityRole="header">
          {title}
        </Text>
        {line ? (
          <Text role="body" tone="muted">
            {t(line)}
          </Text>
        ) : null}
      </View>
      <View style={styles.card}>
        <Text role="body">This page is still on the web while the app catches up.</Text>
        <Button label="Open on business.mesita.ai" kind="grey" icon="arrow-up-right" onPress={() => void openExternal(`${WEB}${webPath}`)} />
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.page },
  content: { padding: space.lg, paddingTop: space.xl, gap: space.lg },
  head: { gap: space.xs },
  card: { gap: space.md, padding: space.lg, borderRadius: radius.panel, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.paper },
});
