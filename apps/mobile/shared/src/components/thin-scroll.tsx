import { useState, type ReactNode } from "react";
import { Animated, ScrollView, StyleSheet, View, type StyleProp, type ViewStyle } from "react-native";

import { colors, radius, space } from "@/theme";

/** A SCROLLER WITH A BAR THAT STAYS, ON A DARK BOX (MESITA-6986, Pato: "always
 *  display scrollbar at the right, like really thin and subtle and clean"; on
 *  the black box since MESITA-8099): the platform's own bar hides, and a 3px
 *  light thumb on a faint track sits in the box's right margin whenever the
 *  content overflows, moving as it scrolls. The content keeps the same margin
 *  on both sides. */
export function ThinScroll({ contentContainerStyle, children }: { contentContainerStyle?: StyleProp<ViewStyle>; children: ReactNode }) {
  const [box, setBox] = useState(0);
  const [content, setContent] = useState(0);
  const [y] = useState(() => new Animated.Value(0));
  const overflow = content > box + 1 && box > 0;
  const thumb = overflow ? Math.max(28, (box * box) / content) : 0;
  const top = overflow
    ? y.interpolate({ inputRange: [0, content - box], outputRange: [0, box - thumb], extrapolate: "clamp" })
    : 0;
  return (
    <View style={styles.flex} onLayout={(e) => setBox(e.nativeEvent.layout.height)}>
      <ScrollView
        style={styles.scroller}
        contentContainerStyle={contentContainerStyle}
        nestedScrollEnabled
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
        scrollEventThrottle={16}
        onContentSizeChange={(_, h) => setContent(h)}
        onScroll={Animated.event([{ nativeEvent: { contentOffset: { y } } }], { useNativeDriver: false })}
      >
        {children}
      </ScrollView>
      {overflow ? (
        <View pointerEvents="none" style={styles.track}>
          <Animated.View style={[styles.thumb, { height: thumb, top }]} />
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  // The rows are cut at a round corner, as the cards inside are.
  scroller: { flex: 1, marginHorizontal: space.md, borderRadius: radius.panel },
  track: { position: "absolute", top: 0, bottom: 0, right: space.xs, width: 3, borderRadius: radius.full, backgroundColor: colors.subPageTrack },
  thumb: { position: "absolute", left: 0, width: 3, borderRadius: radius.full, backgroundColor: colors.onInkSoft },
});
