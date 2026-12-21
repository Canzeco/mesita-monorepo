import { Image } from "expo-image";
import { Pressable, StyleSheet, View } from "react-native";

import { segmented } from "@/components/page-tabs";
import { Text } from "@/components/text";

import { type BarKey, type Segment } from "../families";

type Props = {
  /** The segments drawn: Places · Social with a city, Nearby · Popular ·
   *  Social with a point (MESITA-6945). */
  segments: readonly Segment[];
  /** The lit segment. */
  chosen: BarKey;
  onSelect: (key: BarKey) => void;
};

/** Home's top bar over the family row: the design system's SegmentedControl
 *  (build.py, MESITA-7511), as PageTabs draws it: a grey track, equal
 *  segments, the chosen one paper with the segment shadow, every word ink. */
export function LensBar({ segments, chosen, onSelect }: Props) {
  return (
    <View style={segmented.bar}>
      <View style={segmented.track} accessibilityRole="tablist">
        {segments.map((lens) => {
          const on = lens.key === chosen;
          return (
            <Pressable
              key={lens.key}
              accessibilityRole="tab"
              accessibilityLabel={lens.label}
              accessibilityState={{ selected: on }}
              onPress={() => onSelect(lens.key)}
              testID={`lens-${lens.key}`}
              style={({ pressed }) => [segmented.segment, styles.equal, on && segmented.lit, pressed && segmented.pressed]}
            >
              <Image source={lens.picture} style={styles.picture} contentFit="contain" accessible={false} />
              <Text role="chip" numberOfLines={1} style={styles.word}>
                {lens.label}
              </Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  // Equal segments, whatever the words.
  equal: { flex: 1 },
  picture: { width: 16, height: 16 },
  word: { flexShrink: 1 },
});
