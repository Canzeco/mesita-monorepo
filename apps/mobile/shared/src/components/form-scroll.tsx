import { Platform, ScrollView, View, StyleSheet, type ScrollViewProps } from "react-native";

import { useKeyboardHeight } from "@/components/use-keyboard-height";

/** THE SCROLLER OF A PAGE WITH A FIELD (Pato, MESITA-7143, "importantísimo"):
 *  the keyboard never covers the field being typed in, nor the button under
 *  it, and a tap on a button works with the keyboard up. iPhone moves the
 *  scroller itself; Android's window does not resize (edge to edge), so the
 *  page gives up the keyboard's height. `Screen` does the same for a page
 *  with a fixed foot. */
export function FormScroll({ children, style, ...rest }: ScrollViewProps) {
  const keyboard = useKeyboardHeight();
  const scroll = (
    <ScrollView automaticallyAdjustKeyboardInsets keyboardShouldPersistTaps="handled" keyboardDismissMode="interactive" {...rest} style={style}>
      {children}
    </ScrollView>
  );
  if (Platform.OS === "ios") return scroll;
  return <View style={[styles.page, { paddingBottom: keyboard }]}>{scroll}</View>;
}

const styles = StyleSheet.create({ page: { flex: 1 } });
