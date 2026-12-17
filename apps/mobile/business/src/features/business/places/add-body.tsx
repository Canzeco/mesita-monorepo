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
  tierStep: { tiers: AddTiers; partner: PartnerCode } | null;
  payNote: string | null;
}) {
  const locale = useLocale();
  const blocked = tierStep?.partner.blocking === true;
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
                {tierStep ? `Pay ${addPrice(tierStep.partner.charge(tierStep.tiers.totalCents))} · Add and claim` : "Add and claim"}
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

/** The place and its price (web-business AddTierStep, MESITA-7219). */
export function TierStep({
  step,
  t,
  locale,
  disabled,
}: {
  step: { tiers: AddTiers; partner: PartnerCode };
  t: BusinessT;
  locale: string;
  disabled: boolean;
}) {
  const noRefund = step.tiers.noRefund ? (locale.startsWith("es") ? step.tiers.noRefund.es : step.tiers.noRefund.en) : null;
  return (
    <View style={styles.tiers}>
      <View style={styles.tier}>
        <View style={styles.flex}>
          <Text role="label">{t("add.tiers.name")}</Text>
          <Text role="caption" tone="muted">{t("add.tiers.line")}</Text>
        </View>
        <View style={styles.total}>
          {step.partner.applied ? (
            <Text role="caption" tone="muted" style={styles.struck}>
              {addPrice(step.tiers.totalCents)}
            </Text>
          ) : null}
          <Text role="label">{addPrice(step.partner.charge(step.tiers.totalCents))}</Text>
        </View>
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
