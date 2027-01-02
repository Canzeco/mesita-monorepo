import { useState, type ComponentRef, type ReactNode, type RefObject } from "react";
import { Pressable, StyleSheet, TextInput, View } from "react-native";

import { Icon } from "@/components/icon";
import { Pulse } from "@/components/skeleton";
import { colors, disabledOpacity, maxFontSizeMultiplier, pressedOpacity, radius, shadow, space, text, weight } from "@/theme";

import { type Kind } from "../filters";
import { KindBar } from "./kind-bar";
import { useT } from "@/lib/i18n/useT";

export type Locate = "idle" | "locating" | "located" | "blocked";

type Props = {
  term: string;
  onTerm: (term: string) => void;
  field: RefObject<ComponentRef<typeof TextInput> | null>;
  onFocus: (focused: boolean) => void;
  locate: Locate;
  onLocate: () => void;
  kind: Kind;
  onKind: (kind: Kind) => void;
  /** Hidden once a query runs. */
  chipsHidden: boolean;
  /** Over the chips: the results list or a sign-in box. */
  children?: ReactNode;
};

/** The floating bar: one pill, Search icon · the field · Locate as a round
 *  button inside it on the right (MESITA-6960: Pato's design 2; bar and chips
 *  a little see-through, `colors.mapGlass`), then All · Premier · Partners
 *  under it (MESITA-8271). */
export function SearchHeader({ field, ...props }: Props) {
  const t = useT();
  const [focused, setFocused] = useState(false);
  return (
    <View pointerEvents="box-none">
      <View style={styles.barRow}>
        <View style={[styles.bar, focused && styles.barFocused]}>
          <View style={styles.query}>
            <Icon strokeWidth={2} name="search" size={16} color={colors.muted} />
            <TextInput
              ref={field}
              value={props.term}
              onChangeText={props.onTerm}
              onFocus={() => {
                setFocused(true);
                props.onFocus(true);
              }}
              onBlur={() => {
                setFocused(false);
                props.onFocus(false);
              }}
              placeholder={t("search.placeholder")}
              placeholderTextColor={colors.muted}
              autoCapitalize="none"
              autoCorrect={false}
              spellCheck={false}
              autoComplete="off"
              returnKeyType="search"
              onSubmitEditing={() => field.current?.blur()}
              maxFontSizeMultiplier={maxFontSizeMultiplier}
              style={styles.field}
              testID="search-field"
            />
            {props.term ? (
              <Pressable accessibilityRole="button" accessibilityLabel={t("home.label.clearSearch")} onPress={() => props.onTerm("")} style={styles.clear}>
                <Icon strokeWidth={2} name="x" size={16} color={colors.muted} />
              </Pressable>
            ) : null}
          </View>
          {/* Gone while the bar is open, as the chips are (Pato, MESITA-7137). */}
          {focused || props.chipsHidden ? null : (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={
                props.locate === "locating" ? t("home.label.locating") : props.locate === "located" ? t("home.label.recentreOnYourLocation") : t("home.label.useMyLocation")
              }
              accessibilityState={{ disabled: props.locate === "locating", busy: props.locate === "locating" }}
              disabled={props.locate === "locating"}
              onPress={props.onLocate}
              testID="locate"
              style={({ pressed }) => [styles.locate, pressed && styles.pressedFill]}
            >
              <Pulse on={props.locate === "locating"} style={props.locate === "locating" ? styles.off : undefined}>
                <Icon strokeWidth={2} name="locate-fixed" size={18} color={props.locate === "blocked" ? colors.danger : colors.ink} />
              </Pulse>
            </Pressable>
          )}
        </View>
      </View>
      <View>
        {props.chipsHidden ? null : <KindBar floating chosen={props.kind} onSelect={props.onKind} />}
        {props.children ? <View style={styles.over}>{props.children}</View> : null}
      </View>
    </View>
  );
}

const FLOAT = { backgroundColor: colors.mapGlass, boxShadow: shadow.float } as const;

const styles = StyleSheet.create({
  barRow: { flexDirection: "row", gap: 8, paddingHorizontal: 12, paddingTop: 12 },
  bar: {
    ...FLOAT,
    flex: 1,
    minWidth: 0,
    height: 52,
    flexDirection: "row",
    alignItems: "center",
    paddingRight: space.sm,
    overflow: "hidden",
    borderWidth: 1,
    borderColor: "transparent",
    borderRadius: radius.full,
  },
  barFocused: { borderColor: colors.ink },
  // A round grey button inside the pill, on the right.
  locate: { width: 40, height: 40, alignItems: "center", justifyContent: "center", borderRadius: radius.full, backgroundColor: colors.fill },
  pressedFill: { opacity: pressedOpacity },
  off: { opacity: disabledOpacity },
  // pl-4 around the Search icon, field and clear.
  query: { flex: 1, minWidth: 0, flexDirection: "row", alignItems: "center", paddingLeft: 16, paddingRight: 4 },
  // letterSpacing 0 on purpose: iOS reuses a text field's native view, and one
  // that last held the sign-in code (type.code, spaced 9) keeps that spacing
  // unless this field sets its own, spreading "Search places" across the bar (MESITA-6335).
  field: { flex: 1, minWidth: 0, height: 50, paddingHorizontal: space.sm, color: colors.ink, ...text.sm, lineHeight: undefined, fontWeight: weight.semibold, letterSpacing: 0 },
  clear: { width: 32, height: 32, alignItems: "center", justifyContent: "center", borderRadius: radius.full },
  over: { position: "absolute", left: 12, right: 12, top: 0, paddingTop: 12, gap: 8 },
});
