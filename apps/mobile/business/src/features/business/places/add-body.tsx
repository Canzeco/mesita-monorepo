import { Image } from "expo-image";
import { useEffect, useState } from "react";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";

import { Icon } from "@/components/icon";
import { Skeleton } from "@/components/skeleton";
import { Spinner } from "@/components/spinner";
import { Text } from "@/components/text";
import { PartnerCodeField, type PartnerCode } from "@/features/place";
import { moneyLabel } from "@/generated/shared/lib/money";
import { useLocale } from "@/lib/i18n/useT";
import { businessColors as colors, cardVeil, disabledOpacity, pressedStyle, radius, space, tileHeight } from "@/theme";

import { useCapabilities } from "../access/queries";
import type { BusinessT } from "../access/words";
import { GenerateSteps } from "../components/generate-steps";
import { previewGooglePlace, type AddTiers, type FoundPlace, type GooglePreview } from "./api";

// Add and claim's sheet body (screens/add-screen.tsx).
//
// THE GUEST'S BOX (MESITA-7637, Pato 2026-12-21: "use same as guest app"):
// the twin of web-business AddPlaceDialog (MESITA-7636), itself the guest
// web's Add a place box, design B (MESITA-7463). The photo fills the top
// with the name over a dark fade and a white close, then the price (always
// US$, MESITA-7534) with "once, no subscription", five lines with pink
// checks (four while reservations are off), the black button with the
// price, the Stripe line. No stars
// (MESITA-7463), no network named (MESITA-5265); the photo's author credit
// stays. Only the wiring is Business's: the last line (you claim it next)
// and what follows the payment, the claim sheet. Change both apps together.

/** "US$20": dollars, never a bare "$" (it reads as pesos). */
const addPrice = (cents: number) => moneyLabel(cents, "USD");

const GETS = ["built", "facts", "map", "reserve", "claim"] as const;

/** The name's fade: the photo darkens toward its foot. */
const fade = `linear-gradient(to bottom, ${cardVeil.colors.map((c, i) => `${c} ${cardVeil.stops[i]}`).join(", ")})`;

export function AddBody({
  place,
  t,
  adding,
  building,
  error,
  onConfirm,
  onClose,
  tiers,
  partner,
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
  /** What adding costs (MESITA-6478): undefined while read, null when free. */
  tiers: AddTiers | null | undefined;
  /** The referral code off the price (MESITA-6759). */
  partner: PartnerCode;
  payNote: string | null;
}) {
  const locale = useLocale();
  // MESITA-7700: the pitch promises no reservations while they are off.
  const reservationsOn = useCapabilities().reservations;
  const pending = tiers === undefined;
  const blocked = pending || (!!tiers && partner.blocking);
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
  const where = [preview?.category, preview?.address || place.address].filter(Boolean).join(" · ");
  const listCents = tiers ? tiers.totalCents : null;
  const charged = listCents !== null ? partner.charge(listCents) : null;
  const noRefund = tiers?.noRefund ? (locale.startsWith("es") ? tiers.noRefund.es : tiers.noRefund.en) : null;
  return (
    <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
      <View style={styles.band}>
        {preview?.photoUrl ? (
          <Image source={{ uri: preview.photoUrl }} style={StyleSheet.absoluteFill} contentFit="cover" />
        ) : (
          <View style={styles.bandMark}>
            {preview === undefined ? <Spinner size="sm" onInk /> : <Icon name="map-pin" size={28} color={colors.onPhotoSoft} />}
          </View>
        )}
        <View style={[StyleSheet.absoluteFill, { experimental_backgroundImage: fade }]} pointerEvents="none" />
        {preview?.photoUrl && preview.photoAuthor ? (
          <View style={styles.credit}>
            <Text role="caption" tone="onPhoto" numberOfLines={1}>
              {t("add.photoBy", { author: preview.photoAuthor })}
            </Text>
          </View>
        ) : null}
        <View style={styles.bandWords}>
          <Text role="bandTitle" tone="onPhoto" accessibilityRole="header" numberOfLines={2}>
            {name}
          </Text>
          {where ? (
            <Text role="small" tone="onPhotoSoft" numberOfLines={1}>
              {where}
            </Text>
          ) : null}
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t("common.label.close")}
          disabled={adding}
          onPress={onClose}
          style={({ pressed }) => [styles.close, adding && { opacity: disabledOpacity }, pressed && pressedStyle]}
        >
          <Icon name="x" size={20} strokeWidth={2.2} />
        </Pressable>
      </View>

      <View style={styles.words}>
        {listCents !== null || pending ? (
          <View style={styles.price}>
            {charged === null ? (
              <Skeleton style={styles.priceWait} />
            ) : (
              <View style={styles.priceRow}>
                <Text role="planPrice">{addPrice(charged)}</Text>
                {listCents !== null && charged !== listCents ? (
                  <Text role="label" tone="muted" style={styles.struck}>
                    {addPrice(listCents)}
                  </Text>
                ) : null}
              </View>
            )}
            <Text role="small" tone="muted">
              {t("add.box.once")}
            </Text>
          </View>
        ) : null}

        <View style={styles.gets}>
          {GETS.filter((k) => k !== "reserve" || reservationsOn).map((k) => (
            <View key={k} style={styles.get}>
              <Icon name="check" size={18} strokeWidth={2.6} color={colors.mesitaOne} />
              <Text role="small" tone="muted" style={styles.flex}>
                {t(`add.box.gets.${k}`)}
              </Text>
            </View>
          ))}
        </View>

        {tiers ? <PartnerCodeField state={partner} disabled={adding} /> : null}

        <View style={styles.foot}>
          {error ? (
            <Text role="label" tone="danger" accessibilityRole="alert">
              {error}
            </Text>
          ) : null}
          {adding && building ? (
            <View style={styles.status} accessibilityLiveRegion="polite">
              <Spinner size="sm" />
              <Text role="label" style={styles.flex}>
                {t("add.building")}
              </Text>
            </View>
          ) : adding && tiers ? (
            <View style={styles.status} accessibilityLiveRegion="polite">
              <Spinner size="sm" />
              <Text role="label" style={styles.flex}>
                {payNote ?? t("add.tiers.opening")}
              </Text>
            </View>
          ) : adding ? (
            <View style={[styles.status, styles.statusSteps]}>
              <GenerateSteps t={t} />
              <Text role="small" tone="muted" style={styles.center}>
                {t("add.adding")}
              </Text>
            </View>
          ) : (
            <Pressable
              accessibilityRole="button"
              accessibilityState={{ disabled: blocked }}
              disabled={blocked}
              onPress={onConfirm}
              style={({ pressed }) => [styles.pay, blocked && { opacity: disabledOpacity }, pressed && pressedStyle]}
            >
              {pending ? <Spinner size="sm" onInk /> : <Icon name="sparkles" size={20} strokeWidth={2.2} color={colors.onInk} />}
              <Text role="strong" tone="onInk">
                {charged !== null ? t("add.box.pay", { price: addPrice(charged) }) : t("add.box.payFree")}
              </Text>
            </Pressable>
          )}
          {tiers ? (
            <Text role="caption" tone="muted" style={styles.center}>
              {t("add.box.stripe")}
              {noRefund ? ` ${noRefund}` : ""}
            </Text>
          ) : null}
        </View>
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, minWidth: 0 },
  center: { textAlign: "center" },
  body: { paddingBottom: space.xxl },
  band: { height: 220, backgroundColor: colors.photo, overflow: "hidden" },
  bandMark: { position: "absolute", top: 0, right: 0, bottom: 0, left: 0, alignItems: "center", justifyContent: "center", paddingBottom: space.xxl },
  credit: { position: "absolute", top: space.lg, left: space.lg, maxWidth: "60%", paddingHorizontal: 10, paddingVertical: space.xs, borderRadius: radius.full, backgroundColor: colors.scrim },
  bandWords: { position: "absolute", left: 20, right: 20, bottom: space.lg, gap: space.xs },
  close: { position: "absolute", top: space.md, right: space.md, width: 44, height: 44, borderRadius: radius.full, backgroundColor: colors.paper, alignItems: "center", justifyContent: "center" },
  words: { padding: 20, paddingBottom: space.xl, gap: 20 },
  price: { gap: space.xs },
  priceRow: { flexDirection: "row", alignItems: "baseline", flexWrap: "wrap", gap: space.md },
  priceWait: { height: 40, width: 120, borderRadius: radius.sm },
  struck: { textDecorationLine: "line-through" },
  gets: { gap: space.md },
  get: { flexDirection: "row", gap: space.md },
  foot: { gap: space.md },
  status: { flexDirection: "row", alignItems: "center", gap: space.md, padding: space.lg, borderRadius: radius.lg, backgroundColor: colors.fill },
  statusSteps: { flexDirection: "column", gap: space.sm },
  pay: { height: tileHeight, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: space.sm, paddingHorizontal: space.lg, borderRadius: radius.md, backgroundColor: colors.ink },
});
