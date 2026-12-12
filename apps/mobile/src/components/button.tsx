import * as Haptics from "expo-haptics";
import { Pressable, StyleSheet } from "react-native";

import { Icon, type IconName } from "@/components/icon";
import { usePalette } from "@/components/palette";
import { Spinner } from "@/components/spinner";
import { Text } from "@/components/text";
import { disabledOpacity, pressedStyle, radius, type Palette } from "@/theme";

type Props = {
  label: string;
  icon?: IconName;
  onPress: () => void;
  /** grey: the web's quiet bg-muted button (Me pages' Change, Remove, Cancel). */
  kind?: "primary" | "secondary" | "grey" | "quiet" | "danger";
  busy?: boolean;
  disabled?: boolean;
  /** The web's default Button: 44 tall, fully round, px 24 (EmptyState's action). */
  pill?: boolean;
  testID?: string;
};

export function Button({ label, icon, onPress, kind = "primary", busy = false, disabled = false, pill = false, testID }: Props) {
  const palette = usePalette();
  const off = busy || disabled;
  const ink = kind === "primary" || kind === "danger" ? "onInk" : "ink";
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: off, busy }}
      disabled={off}
      testID={testID}
      onPress={() => {
        void Haptics.selectionAsync().catch(() => undefined);
        onPress();
      }}
      style={({ pressed }) => [styles.box, styles[kind], fillOf(kind, palette), pill && styles.pill, pressed && pressedStyle, disabled && { opacity: disabledOpacity }]}
    >
      {busy ? (
        <Spinner onInk={ink === "onInk"} />
      ) : (
        <>
          {icon ? <Icon name={icon} size={16} strokeWidth={2.25} color={palette[ink]} /> : null}
          <Text role="label" tone={ink}>
            {label}
          </Text>
        </>
      )}
    </Pressable>
  );
}

function fillOf(kind: NonNullable<Props["kind"]>, palette: Palette) {
  if (kind === "primary") return { backgroundColor: palette.action };
  if (kind === "secondary") return { backgroundColor: palette.paper, borderColor: palette.border };
  if (kind === "grey") return { backgroundColor: palette.fill };
  if (kind === "danger") return { backgroundColor: palette.danger };
  return { backgroundColor: "transparent" };
}

const styles = StyleSheet.create({
  box: {
    minHeight: 48,
    flexDirection: "row",
    gap: 8,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 20,
    borderRadius: radius.lg,
  },
  pill: { minHeight: 44, paddingHorizontal: 24, borderRadius: radius.full },
  primary: {},
  secondary: { borderWidth: 1 },
  grey: {},
  quiet: {},
  danger: {},
});
