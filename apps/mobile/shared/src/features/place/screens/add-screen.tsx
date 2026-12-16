import * as Crypto from "expo-crypto";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import { Pressable, ScrollView, StyleSheet, TextInput, View } from "react-native";

import { Icon, type IconName } from "@/components/icon";
import { Spinner } from "@/components/spinner";
import { Text } from "@/components/text";
import { useT } from "@/lib/i18n/useT";
import { colors, maxFontSizeMultiplier, pressedStyle, radius, space, type } from "@/theme";

import type { AddTarget } from "../add-door";
import { suggestPlaces } from "../api";
import { holdReferralCode } from "../partner-code";

/** How long the field rests before it asks Google (MESITA-5994): one lookup
 *  per pause, not one per letter. */
const LOOKUP_REST_MS = 250;

/** The three reasons under the empty field. */
const REASONS: readonly { key: string; icon: IconName; bg: string; fg: string }[] = [
  { key: "ai", icon: "sparkles", bg: colors.createAi, fg: colors.createAiInk },
  { key: "seen", icon: "globe", bg: colors.createSeen, fg: colors.createSeenInk },
  { key: "claim", icon: "badge-check", bg: colors.createClaim, fg: colors.createClaimInk },
];

/** ADD A PLACE, STEP 1 (Pato, MESITA-7138: "the search bar at the very top"):
 *  the field is the first thing on a white page and never scrolls, so the
 *  keyboard covers only the list's end. A tap on a place opens its own page;
 *  nothing is created here. */
export function AddPlaceScreen({
  onPick,
  near = null,
  initialTerm = "",
  referralCode = null,
}: {
  onPick: (target: AddTarget) => void;
  /** The map's point when Search opened it: the search leans there. */
  near?: { lat: number; lng: number } | null;
  /** What the guest typed in Search before tapping Add (MESITA-5258). */
  initialTerm?: string;
  /** A Referrals link's code (MESITA-6283): the checkout starts with it. */
  referralCode?: string | null;
}) {
  const t = useT();
  // Held before the checkout can open, so its field starts with the code.
  useState(() => holdReferralCode(referralCode));
  const [term, setTerm] = useState(initialTerm);
  const [token] = useState(() => Crypto.randomUUID());
  const [rows, setRows] = useState<{ placeId: string; mainText: string; secondaryText?: string | null }[]>([]);
  // Only the newest question's answer lands (MESITA-5994), so a slow early
  // answer never replaces a newer list.
  const asked = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [busy, setBusy] = useState(initialTerm.trim().length >= 2);
  const [answered, setAnswered] = useState(false);
  const ask = (value: string, after: number) => {
    const n = ++asked.current;
    timer.current = setTimeout(() => {
      void suggestPlaces(value.trim(), token, near)
        .catch(() => [])
        .then((found) => {
          if (n !== asked.current) return;
          setRows(found);
          setBusy(false);
          setAnswered(true);
        });
    }, after);
  };
  // What was typed in Search is looked up at once.
  const askFirst = useEffectEvent(() => {
    if (initialTerm.trim().length >= 2) ask(initialTerm, 0);
  });
  useEffect(() => {
    askFirst();
    return () => {
      if (timer.current) clearTimeout(timer.current);
      asked.current += 1;
    };
  }, []);
  const look = (value: string) => {
    setTerm(value);
    if (timer.current) clearTimeout(timer.current);
    setAnswered(false);
    if (value.trim().length < 2) {
      asked.current += 1;
      setRows([]);
      setBusy(false);
      return;
    }
    setBusy(true);
    ask(value, LOOKUP_REST_MS);
  };
  const pick = (row: (typeof rows)[number]) => onPick({ gid: row.placeId, name: row.mainText, address: row.secondaryText ?? null });
  const typed = term.trim().length >= 2;
  return (
    <View style={styles.page}>
      <View style={styles.top}>
        <View style={styles.field}>
          <Icon name="search" size={20} color={colors.muted} strokeWidth={2} />
          <TextInput
            value={term}
            onChangeText={look}
            onSubmitEditing={() => {
              if (rows[0]) pick(rows[0]);
            }}
            placeholder={t("create.placeholder")}
            placeholderTextColor={colors.muted}
            accessibilityLabel={t("create.placeholder")}
            autoCapitalize="none"
            autoCorrect={false}
            autoFocus
            returnKeyType="search"
            clearButtonMode="while-editing"
            maxFontSizeMultiplier={maxFontSizeMultiplier}
            style={styles.input}
            testID="add-place-search"
          />
          {busy ? <Spinner size="sm" /> : null}
        </View>
      </View>
      <ScrollView automaticallyAdjustKeyboardInsets keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag" contentContainerStyle={styles.content}>
        {!typed ? (
          <>
            <Text role="title" accessibilityRole="header">{t("create.title")}</Text>
            <View style={styles.reasons}>
              {REASONS.map(({ key, icon, bg, fg }) => (
                <View key={key} style={styles.reason}>
                  <View style={[styles.reasonIcon, { backgroundColor: bg }]}>
                    <Icon name={icon} size={20} color={fg} strokeWidth={2} />
                  </View>
                  <View style={styles.words}>
                    <Text role="strong">{t(`create.uvps.${key}.name`)}</Text>
                    <Text role="small" tone="muted">{t(`create.uvps.${key}.line`)}</Text>
                  </View>
                </View>
              ))}
            </View>
          </>
        ) : rows.length === 0 ? (
          <Text role="body" tone="muted" accessibilityLiveRegion="polite">{answered ? t("create.results.none") : t("create.results.searching")}</Text>
        ) : (
          rows.map((row, i) => (
            <Pressable
              key={row.placeId}
              accessibilityRole="button"
              accessibilityLabel={[row.mainText, row.secondaryText].filter(Boolean).join(", ")}
              onPress={() => pick(row)}
              style={({ pressed }) => [styles.row, i > 0 && styles.rule, pressed && pressedStyle]}
            >
              <View style={styles.rowIcon}>
                <Icon name="map-pin" size={20} strokeWidth={2} />
              </View>
              <View style={styles.words}>
                <Text role="strong" numberOfLines={1}>{row.mainText}</Text>
                {row.secondaryText ? <Text role="small" tone="muted" numberOfLines={1}>{row.secondaryText}</Text> : null}
              </View>
              <Icon name="chevron-right" size={18} strokeWidth={2} color={colors.muted} />
            </Pressable>
          ))
        )}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.paper },
  top: { paddingHorizontal: space.lg, paddingTop: space.lg, paddingBottom: space.sm },
  field: { flexDirection: "row", alignItems: "center", gap: space.sm, height: 52, paddingHorizontal: space.md, borderRadius: radius.full, backgroundColor: colors.fill },
  // No line height: iPhone draws the text under the middle with one.
  input: { flex: 1, minWidth: 0, height: 52, color: colors.ink, ...type.body, lineHeight: undefined },
  content: { paddingHorizontal: space.lg, paddingTop: space.md, paddingBottom: space.xl * 2 },
  words: { flex: 1, minWidth: 0, gap: 2 },
  row: { flexDirection: "row", alignItems: "center", gap: space.md, minHeight: 72 },
  rule: { borderTopWidth: 1, borderTopColor: colors.border },
  rowIcon: { width: 44, height: 44, borderRadius: radius.full, alignItems: "center", justifyContent: "center", backgroundColor: colors.fill },
  reasons: { gap: space.lg, marginTop: space.lg },
  reason: { flexDirection: "row", gap: space.md },
  reasonIcon: { width: 44, height: 44, borderRadius: radius.lg, alignItems: "center", justifyContent: "center" },
});
