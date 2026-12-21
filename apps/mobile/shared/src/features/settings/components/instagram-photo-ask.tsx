import { useState } from "react";
import { Modal, Pressable, StyleSheet, View } from "react-native";

import { Icon } from "@/components/icon";
import { Text } from "@/components/text";
import { buttonHeight, colors, disabledOpacity, radius, space } from "@/theme";
import { useT } from "@/lib/i18n/useT";

/** The web's Use-your-Instagram-photo ask (MESITA-5342): what happens, then
 *  the guest ticks that the account is theirs; Use photo waits for the tick.
 *  Every word is the catalogs' me.instagram (MESITA-5941). */
const ASK_POINTS = ["me.instagram.ask.0", "me.instagram.ask.1", "me.instagram.ask.2", "me.instagram.ask.3"] as const;

export function InstagramPhotoAsk({
  handle,
  open,
  onConfirm,
  onCancel,
}: {
  handle: string;
  open: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  return (
    <Modal
      visible={open}
      transparent
      animationType="fade"
      onRequestClose={onCancel}
    >
      {/* Mounted only while open, so every ask starts unticked. */}
      {open ? (
        <AskCard handle={handle} onConfirm={onConfirm} onCancel={onCancel} />
      ) : null}
    </Modal>
  );
}

function AskCard({
  handle,
  onConfirm,
  onCancel,
}: {
  handle: string;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const t = useT();
  const [owned, setOwned] = useState(false);
  return (
    <View style={styles.scrim}>
      <View style={styles.card} testID="instagram-photo-ask">
        <Text role="heading">{t("me.instagram.askTitle")}</Text>
        {ASK_POINTS.map((key) => t(key, { handle })).map((point) => (
          <Text key={point} role="small" tone="muted">{`• ${point}`}</Text>
        ))}
        <Pressable
          accessibilityRole="checkbox"
          accessibilityState={{ checked: owned }}
          onPress={() => setOwned((o) => !o)}
          style={styles.own}
          testID="instagram-photo-own"
        >
          <View style={[styles.box, owned && styles.boxOn]}>
            {owned ? (
              <Icon
                name="check"
                size={14}
                strokeWidth={3}
                color={colors.onInk}
              />
            ) : null}
          </View>
          <Text role="small" style={styles.ownText}>
            {t("me.instagram.acknowledge", { handle })}
          </Text>
        </Pressable>
        <View style={styles.row}>
          <Pressable
            accessibilityRole="button"
            onPress={onCancel}
            style={styles.cancel}
          >
            <Text role="strong">{t("me.instagram.cancel")}</Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ disabled: !owned }}
            disabled={!owned}
            onPress={onConfirm}
            style={[styles.use, !owned && styles.useOff]}
            testID="instagram-photo-confirm"
          >
            <Text role="strong" tone="onInk">
              {t("me.instagram.usePhoto")}
            </Text>
          </Pressable>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  scrim: {
    flex: 1,
    backgroundColor: colors.scrim,
    justifyContent: "center",
    padding: space.lg,
  },
  card: {
    backgroundColor: colors.paper,
    borderRadius: radius["2xl"],
    padding: space.lg,
    gap: space.sm,
  },
  own: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: space.sm,
    marginTop: space.sm,
    minHeight: 44,
  },
  box: {
    width: 22,
    height: 22,
    borderRadius: radius.base,
    borderWidth: 2,
    borderColor: colors.ink,
    alignItems: "center",
    justifyContent: "center",
    marginTop: 1,
  },
  boxOn: { backgroundColor: colors.ink },
  ownText: { flex: 1 },
  row: { flexDirection: "row", gap: space.sm, marginTop: space.md },
  cancel: {
    flex: 1,
    minHeight: buttonHeight.main,
    borderRadius: radius.full,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: "center",
    justifyContent: "center",
  },
  use: {
    flex: 1,
    minHeight: buttonHeight.main,
    borderRadius: radius.full,
    backgroundColor: colors.ink,
    alignItems: "center",
    justifyContent: "center",
  },
  useOff: { opacity: disabledOpacity },
});
