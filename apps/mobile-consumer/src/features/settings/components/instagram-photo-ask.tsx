import { useState } from "react";
import { Modal, Pressable, StyleSheet, View } from "react-native";

import { Icon } from "@/components/icon";
import { Text } from "@/components/text";
import { PHOTO_ASK_ACKNOWLEDGE, PHOTO_ASK_POINTS } from "@/features/identity";
import { colors, radius, space } from "@/theme";
import { useT } from "@/lib/i18n/useT";

/** The web's Use-your-Instagram-photo ask (MESITA-5342): what happens, then
 *  the guest ticks that the account is theirs; Use photo waits for the tick. */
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
        {PHOTO_ASK_POINTS(handle).map((point) => (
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
            {PHOTO_ASK_ACKNOWLEDGE(handle)}
          </Text>
        </Pressable>
        <View style={styles.row}>
          <Pressable
            accessibilityRole="button"
            onPress={onCancel}
            style={styles.cancel}
          >
            <Text role="strong">Cancel</Text>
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
              Use photo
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
    borderRadius: 6,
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
    minHeight: 48,
    borderRadius: 24,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: "center",
    justifyContent: "center",
  },
  use: {
    flex: 1,
    minHeight: 48,
    borderRadius: 24,
    backgroundColor: colors.ink,
    alignItems: "center",
    justifyContent: "center",
  },
  useOff: { opacity: 0.4 },
});
