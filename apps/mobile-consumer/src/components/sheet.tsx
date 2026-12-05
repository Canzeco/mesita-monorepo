import type { ReactNode } from "react";
import { Modal, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { colors, space } from "@/theme";

type Props = {
  open: boolean;
  /** The system's back. */
  onClose: () => void;
  children: ReactNode;
  /** No padding: a list that lays out its own column, edge to edge. */
  flush?: boolean;
};

/** A FULL-SCREEN SHEET STARTS UNDER THE STATUS BAR, NEVER BEHIND IT (Pato,
 *  2026-12-04, MESITA-5540: "Apply the safe-area inset to the header of
 *  every nested page"). A slide-up Modal covers the whole screen, the clock
 *  and the battery included, so its first line is pushed below them here,
 *  once. This is the only file that writes a full-screen Modal
 *  (lint/layers.mjs): Pay's place list, the bill's Why? and Cancel, and
 *  Profile's Privacy wear it. A transparent Modal is a card over the dimmed
 *  screen and stays where it is written. */
export function Sheet({ open, onClose, children, flush = false }: Props) {
  const insets = useSafeAreaInsets();
  return (
    <Modal visible={open} animationType="slide" onRequestClose={onClose}>
      <View style={[styles.page, { paddingTop: insets.top }]}>
        {flush ? children : <View style={styles.body}>{children}</View>}
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.paper },
  body: { flex: 1, padding: space.lg, gap: space.md },
});
