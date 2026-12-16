import { Image } from "expo-image";
import { useEffect, useState } from "react";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";

import { Icon } from "@/components/icon";
import { Spinner } from "@/components/spinner";
import { Text } from "@/components/text";
import { PartnerCodeField, type PartnerCode } from "@/features/place";
import { moneyLabel } from "@/generated/shared/lib/money";
import { useLocale } from "@/lib/i18n/useT";
import { businessColors as colors, disabledOpacity, pressedStyle, radius, space } from "@/theme";

import type { BusinessT } from "../access/words";
import { GenerateSteps } from "../components/generate-steps";
import { previewGooglePlace, type AddTiers, type FoundPlace, type GooglePreview } from "./api";

// Add and claim's sheet body and its tier step (screens/add-screen.tsx).

const TIER_NAME = { 0: "Add place", 1: "Add place with Premier", 2: "Premier Max" } as const;
/** "US$20": dollars, never a bare "$" (it reads as pesos). */
const addPrice = (cents: number) => moneyLabel(cents, "USD");

export function AddBody({
  place,
  t,
  adding,
  building,
  error,
  onConfirm,
  onClose,
  tierStep,
  payNote,
}: {
  place: FoundPlace;
  t: BusinessT;
  adding: boolean;
  /** The place was added and its first build runs (MESITA-6926). */
  building: boolean;
  error: string | null;
  onConfirm: () => void;
  onClose: () => void;
  /** MESITA-6478: Standard / Pro / Max, while the add is paid. */
  tierStep: { tiers: AddTiers; plan: 0 | 1 | 2; onPlan: (plan: 0 | 1 | 2) => void; partner: PartnerCode } | null;
  payNote: string | null;
}) {
  const locale = useLocale();
  const blocked = tierStep?.partner.blocking === true;
  const picked = tierStep ? tierStep.tiers.options.find((o) => o.plan === tierStep.plan) : undefined;
  // undefined while the read runs, null when it failed.
  const [preview, setPreview] = useState<GooglePreview | null | undefined>(undefined);
  useEffect(() => {
    let live = true;
    if (!place.google_place_id) return;
    previewGooglePlace(place.google_place_id).then(
      (r) => live && setPreview(r),
      () => live && setPreview(null),
    );
    return () => {
      live = false;
    };
  }, [place.google_place_id]);
  const name = preview?.name || place.name || t("places.unnamed");
  const address = preview?.address || place.address;
  const rating = preview?.rating ? preview.rating.toFixed(1) : null;
  return (
    <ScrollView contentContainerStyle={styles.addBody}>
      <View style={styles.hero}>
        {preview?.photoUrl ? (
          <Image source={{ uri: preview.photoUrl }} style={StyleSheet.absoluteFill} contentFit="cover" />
        ) : (
          <Icon name="map-pin" size={32} color={colors.muted} />
        )}
        {preview?.photoUrl && preview.photoAuthor ? (
          <View style={styles.credit}>
            <Text role="caption" tone="onPhoto">
              {t("add.photoBy", { author: preview.photoAuthor })}
            </Text>
          </View>
        ) : null}
        <Pressable accessibilityRole="button" accessibilityLabel="Close" disabled={adding} onPress={onClose} style={styles.heroClose}>
          <Icon name="x" size={16} />
        </Pressable>
      </View>
      <View style={styles.addWords}>
        <Text role="heading">{name}</Text>
        {preview?.category || rating ? (
          <View style={styles.meta}>
            {preview?.category ? (
              <Text role="small" tone="muted">
                {preview.category}
              </Text>
            ) : null}
            {preview?.category && rating ? (
              <Text role="small" tone="muted">
                ·
              </Text>
            ) : null}
            {rating ? (
              <>
                <Icon name="star-filled" size={14} color={colors.muted} />
                <Text role="small" tone="muted">
                  {rating}
                  {preview?.reviewCount ? ` (${preview.reviewCount.toLocaleString("en-US")})` : ""}
                </Text>
              </>
            ) : null}
          </View>
        ) : null}
        {address ? (
          <Text role="small" tone="muted">
            {address}
          </Text>
        ) : null}
        <Text role="small" tone="muted">
          {t("add.notOnMesita")}
        </Text>
        {tierStep ? <TierStep step={tierStep} t={t} locale={locale} disabled={adding} /> : null}
        {error ? (
          <Text role="small" tone="danger" accessibilityRole="alert">
            {error}
          </Text>
        ) : null}
        {adding && building ? (
          <View style={styles.addingBox}>
            <Spinner size="sm" />
            <Text role="small" tone="muted" style={styles.center} accessibilityLiveRegion="polite">
              {t("add.building")}
            </Text>
          </View>
        ) : adding && tierStep ? (
          <View style={styles.addingBox}>
            <Spinner size="sm" />
            <Text role="small" tone="muted" style={styles.center} accessibilityLiveRegion="polite">
              {payNote ?? t("add.tiers.opening")}
            </Text>
          </View>
        ) : adding ? (
          <View style={styles.addingBox}>
            <GenerateSteps t={t} />
            <Text role="small" tone="muted" style={styles.center}>
              {t("add.adding")}
            </Text>
          </View>
        ) : (
          <View style={styles.addButtons}>
            <Pressable
              accessibilityRole="button"
              accessibilityState={{ disabled: blocked }}
              disabled={blocked}
              onPress={onConfirm}
              style={({ pressed }) => [styles.addPrimary, blocked && { opacity: disabledOpacity }, pressed && pressedStyle]}
            >
              <Icon name="plus" size={16} color={colors.onInk} />
              <Text role="label" tone="onInk">
                {picked ? `Pay ${addPrice(tierStep!.partner.charge(picked.total_cents))} · Add and claim` : "Add and claim"}
              </Text>
            </Pressable>
            <Pressable accessibilityRole="button" onPress={onClose} style={({ pressed }) => [styles.addCancel, pressed && pressedStyle]}>
              <Text role="label">Cancel</Text>
            </Pressable>
          </View>
        )}
      </View>
    </ScrollView>
  );
}

/** "Add place" / "Add place with Premier" (web-business AddTierStep, MESITA-6697). */
export function TierStep({
  step,
  t,
  locale,
  disabled,
}: {
  step: { tiers: AddTiers; plan: 0 | 1 | 2; onPlan: (plan: 0 | 1 | 2) => void; partner: PartnerCode };
  t: BusinessT;
  locale: string;
  disabled: boolean;
}) {
  const day = (on: string) => {
    const d = new Date(`${on}T00:00:00Z`);
    return Number.isNaN(d.getTime()) ? on : d.toLocaleDateString(locale, { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
  };
  const noRefund = step.tiers.noRefund ? (locale.startsWith("es") ? step.tiers.noRefund.es : step.tiers.noRefund.en) : null;
  return (
    <View style={styles.tiers}>
      <Text role="label">{t("add.tiers.pickOne")}</Text>
      <View accessibilityRole="radiogroup" style={styles.tiers}>
        {step.tiers.options.map((o) => {
          const on = o.plan === step.plan;
          return (
            <Pressable
              key={o.plan}
              accessibilityRole="radio"
              accessibilityState={{ selected: on, disabled }}
              disabled={disabled}
              onPress={() => step.onPlan(o.plan)}
              style={({ pressed }) => [styles.tier, on && styles.tierOn, pressed && pressedStyle]}
            >
              <View style={[styles.radio, on && styles.radioOn]} />
              <View style={styles.flex}>
                <Text role="label">{o.plan === 2 ? TIER_NAME[2] : t(`add.tiers.name.${o.plan}`)}</Text>
                <Text role="caption" tone="muted">
                  {o.plan === 2 ? "" : t(`add.tiers.plan.${o.plan}`)}
                </Text>
                {o.renewal ? (
                  <Text role="caption" tone="muted">
                    {t("add.tiers.renews", { date: day(o.renewal.on), price: addPrice(o.renewal.cents) })}
                  </Text>
                ) : null}
                {o.recommended ? <Text role="caption">{t("add.tiers.recommended")}</Text> : null}
              </View>
              <View style={styles.total}>
                {step.partner.applied ? (
                  <Text role="caption" tone="muted" style={styles.struck}>
                    {addPrice(o.total_cents)}
                  </Text>
                ) : null}
                <Text role="label">{addPrice(step.partner.charge(o.total_cents))}</Text>
              </View>
            </Pressable>
          );
        })}
      </View>
      <PartnerCodeField state={step.partner} disabled={disabled} />
      <Text role="caption" tone="muted">
        {t("add.tiers.noControl")}
      </Text>
      {noRefund ? (
        <Text role="caption" tone="muted">
          {noRefund}
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, minWidth: 0 },
  center: { textAlign: "center" },
  addBody: { paddingBottom: space.xxl },
  hero: { aspectRatio: 16 / 10, backgroundColor: colors.fill, alignItems: "center", justifyContent: "center", overflow: "hidden" },
  credit: { position: "absolute", left: space.md, bottom: space.sm, paddingHorizontal: space.sm, paddingVertical: 2, borderRadius: radius.full, backgroundColor: colors.dim },
  heroClose: { position: "absolute", top: space.md, right: space.md, width: 36, height: 36, borderRadius: 18, backgroundColor: colors.paperGlass, alignItems: "center", justifyContent: "center" },
  addWords: { padding: 20, gap: space.md },
  meta: { flexDirection: "row", alignItems: "center", gap: 6 },
  addingBox: { alignItems: "center", gap: space.sm, paddingVertical: space.xs },
  addButtons: { gap: space.sm },
  tiers: { gap: space.sm },
  tier: { flexDirection: "row", alignItems: "center", gap: space.sm, padding: space.md, borderRadius: radius.xl, borderWidth: 1, borderColor: colors.border },
  tierOn: { borderColor: colors.ink, borderWidth: 2 },
  radio: { width: 18, height: 18, borderRadius: 9, borderWidth: 2, borderColor: colors.border },
  total: { alignItems: "flex-end" },
  struck: { textDecorationLine: "line-through" },
  radioOn: { borderColor: colors.ink, backgroundColor: colors.ink },
  addPrimary: { height: 44, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6, borderRadius: radius.full, backgroundColor: colors.business },
  addCancel: { height: 44, alignItems: "center", justifyContent: "center", borderRadius: radius.full, borderWidth: 1, borderColor: colors.border },
});
