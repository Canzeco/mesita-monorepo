import { useMutation } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";

import { Icon } from "@/components/icon";
import { Screen } from "@/components/screen";
import { Skeleton } from "@/components/skeleton";
import { TaskFoot } from "@/components/task-foot";
import { Text } from "@/components/text";
import { EdgeError } from "@/lib/edge";
import { useT } from "@/lib/i18n/useT";
import { colors, pressedStyle, radius, space } from "@/theme";

import type { AddTarget } from "../add-door";
import { createPlace, waitPlaceBuilt } from "../api";
import { GooglePhoto } from "../components/google-photo";
import { defaultPlan, placeCreatePrice, type PlaceCreatePlan } from "../place-create";
import { verdictLine } from "../preview";
import { useAddPreview, useAddPricing } from "../queries";

/** ADD A PLACE, STEP 2 (Pato, MESITA-7138: "a pre-built profile, so it is
 *  clear which place is being added"): Google's photo, name, kind, address
 *  and review count (never its stars, MESITA-6801), then Add and Add with
 *  Premier side by side. While adding is free the foot adds it here. */
export function AddPreviewScreen({ target, onOpen, onPay }: {
  target: AddTarget;
  onOpen: (placeId: string) => void;
  onPay: (pick: { plan: PlaceCreatePlan | null; priceCents: number | null }) => void;
}) {
  const t = useT();
  const preview = useAddPreview(target.gid);
  const pricing = useAddPricing();
  const facts = preview.data;
  const options = pricing?.paid ? pricing.options : null;
  const [plan, setPlan] = useState<PlaceCreatePlan | null>(null);
  const picked = options ? (plan ?? defaultPlan(options)) : null;
  const refused = facts !== undefined && !facts.canAdd;
  const live = useRef(true);
  useEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
    };
  }, []);
  const [slow, setSlow] = useState(false);
  // FREE ONLY. A 402 (charging turned on after the price was read) goes on
  // to the checkout with the 402's price; it never creates.
  const create = useMutation({
    mutationFn: async () => {
      const made = await createPlace(target.gid);
      if (made.kind === "paid") return onPay({ plan: null, priceCents: made.priceCents });
      if (made.building) {
        const end = await waitPlaceBuilt(target.gid, () => live.current);
        if (end === "stopped") return;
        if (end === "slow") return setSlow(true);
      }
      if (live.current) onOpen(made.id);
    },
  });
  const err = create.error;
  const wrong = !err
    ? null
    : err instanceof EdgeError && err.code && typeof err.body.values === "object" && err.body.values !== null
      ? verdictLine(t, { reason: err.code, values: err.body.values as Record<string, string | number>, message: t("search.generate.addFailed") })
      : t("search.generate.addFailed");
  const name = facts?.name || target.name;
  const address = facts?.address || target.address;
  const paid = pricing?.paid === true;
  const single = paid && !options ? pricing.price_cents : null;
  const lines = [facts?.category, facts?.reviewCount ? t("create.reviews", { n: facts.reviewCount.toLocaleString("en-US") }) : null].filter(Boolean).join(" · ");
  return (
    <Screen
      tint={colors.paper}
      foot={
        refused || slow ? (
          <TaskFoot />
        ) : (
          <TaskFoot
            wrong={wrong}
            why={create.isPending ? t("search.return.building") : null}
            buttons={[
              {
                label: paid ? t("create.next") : t("create.addFree"),
                busy: create.isPending,
                disabled: pricing === null || target.gid === "",
                onPress: () => (paid ? onPay({ plan: picked, priceCents: single }) : create.mutate()),
              },
            ]}
          />
        )
      }
    >
      <View style={styles.profile}>
        <GooglePhoto url={facts?.photoUrl ?? null} author={facts?.photoAuthor ?? null} loading={preview.isPending} style={styles.photo} />
        <View style={styles.facts}>
          {name ? <Text role="title" accessibilityRole="header">{name}</Text> : <Skeleton style={styles.nameWait} />}
          {lines ? <Text role="small" tone="muted">{lines}</Text> : null}
          {address ? (
            <View style={styles.where}>
              <Icon name="map-pin" size={16} strokeWidth={2} color={colors.muted} />
              <Text role="small" tone="muted" style={styles.grow}>{address}</Text>
            </View>
          ) : null}
        </View>
      </View>
      {refused && facts ? (
        <View style={styles.refused} accessibilityLiveRegion="polite">
          <Text role="strong">{t("search.generate.refusedTitle")}</Text>
          <Text role="small" tone="muted">{verdictLine(t, facts)}</Text>
        </View>
      ) : slow ? (
        <Text role="body" accessibilityLiveRegion="polite">{t("search.return.addingLineThis")}</Text>
      ) : options ? (
        <View style={styles.options} accessibilityRole="radiogroup" accessibilityLabel={t("search.paid.options")}>
          {options.map((o) => {
            const on = o.plan === picked;
            return (
              <Pressable
                key={o.plan}
                accessibilityRole="radio"
                accessibilityState={{ checked: on }}
                accessibilityLabel={`${t(`create.plan.${o.plan}.title`)}, ${placeCreatePrice(o.total_cents)}`}
                onPress={() => setPlan(o.plan)}
                style={({ pressed }) => [styles.option, on && styles.optionOn, pressed && pressedStyle]}
              >
                <View style={[styles.radio, on && styles.radioOn]}>
                  {on ? <Icon name="check" size={14} strokeWidth={3} color={colors.onInk} /> : null}
                </View>
                <Text role="strong">{t(`create.plan.${o.plan}.title`)}</Text>
                <Text role="title">{placeCreatePrice(o.total_cents)}</Text>
                <Text role="caption" tone="muted">{t(`create.plan.${o.plan}.line`)}</Text>
              </Pressable>
            );
          })}
        </View>
      ) : single ? (
        <Text role="body">{t("search.generate.onePayment", { price: placeCreatePrice(single) })}</Text>
      ) : pricing === null ? (
        <View style={styles.options}>
          <Skeleton style={styles.optionWait} />
          <Skeleton style={styles.optionWait} />
        </View>
      ) : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  grow: { flex: 1 },
  profile: { borderRadius: radius.panel, borderWidth: 1, borderColor: colors.border, overflow: "hidden" },
  photo: { width: "100%", aspectRatio: 16 / 10 },
  facts: { padding: space.lg, gap: space.xs },
  nameWait: { height: 28, width: "60%", borderRadius: radius.md },
  where: { flexDirection: "row", gap: space.xs, marginTop: space.xs },
  refused: { gap: space.xs, padding: space.lg, borderRadius: radius.xl, backgroundColor: colors.fill },
  options: { flexDirection: "row", gap: space.md },
  option: { flex: 1, gap: space.xs, padding: space.md, borderRadius: radius.xl, borderWidth: 2, borderColor: colors.border },
  optionOn: { borderColor: colors.ink },
  optionWait: { flex: 1, height: 170, borderRadius: radius.xl },
  radio: { width: 24, height: 24, borderRadius: 12, borderWidth: 2, borderColor: colors.border, alignItems: "center", justifyContent: "center", marginBottom: space.sm },
  radioOn: { backgroundColor: colors.ink, borderColor: colors.ink },
});
