import * as Haptics from "expo-haptics";
import { Pressable, StyleSheet } from "react-native";

import { Icon, type IconName } from "@/components/icon";
import { usePalette } from "@/components/palette";
import { Spinner } from "@/components/spinner";
import { Text } from "@/components/text";
import { buttonHeight, disabledOpacity, pressedOpacity, radius, space, type Palette } from "@/theme";

// THE ONE BUTTON (assets/design-system Button, MESITA-7507): a capsule 50
// tall with a 17pt semibold word, 30 tall and 15pt bold when `small`.
// primary: pink with dark words · secondary: tinted · grey · quiet: plain pink
// words · danger: destructive words · dark: paying · buy: Buy Credits green
// only · bid: Bid Credits blue only. Pressed dims, off is faint.

type Kind = "primary" | "secondary" | "grey" | "quiet" | "danger" | "dark" | "buy" | "bid";

type Props = {
  label: string;
  icon?: IconName;
  onPress: () => void;
  /** primary: the screen's main action; secondary: the tinted second choice;
   *  grey: a quiet action in a card; quiet: a way out; danger: a destructive
   *  yes, as words; dark: paying; buy and bid: only those actions. */
  kind?: Kind;
  busy?: boolean;
  disabled?: boolean;
  /** Every button is a capsule now; kept so callers need not change. */
  pill?: boolean;
  /** The 30-tall capsule at the end of a row or a card. */
  small?: boolean;
  testID?: string;
};

export function Button({ label, icon, onPress, kind = "primary", busy = false, disabled = false, small = false, testID }: Props) {
  const palette = usePalette();
  const off = busy || disabled;
  const { fill, words } = looksOf(kind);
  const light = palette[words] === palette.onInk;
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
      style={({ pressed }) => [
        styles.box,
        small && styles.small,
        { backgroundColor: fill ? palette[fill] : "transparent" },
        pressed && styles.pressed,
        disabled && styles.off,
      ]}
    >
      {busy ? (
        <Spinner onInk={light} />
      ) : (
        <>
          {icon ? <Icon name={icon} size={small ? 16 : 18} strokeWidth={2.25} color={palette[words]} /> : null}
          <Text role={small ? "paySmall" : "heading"} tone={words}>
            {label}
          </Text>
        </>
      )}
    </Pressable>
  );
}

function looksOf(kind: Kind): { fill: keyof Palette | null; words: keyof Palette } {
  if (kind === "primary") return { fill: "buttonMain", words: "onButtonMain" };
  if (kind === "secondary") return { fill: "buttonTinted", words: "onButtonTinted" };
  if (kind === "grey") return { fill: "fill", words: "ink" };
  if (kind === "dark") return { fill: "pay", words: "onPay" };
  if (kind === "buy") return { fill: "prepay", words: "onPrepay" };
  if (kind === "bid") return { fill: "bid", words: "onBid" };
  if (kind === "danger") return { fill: null, words: "danger" };
  return { fill: null, words: "buttonPlain" };
}

const styles = StyleSheet.create({
  box: {
    minHeight: buttonHeight.main,
    flexDirection: "row",
    gap: space.sm,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: space.xl,
    borderRadius: radius.full,
  },
  small: { minHeight: buttonHeight.small, paddingHorizontal: space.lg },
  pressed: { opacity: pressedOpacity },
  off: { opacity: disabledOpacity },
});
