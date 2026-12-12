import { useRouter } from "expo-router";
import { useState } from "react";
import { Modal, Pressable, ScrollView, StyleSheet, View } from "react-native";

import { Icon } from "@/components/icon";
import { Spinner } from "@/components/spinner";
import { Text } from "@/components/text";
import { useGate } from "@/features/auth";
import { useLocale, useT } from "@/lib/i18n/useT";
import { openCheckout, webReturnUrl } from "@/lib/web-return";
import { colors, pressedStyle, radius, space } from "@/theme";

import { createPlace } from "../api";
import { usePartnerCode } from "../partner-code";
import { useAddPricing } from "../queries";
import {
  defaultPlan,
  placeCreatePrice,
  refusalWords,
  startPlaceCreate,
  type PlaceCreatePlan,
  type PlaceCreatePricing,
} from "../place-create";
import { placeNoRefund } from "../premier";
import { PartnerCodeField } from "./partner-code-field";

// THE PAID ADD (MESITA-6289, the web's GeneratePlaceDialog paid card,
// MESITA-5180/5745/5761). "Add {name} to Mesita", the price (or the three
// products to pick from: "Add place" US$10 and "Add place with Premier"
// US$130, MESITA-6697), the partner code off either one (MESITA-6759), then
// "Pay {price} · Add to Mesita". With Premier as a subscription (MESITA-6466)
// Standard is picked first, Pro and Max say when and at what they renew, and
// the partner code field is gone (referral discounts do not apply). Only the start's Checkout answer opens
// Stripe; Checkout comes back to /place/add-done?place_create=<row>, and a
// guest who closes the sheet is sent there with cancel, which ends the
// unfinished session (or keeps a completed one). An existing place opens,
// free mode falls back to the free create, a refusal says why. A visitor pays
// with no account (MESITA-6761); only the free create still asks to sign in.

/** The add-done screen's address: Stripe appends ?place_create=<row>[&cancel=1]. */
export const ADD_DONE_PATH = "/place/add-done";

export type PaidAddTarget = { gid: string; name: string; address: string | null };

export function PaidAddCard({
  target,
  pricing,
  priceCents,
  onClose,
  onOpen,
}: {
  target: PaidAddTarget | null;
  /** The pricing read, for the options and the no-refunds line. */
  pricing: PlaceCreatePricing | null;
  /** The place's own price when the read is missing (a 402's). */
  priceCents: number | null;
  onClose: () => void;
  /** The place is on Mesita (it was, or charging turned off): open it. */
  onOpen: (placeId: string) => void;
}) {
  return (
    <Modal visible={target !== null} transparent animationType="fade" onRequestClose={onClose}>
      {target ? <Card key={target.gid} target={target} pricing={pricing} priceCents={priceCents} onClose={onClose} onOpen={onOpen} /> : null}
    </Modal>
  );
}

function Card({
  target,
  pricing: listPricing,
  priceCents,
  onClose,
  onOpen,
}: {
  target: PaidAddTarget;
  pricing: PlaceCreatePricing | null;
  priceCents: number | null;
  onClose: () => void;
  onOpen: (placeId: string) => void;
}) {
  const t = useT();
  const locale = useLocale();
  const router = useRouter();
  const member = useGate().member;
  // One price in every country (MESITA-6405): the same read as the list's.
  const pricing = useAddPricing() ?? listPricing;
  const options = pricing?.paid ? pricing.options : null;
  const [plan, setPlan] = useState<PlaceCreatePlan | null>(null);
  const picked = options ? (options.find((o) => o.plan === (plan ?? defaultPlan(options))) ?? null) : null;
  const placeCents = pricing?.paid ? pricing.price_cents : priceCents;
  const listCents = picked ? picked.total_cents : placeCents;
  // MESITA-6759: a referral code takes its percent off the whole payment,
  // the place alone included. The server quotes each option's total.
  const codeOn = pricing?.partnerCodes !== false && !!picked;
  const partner = usePartnerCode({ enabled: pricing?.partnerCodes !== false, listCents: (options ?? []).map((o) => o.total_cents), visitor: !member });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ text: string; retry: boolean } | null>(null);
  const optionCharge = (o: { total_cents: number }) => (codeOn ? partner.charge(o.total_cents) : o.total_cents);
  const price = picked ? placeCreatePrice(optionCharge(picked)) : listCents ? placeCreatePrice(listCents) : null;

  const pay = async () => {
    if (busy) return;
    setBusy(true);
    setError(null);
    const answer = await startPlaceCreate({
      googlePlaceId: target.gid,
      name: target.name,
      returnUrl: webReturnUrl(ADD_DONE_PATH),
      plan: picked ? picked.plan : null,
      partnerCode: codeOn ? (partner.applied?.code ?? null) : null,
      member,
    });
    if (answer.kind === "checkout") {
      const end = await openCheckout(answer.url, ADD_DONE_PATH);
      const cancelled = end.kind !== "returned" || end.params.cancel === "1";
      onClose();
      router.push({ pathname: ADD_DONE_PATH, params: { place_create: answer.rowId, gid: target.gid, ...(member ? {} : { visitor: "1" }), ...(cancelled ? { cancel: "1" } : {}) } });
      return;
    }
    if (answer.kind === "exists") {
      onClose();
      onOpen(answer.placeId);
      return;
    }
    if (answer.kind === "free" && !member) {
      setError({ text: t("search.paid.refused.sign_in"), retry: false });
    } else if (answer.kind === "free") {
      try {
        const made = await createPlace(target.gid);
        if (made.kind === "opened") {
          onClose();
          onOpen(made.id);
          return;
        }
      } catch {
        // said below
      }
      setError({ text: t("search.generate.addFailed"), retry: true });
    } else if (answer.kind === "code") {
      partner.refuse(answer.status, answer.message);
    } else {
      const words = refusalWords(answer.code, answer.error);
      setError({ text: words.said ?? t(words.key), retry: words.retry });
    }
    setBusy(false);
  };

  return (
    <View style={styles.scrim}>
      <View style={styles.card}>
        <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
          <Icon name="sparkles" size={28} strokeWidth={2.25} />
          <Text role="title" style={styles.center}>{busy ? t("search.generate.openingCheckout") : t("search.generate.addNamed", { name: target.name })}</Text>
          {error ? (
            <Text role="small" tone="danger" style={styles.center}>{error.text}</Text>
          ) : (
            <Text role="label" style={styles.center}>
              {options ? t("search.paid.pickOne") : price ? t("search.generate.onePayment", { price }) : ""}
            </Text>
          )}
          <View style={styles.place}>
            <Icon name="map-pin" size={20} strokeWidth={2.25} color={colors.muted} />
            <View style={styles.words}>
              <Text role="strong" numberOfLines={1}>{target.name}</Text>
              {target.address ? <Text role="caption" tone="muted" numberOfLines={2}>{target.address}</Text> : null}
            </View>
          </View>
          {options && picked ? (
            <View style={styles.options} accessibilityRole="radiogroup" accessibilityLabel={t("search.paid.options")}>
              {options.map((o) => {
                const on = o.plan === picked.plan;
                const total = placeCreatePrice(optionCharge(o));
                const list = placeCreatePrice(o.total_cents);
                return (
                  <Pressable
                    key={o.plan}
                    accessibilityRole="radio"
                    accessibilityState={{ selected: on, disabled: busy }}
                    disabled={busy}
                    onPress={() => setPlan(o.plan)}
                    style={({ pressed }) => [styles.option, on && styles.optionOn, pressed && pressedStyle]}
                  >
                    <View style={[styles.radio, on && styles.radioOn]} />
                    <View style={styles.words}>
                      <Text role="strong">{t(`search.paid.plan.${o.plan}.title`)}</Text>
                      <Text role="caption" tone="muted">{t(`search.paid.plan.${o.plan}.line`)}</Text>
                      {o.renewal ? (
                        <Text role="caption" tone="muted">
                          {t("search.paid.renews", { date: renewalDay(o.renewal.on, locale), price: placeCreatePrice(o.renewal.cents) })}
                        </Text>
                      ) : null}
                      {o.recommended ? <Text role="caption">{t("search.paid.recommended")}</Text> : null}
                    </View>
                    <View style={styles.total}>
                      {total !== list ? <Text role="caption" tone="muted" style={styles.struck}>{list}</Text> : null}
                      <Text role="strong">{total}</Text>
                    </View>
                  </Pressable>
                );
              })}
            </View>
          ) : null}
          {codeOn ? <PartnerCodeField state={partner} disabled={busy} /> : null}
          <View style={styles.stack}>
            <Pressable
              accessibilityRole="button"
              accessibilityState={{ disabled: busy || !price || (codeOn && partner.blocking) || (error !== null && !error.retry) }}
              disabled={busy || !price || (codeOn && partner.blocking) || (error !== null && !error.retry)}
              onPress={() => void pay()}
              style={({ pressed }) => [styles.go, (!price || (codeOn && partner.blocking) || (error !== null && !error.retry)) && styles.off, pressed && pressedStyle]}
            >
              {busy ? <Spinner onInk /> : <Text role="strong" tone="onInk">{error?.retry ? t("search.paid.tryAgain") : t("search.paid.pay", { price: price ?? "" })}</Text>}
            </Pressable>
            <Pressable accessibilityRole="button" disabled={busy} onPress={onClose} style={styles.cancel}>
              <Text role="strong" tone="muted">{t("search.paid.cancel")}</Text>
            </Pressable>
          </View>
          {options ? <Text role="caption" tone="muted" style={styles.center}>{placeNoRefund(pricing?.no_refund, locale)}</Text> : null}
        </ScrollView>
      </View>
    </View>
  );
}

/** "Dec 9, 2027" in the guest's language, the day the server named (UTC). */
function renewalDay(on: string, locale: string): string {
  const d = new Date(`${on}T00:00:00Z`);
  return Number.isNaN(d.getTime()) ? on : d.toLocaleDateString(locale, { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
}

const styles = StyleSheet.create({
  scrim: { flex: 1, backgroundColor: colors.scrim, alignItems: "center", justifyContent: "center", padding: space.lg },
  card: { width: "100%", maxHeight: "92%", borderRadius: radius["2xl"], backgroundColor: colors.paper, overflow: "hidden" },
  body: { padding: space.lg, gap: space.sm, alignItems: "center" },
  center: { textAlign: "center" },
  place: { alignSelf: "stretch", flexDirection: "row", gap: space.sm, backgroundColor: colors.fill, borderRadius: radius.xl, padding: space.md },
  words: { flex: 1, minWidth: 0, gap: 2 },
  options: { alignSelf: "stretch", gap: space.sm },
  option: { flexDirection: "row", alignItems: "center", gap: space.sm, padding: space.md, borderRadius: radius.xl, borderWidth: 1, borderColor: colors.border },
  optionOn: { borderColor: colors.ink, borderWidth: 2 },
  radio: { width: 18, height: 18, borderRadius: 9, borderWidth: 2, borderColor: colors.border },
  radioOn: { borderColor: colors.ink, backgroundColor: colors.ink },
  total: { alignItems: "flex-end" },
  struck: { textDecorationLine: "line-through" },
  stack: { alignSelf: "stretch", gap: 4, marginTop: space.sm },
  go: { minHeight: 48, borderRadius: radius.xl, backgroundColor: colors.ink, alignItems: "center", justifyContent: "center", paddingHorizontal: space.md },
  off: { opacity: 0.4 },
  cancel: { minHeight: 40, borderRadius: radius.xl, alignItems: "center", justifyContent: "center" },
});
