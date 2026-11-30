import * as Crypto from "expo-crypto";
import { useState } from "react";
import { Pressable, StyleSheet, TextInput, View } from "react-native";

import { EmptyState } from "@/components/empty-state";
import { Icon } from "@/components/icon";
import { Text } from "@/components/text";
import { useSession } from "@/features/auth";
import { colors, maxFontSizeMultiplier, radius, space, type } from "@/theme";

import { createPlace, openWebAdd, suggestPlaces, WEB_ADD_LABEL } from "../api";
import { useAddOnWeb } from "../queries";

/** Members add a Google place Mesita does not have yet. A guest is sent to sign in. */
export function AddPlaceScreen({
  onSignIn,
  onCreated,
  near = null,
  initialTerm = "",
}: {
  onSignIn: () => void;
  onCreated: (id: string) => void;
  /** The map's point when Search opened it: the search leans there. */
  near?: { lat: number; lng: number } | null;
  /** What the guest typed in Search before tapping Add (MESITA-5258). */
  initialTerm?: string;
}) {
  const member = useSession().guestId !== null;
  const [term, setTerm] = useState(initialTerm);
  const [token] = useState(() => Crypto.randomUUID());
  const [rows, setRows] = useState<{ placeId: string; mainText: string; secondaryText?: string | null }[]>([]);
  const [error, setError] = useState<string | null>(null);
  const paid = useAddOnWeb();
  // A 402 from the create: charging turned on after the pricing was read.
  const [refused, setRefused] = useState(false);
  if (member && (paid || refused)) {
    return (
      <View style={styles.page}>
        <Text role="body">New places are added on mesita.ai.</Text>
        <Pressable accessibilityRole="link" onPress={() => openWebAdd(near)}>
          <Text role="label">{WEB_ADD_LABEL}</Text>
        </Pressable>
      </View>
    );
  }
  if (!member) {
    return (
      <View style={styles.page}>
        <Text role="body">Sign in to add a place.</Text>
        <Pressable onPress={onSignIn}>
          <Text role="label">Sign in</Text>
        </Pressable>
      </View>
    );
  }
  const look = async (value: string) => {
    setTerm(value);
    if (value.trim().length < 2) {
      setRows([]);
      return;
    }
    const found = await suggestPlaces(value.trim(), token, near).catch(() => []);
    setRows(found);
  };
  const add = async (placeId: string) => {
    setError(null);
    try {
      const place = await createPlace(placeId);
      if (place.kind === "web") {
        setRefused(true);
        openWebAdd(near);
        return;
      }
      onCreated(place.id);
    } catch {
      setError("Could not add that place.");
    }
  };
  // The web's Add a place (MESITA-5203): Pay's grey 48px field, an empty
  // state until two letters, then rows whose whole width is the tap.
  return (
    <View style={styles.page}>
      <TextInput
        value={term}
        onChangeText={(value) => void look(value)}
        placeholder="Search a restaurant, café, bar…"
        placeholderTextColor={colors.muted}
        accessibilityLabel="Search a place to add"
        autoCapitalize="none"
        autoCorrect={false}
        autoFocus
        returnKeyType="search"
        maxFontSizeMultiplier={maxFontSizeMultiplier}
        style={styles.field}
      />
      {error ? <Text role="small" tone="danger">{error}</Text> : null}
      {term.trim().length < 2 ? (
        <EmptyState icon="map-pin" title="Find any place on Google" message="Not on Mesita yet? Add it." />
      ) : (
        <View>
          {rows.map((row, i) => (
            <Pressable
              key={row.placeId}
              accessibilityRole="button"
              accessibilityLabel={`Add ${row.mainText} to Mesita`}
              onPress={() => void add(row.placeId)}
              style={({ pressed }) => [styles.row, i > 0 && styles.rowRule, pressed && styles.rowPressed]}
            >
              <Icon name="map-pin" size={20} color={colors.danger} strokeWidth={2.25} />
              <View style={styles.rowText}>
                <Text role="label" numberOfLines={1}>{row.mainText}</Text>
                {row.secondaryText ? (
                  <Text role="small" tone="muted" numberOfLines={1}>{row.secondaryText}</Text>
                ) : null}
              </View>
              <Icon name="chevron-right" size={16} color={colors.muted} />
            </Pressable>
          ))}
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, padding: space.lg, gap: space.md, backgroundColor: colors.paper },
  field: {
    minHeight: 48,
    paddingHorizontal: space.md,
    borderRadius: radius.xl,
    backgroundColor: colors.fill,
    color: colors.ink,
    ...type.body,
  },
  row: { flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 12 },
  rowRule: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
  rowPressed: { opacity: 0.6 },
  rowText: { flex: 1, minWidth: 0 },
});
