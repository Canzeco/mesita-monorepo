import { Pressable, ScrollView, StyleSheet, View } from "react-native";

import { Icon, type IconName } from "@/components/icon";
import { Spinner } from "@/components/spinner";
import { Text } from "@/components/text";
import { useCapabilities } from "@/features/auth";
import { colors, pressedOpacity, radius, shadow, space } from "@/theme";

import type { Suggestion } from "../api";
import { AddPlaceRow } from "./add-place-row";
import { useT } from "@/lib/i18n/useT";
import i18n from "@/lib/i18n/config";
import { usePlaceT } from "@/lib/i18n/place-catalog";

type Props = {
  rows: Suggestion[];
  searching: boolean;
  /** The failure's words, or null. */
  error: string | null;
  maxHeight: number;
  onPick: (row: Suggestion) => void;
  onAction: (row: Suggestion) => void;
  onRetry: () => void;
  onClear: () => void;
  /** The black Add a place row, always the last once a search settles (MESITA-5258). */
  onAddPlace?: () => void;
};

/** The bar's results (the web's SearchResultsPanel in its box): as tall as
 *  its rows, never taller than the cap. */
export function ResultsPanel(props: Props) {
  const t = useT();
  const { rows, searching, error } = props;
  const settled = !searching && !error;
  return (
    <View style={[styles.box, { maxHeight: props.maxHeight }]} testID="search-results">
      <ScrollView contentContainerStyle={styles.inner} keyboardShouldPersistTaps="handled">
        {searching && rows.length === 0 ? (
          <View style={styles.searching}>
            <Spinner size="sm" />
            <Text role="caption" tone="muted">
              {t("home.location.searching")}
            </Text>
          </View>
        ) : null}
        {error ? (
          <View style={styles.failed}>
            <View style={styles.errorBox}>
              <Text role="caption" tone="danger">
                {error}
              </Text>
            </View>
            <SmallButton label={t("app.label.tryAgain")} icon="rotate-cw" onPress={props.onRetry} />
          </View>
        ) : null}
        {settled && rows.length === 0 ? (
          <Notice
            icon="search-x"
            title={t("search.results.noMatches")}
            line={t("search.results.tryFullName")}
            button="Clear search"
            onPress={props.onClear}
          />
        ) : null}
        {rows.map((row, i) => (
          <Line key={row.mesitaId ?? row.placeId} row={row} first={i === 0} onPick={() => props.onPick(row)} onAction={() => props.onAction(row)} />
        ))}
        {/* The web's SearchResultsPanel: under results and under No matches;
            never while the first answer loads or on an error. Signed out
            too: creating a place needs no account (MESITA-6761). */}
        {props.onAddPlace && !error && (rows.length > 0 || settled) ? (
          <View style={styles.addRow}>
            <AddPlaceRow onPress={props.onAddPlace} />
          </View>
        ) : null}
      </ScrollView>
    </View>
  );
}

/** The deleted web guest app's locationTypeLabel. */
function locationTypeLabel(type: string | null): string {
  switch (type) {
    case "locality":
      return i18n.t("home.label.city");
    case "administrative_area_level_1":
      return i18n.t("home.label.state");
    case "administrative_area_level_2":
      return i18n.t("home.label.region");
    case "country":
      return i18n.t("home.label.country");
    case "postal_code":
      return i18n.t("home.label.postalCode");
    case "neighborhood":
    case "sublocality":
    case "sublocality_level_1":
      return i18n.t("home.label.neighborhood");
    default:
      return i18n.t("home.label.location");
  }
}

/** One result: the deleted web guest app's PlaceActionRow. A place has Open or Generate on its right. */
function Line({ row, first, onPick, onAction }: { row: Suggestion; first: boolean; onPick: () => void; onAction: () => void }) {
  const t = useT();
  const pt = usePlaceT();
  // MESITA-7700: Premier off, a Premier place reads as any place on Mesita.
  const premierOn = useCapabilities().premier;
  const spoken = `${row.mainText}${row.secondaryText ? `, ${row.secondaryText}` : ""}`;
  const location = row.kind === "location";
  const tone = location
    ? locationTypeLabel(row.locationType)
    : row.premier && premierOn
      ? pt("wordPremier")
      : row.onMesita
        ? t("search.results.basicProfile")
        : t("search.results.noProfile");
  return (
    <View style={[styles.row, !first && styles.divided]}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${spoken}, ${tone}`}
        onPress={onPick}
        style={({ pressed }) => [styles.body, pressed && styles.dim]}
      >
        <View style={styles.mark}>
          <Icon strokeWidth={2.25} name={location ? "map" : "map-pin"} size={20} color={location ? colors.distance : colors.closed} />
        </View>
        <View style={styles.words}>
          <Text role="label" numberOfLines={1}>
            {row.mainText}
          </Text>
          {row.secondaryText ? (
            <Text role="caption" tone="muted" numberOfLines={1}>
              {row.secondaryText}
            </Text>
          ) : null}
        </View>
      </Pressable>
      {location ? null : (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={row.onMesita ? t("home.label.open", { mainText: row.mainText }) : t("home.label.createOnMesita2", { mainText: row.mainText })}
          onPress={onAction}
          style={({ pressed }) => [styles.action, row.onMesita ? styles.open : styles.generate, pressed && styles.actionPressed]}
        >
          {row.onMesita ? null : <Icon strokeWidth={2.25} name="sparkles" size={14} color={colors.paper} />}
          <Text role="button" tone={row.onMesita ? "ink" : "paper"}>
            {row.onMesita ? t("app.label.open") : t("home.label.add")}
          </Text>
        </Pressable>
      )}
    </View>
  );
}

function Notice({ icon, title, line, button, onPress }: { icon: IconName; title: string; line: string; button: string; onPress: () => void }) {
  return (
    <View style={styles.notice}>
      <View style={styles.noticeMark}>
        <Icon strokeWidth={2} name={icon} size={16} color={colors.muted} />
      </View>
      <Text role="label" style={styles.noticeTitle}>
        {title}
      </Text>
      <Text role="caption" tone="muted" style={styles.noticeLine}>
        {line}
      </Text>
      <View style={styles.noticeButton}>
        <SmallButton label={button} onPress={onPress} />
      </View>
    </View>
  );
}

/** The web's h-9 bordered pill: 12 semibold, px 14. */
export function SmallButton({ label, icon, onPress, filled = false }: { label: string; icon?: IconName; onPress: () => void; filled?: boolean }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={({ pressed }) => [styles.small, filled && styles.smallFilled, pressed && styles.smallPressed]}
    >
      {icon ? <Icon strokeWidth={2} name={icon} size={14} color={colors.ink} /> : null}
      <Text role="button">{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  // border, bg-card/95, shadow-elev, rounded-2xl (its blur is not drawn).
  box: {
    overflow: "hidden",
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius["2xl"],
    backgroundColor: colors.paperGlass,
    boxShadow: shadow.elev,
  },
  inner: { padding: 12 },
  searching: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, paddingVertical: 16 },
  failed: { alignItems: "center", gap: 8, paddingVertical: 4 },
  errorBox: { alignSelf: "stretch", paddingHorizontal: 12, paddingVertical: 8, borderRadius: radius.xl, backgroundColor: colors.dangerSoft },
  row: { flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 12 },
  divided: { borderTopWidth: 1, borderTopColor: colors.border },
  body: { flex: 1, minWidth: 0, flexDirection: "row", alignItems: "center", gap: 12, borderRadius: radius.lg },
  dim: { opacity: pressedOpacity },
  mark: { width: 20, height: 20, alignItems: "center", justifyContent: "center" },
  words: { flex: 1, minWidth: 0 },
  action: { height: 32, flexDirection: "row", alignItems: "center", gap: 4, paddingHorizontal: 12, borderRadius: radius.full },
  open: { backgroundColor: colors.fill },
  generate: { backgroundColor: colors.ink },
  actionPressed: { transform: [{ scale: 0.97 }] },
  notice: { alignItems: "center", justifyContent: "center", paddingVertical: 16 },
  noticeMark: { width: 40, height: 40, alignItems: "center", justifyContent: "center", borderRadius: radius["2xl"], backgroundColor: colors.fill },
  noticeTitle: { marginTop: space.md, textAlign: "center" },
  noticeLine: { marginTop: 4, textAlign: "center" },
  noticeButton: { marginTop: 12 },
  small: {
    height: 36,
    flexDirection: "row",
    alignItems: "center",
    gap: space.sm,
    paddingHorizontal: space.lg,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.full,
  },
  smallFilled: { backgroundColor: colors.paper },
  smallPressed: { transform: [{ scale: 0.98 }] },
  addRow: { marginTop: 12 },
});
