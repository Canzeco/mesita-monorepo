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
import { placeCreatePrice } from "../place-create";
import { verdictLine } from "../preview";
import { useAddPreview, useAddPricing } from "../queries";

/** ADD A PLACE, STEP 2 (Pato, MESITA-7138: "a pre-built profile, so it is
 *  clear which place is being added"): Google's photo, name, kind, address
 *  and review count (never its stars, MESITA-6801), then what adding it gives
 *  and costs. While adding is free the foot adds it here. */
export function AddPreviewScreen({ target, onOpen, onPay }: {
  target: AddTarget;
  onOpen: (placeId: string) => void;
  onPay: (priceCents: number | null) => void;
}) {
  const t = useT();
  const preview = useAddPreview(target.gid);
  const pricing = useAddPricing();
  const facts = preview.data;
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
      if (made.kind === "paid") return onPay(made.priceCents);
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
  const price = paid ? pricing.price_cents : null;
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
                onPress: () => (paid ? onPay(price) : create.mutate()),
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
      ) : price ? (
        <View style={styles.option}>
          <Text role="title">{placeCreatePrice(price)}</Text>
          <Text role="caption" tone="muted">{t("create.sold.line")}</Text>
        </View>
      ) : pricing === null ? (
        <Skeleton style={styles.optionWait} />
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
  option: { gap: space.xs, padding: space.lg, borderRadius: radius.xl, borderWidth: 1, borderColor: colors.border },
  optionWait: { height: 84, borderRadius: radius.xl },
});
