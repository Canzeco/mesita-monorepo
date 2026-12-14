import * as Crypto from "expo-crypto";
import { useEffect, useRef, useState } from "react";
import { Pressable, ScrollView, StyleSheet, TextInput, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Icon, type IconName } from "@/components/icon";
import { Spinner } from "@/components/spinner";
import { Text } from "@/components/text";
import { colors, maxFontSizeMultiplier, radius, space, text, weight } from "@/theme";

import { createPlace, suggestPlaces, waitPlaceBuilt } from "../api";
import { PaidAddCard, type PaidAddTarget } from "../components/paid-add-card";
import { holdReferralCode } from "../partner-code";
import { placeCreatePrice } from "../place-create";
import { useAddPricing } from "../queries";
import { useT } from "@/lib/i18n/useT";

/** How long the field rests before it asks Google (MESITA-5994): one lookup
 *  per pause, not one per letter. */
const LOOKUP_REST_MS = 250;

/** What the AI gathers, the pills under the field (the web's GATHERS). */
const GATHERS = ["photos", "hours", "location", "reviews", "prices", "contact"] as const;
/** The three reasons under it, each a soft tile under its ink (the web's UVPS). */
const UVPS: readonly { key: string; icon: IconName; bg: string; fg: string }[] = [
  { key: "ai", icon: "sparkles", bg: colors.createAi, fg: colors.createAiInk },
  { key: "seen", icon: "globe", bg: colors.createSeen, fg: colors.createSeenInk },
  { key: "claim", icon: "badge-check", bg: colors.createClaim, fg: colors.createClaimInk },
];

/** Anyone adds a Google place Mesita does not have yet, paying with no account
 *  (MESITA-6761). Only a free add (charging off) asks to sign in. */
export function AddPlaceScreen({
  onCreated,
  near = null,
  initialTerm = "",
  referralCode = null,
  ownHeader = false,
  autoFocus = true,
}: {
  onCreated: (id: string) => void;
  /** The map's point when Search opened it: the search leans there. */
  near?: { lat: number; lng: number } | null;
  /** What the guest typed in Search before tapping Add (MESITA-5258). */
  initialTerm?: string;
  /** A Referrals link's code (MESITA-6283): the checkout starts with it. */
  referralCode?: string | null;
  /** No navigation header: the page clears the status bar itself. */
  ownHeader?: boolean;
  /** Whether the search field opens typing. */
  autoFocus?: boolean;
}) {
  const insets = useSafeAreaInsets();
  const t = useT();
  // Held before the paid card can open, so its field starts with the code.
  useState(() => holdReferralCode(referralCode));
  const [term, setTerm] = useState(initialTerm);
  const [token] = useState(() => Crypto.randomUUID());
  const [rows, setRows] = useState<{ placeId: string; mainText: string; secondaryText?: string | null }[]>([]);
  const [error, setError] = useState<string | null>(null);
  // A NEW PLACE COSTS A PRICE (MESITA-5180, MESITA-6289): while charging is
  // on every row reads "Add · {price}" and its tap opens the paid confirm
  // (PaidAddCard). A 402 from the free create turns the screen paid with
  // the 402's price: charging turned on after the pricing was read.
  const pricing = useAddPricing();
  const [refused, setRefused] = useState<{ priceCents: number | null } | null>(null);
  const paid = pricing?.paid === true || refused !== null;
  // One price in every country (MESITA-6405): the list names it on every row.
  const priceCents = pricing?.paid ? pricing.price_cents : (refused?.priceCents ?? null);
  const [paying, setPaying] = useState<PaidAddTarget | null>(null);
  // THE LOOKUP (MESITA-5994): waits LOOKUP_REST_MS after the last letter, and
  // only the newest question's answer lands, so a slow early answer never
  // replaces a newer list. `adding` holds the rows while a create runs: a
  // second tap never creates twice.
  const asked = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [adding, setAdding] = useState(false);
  // MESITA-6926: the new place's first build (about two minutes) runs; past
  // 5 minutes the screen says it will be on Mesita shortly.
  const [building, setBuilding] = useState<"wait" | "slow" | null>(null);
  const live = useRef(true);
  useEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
    };
  }, []);
  // The question in flight and the last one answered: "Searching…" and "No place by that name".
  const [busy, setBusy] = useState(false);
  const [answered, setAnswered] = useState(false);
  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
      asked.current += 1;
    },
    [],
  );
  const look = (value: string) => {
    setTerm(value);
    if (timer.current) clearTimeout(timer.current);
    const n = ++asked.current;
    setAnswered(false);
    if (value.trim().length < 2) {
      setRows([]);
      setBusy(false);
      return;
    }
    setBusy(true);
    timer.current = setTimeout(() => {
      void suggestPlaces(value.trim(), token, near)
        .catch(() => [])
        .then((found) => {
          if (n !== asked.current) return;
          setRows(found);
          setBusy(false);
          setAnswered(true);
        });
    }, LOOKUP_REST_MS);
  };
  const add = async (placeId: string) => {
    if (adding) return;
    const row = rows.find((r) => r.placeId === placeId);
    const target: PaidAddTarget = { gid: placeId, name: row?.mainText ?? "", address: row?.secondaryText ?? null };
    if (paid) {
      setPaying(target);
      return;
    }
    setAdding(true);
    setError(null);
    setBuilding(null);
    try {
      const place = await createPlace(placeId);
      if (place.kind === "paid") {
        setRefused({ priceCents: place.priceCents });
        setPaying(target);
        return;
      }
      if (place.building) {
        setBuilding("wait");
        const end = await waitPlaceBuilt(placeId, () => live.current);
        if (end === "stopped") return;
        if (end === "slow") return setBuilding("slow");
        setBuilding(null);
      }
      onCreated(place.id);
    } catch {
      setError("search.generate.addFailed");
    } finally {
      setAdding(false);
    }
  };
  // THE WEB'S CREATE PAGE (MESITA-6827, Pato 2026-12-13: "adapt the create
  // page to the mobile version too"; apps/web-landing CreatePage.tsx): the
  // faint pink page, the Built by AI chip, the title and its line, one big
  // pill field with an ink Create, then what the AI gathers, which the
  // places found replace once two letters are typed, and the three reasons.
  const showList = term.trim().length >= 2;
  return (
    <ScrollView
      style={styles.page}
      contentContainerStyle={[styles.content, ownHeader && { paddingTop: insets.top + space.xl * 2 }]}
      keyboardShouldPersistTaps="handled"
      keyboardDismissMode="on-drag"
    >
      <View style={styles.chip}>
        <Icon name="sparkles" size={16} color={colors.createAiInk} strokeWidth={2.2} />
        <Text role="label" style={styles.chipText}>{t("create.aiPill")}</Text>
      </View>
      <Text role="hero" accessibilityRole="header" style={styles.title}>{t("create.title")}</Text>
      <Text role="body" tone="muted" style={styles.lede}>{t("create.lede")}</Text>
      <View style={styles.field}>
        <Icon name="search" size={22} color={colors.muted} strokeWidth={2} />
        <TextInput
          value={term}
          onChangeText={look}
          onSubmitEditing={() => {
            if (rows[0]) void add(rows[0].placeId);
          }}
          placeholder={t("create.placeholder")}
          placeholderTextColor={colors.muted}
          accessibilityLabel={t("create.placeholder")}
          autoCapitalize="none"
          autoCorrect={false}
          autoFocus={autoFocus}
          returnKeyType="search"
          maxFontSizeMultiplier={maxFontSizeMultiplier}
          style={styles.input}
        />
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t("create.go")}
          disabled={rows.length === 0 || adding}
          accessibilityState={{ disabled: rows.length === 0 || adding }}
          onPress={() => {
            if (rows[0]) void add(rows[0].placeId);
          }}
          style={({ pressed }) => [styles.go, (rows.length === 0 || adding) && styles.goOff, pressed && styles.rowPressed]}
        >
          <Icon name="sparkles" size={18} color={colors.onInk} strokeWidth={2.2} />
          <Text role="strong" tone="onInk">{t("create.go")}</Text>
        </Pressable>
      </View>
      {error ? <Text role="small" tone="danger">{t(error)}</Text> : null}
      {building === "wait" ? (
        <View style={styles.building} accessibilityLiveRegion="polite">
          <Spinner size="sm" />
          <Text role="small" tone="muted">{t("search.return.building")}</Text>
        </View>
      ) : building === "slow" ? (
        <Text role="small" tone="muted" accessibilityLiveRegion="polite">{t("search.return.addingLineThis")}</Text>
      ) : null}
      {showList ? (
        <View style={styles.results}>
          {busy && rows.length === 0 ? (
            <Text role="small" tone="muted" style={styles.resultsNote}>{t("create.results.searching")}</Text>
          ) : rows.length === 0 && answered ? (
            <Text role="small" tone="muted" style={styles.resultsNote}>{t("create.results.none")}</Text>
          ) : (
            rows.map((row, i) => (
              <Pressable
                key={row.placeId}
                accessibilityRole="button"
                accessibilityLabel={`Create ${row.mainText} on Mesita`}
                disabled={adding}
                accessibilityState={{ disabled: adding }}
                onPress={() => void add(row.placeId)}
                style={({ pressed }) => [styles.row, i > 0 && styles.rowRule, (pressed || adding) && styles.rowPressed]}
              >
                <View style={styles.rowIcon}>
                  <Icon name="map-pin" size={20} strokeWidth={2} />
                </View>
                <View style={styles.rowText}>
                  <Text role="strong" numberOfLines={1}>{row.mainText}</Text>
                  {row.secondaryText ? (
                    <Text role="small" tone="muted" numberOfLines={1}>{row.secondaryText}</Text>
                  ) : null}
                </View>
                <View style={styles.addPrice}>
                  <Icon name="sparkles" size={14} color={colors.onInk} strokeWidth={2.2} />
                  <Text role="button" tone="onInk">
                    {paid && priceCents ? t("search.paid.addPrice", { price: placeCreatePrice(priceCents) }) : t("create.go")}
                  </Text>
                </View>
              </Pressable>
            ))
          )}
        </View>
      ) : (
        <View style={styles.gathers} accessibilityLabel={t("create.gathersLabel")}>
          {GATHERS.map((k) => (
            <View key={k} style={styles.gather}>
              <Text role="label">{t(`create.gathers.${k}`)}</Text>
            </View>
          ))}
        </View>
      )}
      <View style={styles.uvps}>
        {UVPS.map(({ key, icon, bg, fg }) => (
          <View key={key} style={styles.uvp}>
            <View style={[styles.uvpIcon, { backgroundColor: bg }]}>
              <Icon name={icon} size={24} color={fg} strokeWidth={2} />
            </View>
            <Text role="heading" style={styles.uvpName}>{t(`create.uvps.${key}.name`)}</Text>
            <Text role="small" tone="muted">{t(`create.uvps.${key}.line`)}</Text>
          </View>
        ))}
      </View>
      <PaidAddCard target={paying} pricing={pricing} priceCents={priceCents} onClose={() => setPaying(null)} onOpen={onCreated} />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.createPage },
  building: { alignSelf: "stretch", flexDirection: "row", alignItems: "center", gap: space.sm },
  content: { alignItems: "center", paddingHorizontal: space.lg, paddingTop: space.xl, paddingBottom: space.xl * 2, gap: space.md },
  // inline-flex h-9 gap-2 rounded-full bg-[#f3f0ff] px-4 text-sm font-bold
  chip: { flexDirection: "row", alignItems: "center", gap: space.sm, height: 36, paddingHorizontal: space.md, borderRadius: radius.full, backgroundColor: colors.createAi },
  chipText: { color: colors.createAiInk, fontWeight: weight.bold },
  title: { textAlign: "center", fontWeight: weight.bold, marginTop: space.sm },
  lede: { textAlign: "center", maxWidth: 540 },
  // rounded-full border bg-white p-2 pl-6 shadow
  field: {
    alignSelf: "stretch",
    flexDirection: "row",
    alignItems: "center",
    gap: space.sm,
    marginTop: space.lg,
    padding: space.sm,
    paddingLeft: space.md,
    borderRadius: radius.full,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.paper,
    shadowColor: colors.ink,
    shadowOpacity: 0.08,
    shadowRadius: 15,
    shadowOffset: { width: 0, height: 8 },
    elevation: 3,
  },
  input: { flex: 1, minWidth: 0, minHeight: 48, color: colors.ink, letterSpacing: 0, ...text.lg },
  go: { flexDirection: "row", alignItems: "center", gap: 6, height: 48, paddingHorizontal: space.md, borderRadius: radius.full, backgroundColor: colors.ink },
  goOff: { opacity: 0.4 },
  results: { alignSelf: "stretch", borderRadius: radius["2xl"], borderWidth: 1, borderColor: colors.border, backgroundColor: colors.paper, overflow: "hidden" },
  resultsNote: { paddingHorizontal: space.lg, paddingVertical: space.lg },
  row: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: space.md, paddingVertical: 12 },
  rowRule: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
  rowPressed: { opacity: 0.6 },
  rowIcon: { width: 44, height: 44, borderRadius: radius.md, alignItems: "center", justifyContent: "center", backgroundColor: colors.fill },
  rowText: { flex: 1, minWidth: 0 },
  addPrice: { flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 12, paddingVertical: 8, borderRadius: radius.full, backgroundColor: colors.ink },
  // flex-wrap justify-center gap-2; h-9 rounded-full bg-white px-4
  gathers: { flexDirection: "row", flexWrap: "wrap", justifyContent: "center", gap: space.sm, marginTop: space.sm },
  gather: { height: 36, justifyContent: "center", paddingHorizontal: space.md, borderRadius: radius.full, backgroundColor: colors.paper },
  // mt-16 gap-3; rounded-[16px] bg-white p-6, a 48px tile
  uvps: { alignSelf: "stretch", gap: 12, marginTop: space.xl * 2 },
  uvp: { gap: space.sm, padding: space.lg, borderRadius: radius.xl, backgroundColor: colors.paper },
  uvpIcon: { width: 48, height: 48, borderRadius: radius.lg, alignItems: "center", justifyContent: "center", marginBottom: space.sm },
  uvpName: { fontWeight: weight.bold },
});
