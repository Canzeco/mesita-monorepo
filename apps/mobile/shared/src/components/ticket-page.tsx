import type { ReactNode } from "react";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";

import { TaskFoot, type FootButton } from "@/components/task-foot";
import { TaskHeader, type TaskHeaderProps } from "@/components/task-header";
import { Text } from "@/components/text";
import { colors, pressedStyle, space } from "@/theme";

export type TicketLink = { label: string; onPress: () => void };

/** A ticket's page (MESITA-6794): the one header with no steps (the band says
 *  the status, MESITA-6805), the ticket and what happened, quiet links for everything that is not the next thing to do, and
 *  at most two buttons, the next thing first. `whole` is a page with no
 *  ticket to scroll: loading, an error, nothing found. */
export function TicketPage({
  title,
  line,
  onLine,
  onBack,
  links = [],
  buttons = [],
  whole = false,
  children,
}: Pick<TaskHeaderProps, "title" | "line" | "onLine"> & {
  onBack: () => void;
  links?: readonly TicketLink[];
  buttons?: readonly FootButton[];
  whole?: boolean;
  children: ReactNode;
}) {
  return (
    <View style={styles.page}>
      <TaskHeader title={title} line={line} onLine={onLine} back={onBack} />
      {whole ? (
        <View style={styles.page}>{children}</View>
      ) : (
        <ScrollView style={styles.page} contentContainerStyle={styles.body}>
          {children}
          {links.length > 0 ? (
            <View>
              {links.map((link) => (
                <Pressable key={link.label} accessibilityRole="link" onPress={link.onPress} style={({ pressed }) => [styles.link, pressed && pressedStyle]}>
                  <Text role="label" style={styles.center}>{link.label}</Text>
                </Pressable>
              ))}
            </View>
          ) : null}
        </ScrollView>
      )}
      {whole ? null : <TaskFoot buttons={buttons} />}
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.page },
  body: { padding: space.lg, gap: space.md },
  link: { minHeight: 44, justifyContent: "center" },
  center: { textAlign: "center" },
});
