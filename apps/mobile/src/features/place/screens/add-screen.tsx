import * as Crypto from "expo-crypto";
import { useEffect, useRef, useState } from "react";
import { Pressable, StyleSheet, TextInput, View } from "react-native";

import { EmptyState } from "@/components/empty-state";
import { Icon } from "@/components/icon";
import { Text } from "@/components/text";
import { useGate } from "@/features/auth";
import { colors, maxFontSizeMultiplier, radius, space, type } from "@/theme";

import { createPlace, suggestPlaces } from "../api";
import { PaidAddCard, type PaidAddTarget } from "../components/paid-add-card";
import { holdReferralCode } from "../partner-code";
import { placeCreatePrice } from "../place-create";
import { useAddPricing } from "../queries";
import { useT } from "@/lib/i18n/useT";

/** How long the field rests before it asks Google (MESITA-5994): one lookup
 *  per pause, not one per letter. */
const LOOKUP_REST_MS = 250;

/** Anyone adds a Google place Mesita does not have yet, paying with no account
 *  (MESITA-6761). Only a free add (charging off) asks to sign in. */
export function AddPlaceScreen({
  onSignIn,
  onCreated,
  near = null,
  initialTerm = "",
  referralCode = null,
}: {
  onSignIn: () => void;
  onCreated: (id: string) => void;
  /** The map's point when Search opened it: the search leans there. */
  near?: { lat: number; lng: number } | null;
  /** What the guest typed in Search before tapping Add (MESITA-5258). */
  initialTerm?: string;
  /** A Referrals link's code (MESITA-6283): the checkout starts with it. */
  referralCode?: string | null;
}) {
  const t = useT();
  // Held before the paid card can open, so its field starts with the code.
  useState(() => holdReferralCode(referralCode));
  const member = useGate().member;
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
    if (value.trim().length < 2) {
      setRows([]);
      return;
    }
    timer.current = setTimeout(() => {
      void suggestPlaces(value.trim(), token, near)
        .catch(() => [])
        .then((found) => {
          if (n === asked.current) setRows(found);
        });
    }, LOOKUP_REST_MS);
  };
  const add = async (placeId: string) => {
    if (adding) return;
    const row = rows.find((r) => r.placeId === placeId);
    const target: PaidAddTarget = { gid: placeId, name: row?.mainText ?? "", address: row?.secondaryText ?? null };
    // A visitor whose price has not loaded still gets the paid card: it waits
    // for the price, and Pay stays off until then.
    if (paid || (!member && !pricing)) {
      setPaying(target);
      return;
    }
    if (!member) {
      onSignIn();
      return;
    }
    setAdding(true);
    setError(null);
    try {
      const place = await createPlace(placeId);
      if (place.kind === "paid") {
        setRefused({ priceCents: place.priceCents });
        setPaying(target);
        return;
      }
      onCreated(place.id);
    } catch {
      setError("search.generate.addFailed");
    } finally {
      setAdding(false);
    }
  };
  // The web's Add a place (MESITA-5203): Pay's grey 48px field, an empty
  // state until two letters, then rows whose whole width is the tap.
  return (
    <View style={styles.page}>
      <TextInput
        value={term}
        onChangeText={look}
        placeholder={t("search.add.placeholder")}
        placeholderTextColor={colors.muted}
        accessibilityLabel="Search a place to create"
        autoCapitalize="none"
        autoCorrect={false}
        autoFocus
        returnKeyType="search"
        maxFontSizeMultiplier={maxFontSizeMultiplier}
        style={styles.field}
      />
      {error ? <Text role="small" tone="danger">{t(error)}</Text> : null}
      {term.trim().length < 2 ? (
        <EmptyState icon="map-pin" title={t("search.add.findTitle")} message={t("search.add.findLine")} />
      ) : (
        <View>
          {rows.map((row, i) => (
            <Pressable
              key={row.placeId}
              accessibilityRole="button"
              accessibilityLabel={`Create ${row.mainText} on Mesita`}
              disabled={adding}
              accessibilityState={{ disabled: adding }}
              onPress={() => void add(row.placeId)}
              style={({ pressed }) => [styles.row, i > 0 && styles.rowRule, (pressed || adding) && styles.rowPressed]}
            >
              <Icon name="map-pin" size={20} color={colors.danger} strokeWidth={2.25} />
              <View style={styles.rowText}>
                <Text role="label" numberOfLines={1}>{row.mainText}</Text>
                {row.secondaryText ? (
                  <Text role="small" tone="muted" numberOfLines={1}>{row.secondaryText}</Text>
                ) : null}
              </View>
              {paid && priceCents ? (
                <View style={styles.addPrice}>
                  <Text role="caption" tone="onInk">{t("search.paid.addPrice", { price: placeCreatePrice(priceCents) })}</Text>
                </View>
              ) : (
                <Icon name="chevron-right" size={16} color={colors.muted} />
              )}
            </Pressable>
          ))}
        </View>
      )}
      <PaidAddCard target={paying} pricing={pricing} priceCents={priceCents} onClose={() => setPaying(null)} onOpen={onCreated} />
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, padding: space.lg, gap: space.md, backgroundColor: colors.paper },
  field: { letterSpacing: 0,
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
  addPrice: { paddingHorizontal: 10, paddingVertical: 6, borderRadius: radius.full, backgroundColor: colors.ink },
});
