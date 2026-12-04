import { Pressable, StyleSheet, View } from "react-native";

import { CoverWordmark, PhotoCover } from "@/components/photo-cover";
import { Text } from "@/components/text";
import { cardVeil, colors, pressedStyle, radius } from "@/theme";

type Props = {
  title: string;
  line: string;
  onSignIn: () => void;
  secondLabel: string;
  onSecond: () => void;
};

/** The web's PhotoSignCard: the mountain photo, a headline, an ink Sign in
 *  and a plain second choice. Welcome and the "Sign in to …" card wear it. */
export function PhotoSignCard({ title, line, onSignIn, secondLabel, onSecond }: Props) {
  return (
    <View style={styles.card}>
      <PhotoCover veil={cardVeil}>
        <View style={styles.page}>
          <CoverWordmark />
          <View>
            <Text role="cover" tone="onPhoto">
              {title}
            </Text>
            <Text role="small" tone="onPhotoSoft" style={styles.line}>
              {line}
            </Text>
            <Choice label="Sign in" filled onPress={onSignIn} />
            <Choice label={secondLabel} onPress={onSecond} />
          </View>
        </View>
      </PhotoCover>
    </View>
  );
}

function Choice({ label, filled = false, onPress }: { label: string; filled?: boolean; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => [styles.choice, filled ? styles.filled : styles.plain, pressed && pressedStyle]}
    >
      <Text role="label" tone={filled ? "ink" : "onPhoto"}>
        {label}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: { width: "100%", aspectRatio: 4 / 5 },
  page: { flex: 1, justifyContent: "space-between", padding: 20 },
  line: { marginTop: 8 },
  choice: { height: 44, alignItems: "center", justifyContent: "center", borderRadius: radius.xl },
  filled: { marginTop: 16, backgroundColor: colors.paper },
  plain: { marginTop: 4 },
});
