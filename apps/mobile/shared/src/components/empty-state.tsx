import { StyleSheet, View } from "react-native";

import { Button } from "@/components/button";
import { Icon, type IconName } from "@/components/icon";
import { Text } from "@/components/text";
import { colors, fontMono, radius, space } from "@/theme";

type Props = {
  icon?: IconName;
  title: string;
  message?: string;
  action?: { label: string; onPress: () => void };
  /** A page that failed (ErrorState): a grey chip and a tinted Try again. */
  error?: boolean;
  /** Under the action, in mono, so support can find the log line. */
  requestId?: string | null;
  testID?: string;
};

// THE SYSTEM'S EmptyState (assets/design-system EmptyState, MESITA-7526): a
// 56 chip with a 16 corner, a 20pt semibold title, one 15pt muted line at most
// 265 wide, one action, all centred on white. Empty: a tint-soft chip and a
// primary action. Error: a grey chip, a tinted action and the request id.
export function EmptyState({ icon = "compass", title, message, action, error = false, requestId, testID = "empty-state" }: Props) {
  return (
    <View style={styles.box} testID={testID}>
      <View style={[styles.icon, error ? styles.iconError : styles.iconEmpty]}>
        <Icon strokeWidth={2} name={icon} size={28} color={error ? colors.ink : colors.onButtonTinted} />
      </View>
      <Text role="boxTitle" style={styles.title}>
        {title}
      </Text>
      {message ? (
        <Text role="small" tone="muted" style={styles.message}>
          {message}
        </Text>
      ) : null}
      {action ? (
        <View style={styles.action}>
          <Button label={action.label} onPress={action.onPress} kind={error ? "secondary" : "primary"} />
        </View>
      ) : null}
      {requestId ? (
        <Text role="caption" tone="muted" style={styles.id} selectable>
          {requestId}
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  box: { flex: 1, backgroundColor: colors.paper, alignItems: "center", justifyContent: "center", paddingHorizontal: space.xl, paddingVertical: 40 },
  icon: { width: 56, height: 56, alignItems: "center", justifyContent: "center", borderRadius: radius.lg },
  iconEmpty: { backgroundColor: colors.buttonTinted },
  iconError: { backgroundColor: colors.buttonGrey },
  title: { marginTop: space.lg, textAlign: "center" },
  message: { marginTop: 6, maxWidth: 265, textAlign: "center" },
  action: { marginTop: space.xl },
  id: { marginTop: space.lg, textAlign: "center", fontFamily: fontMono },
});
