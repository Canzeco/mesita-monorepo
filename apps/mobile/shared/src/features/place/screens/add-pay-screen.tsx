import { useState } from "react";
import { StyleSheet, View } from "react-native";

import { Screen } from "@/components/screen";
import { TaskFoot } from "@/components/task-foot";
import { Text } from "@/components/text";
import { useLocale, useT } from "@/lib/i18n/useT";
import { openCheckout, webReturnUrl } from "@/lib/web-return";
import { colors, radius, space } from "@/theme";

import type { AddTarget } from "../add-door";
import { createPlace, waitPlaceBuilt } from "../api";
import { GooglePhoto } from "../components/google-photo";
import { placeCreatePrice, refusalWords, startPlaceCreate } from "../place-create";
import { placeNoRefund } from "../premier";
import { useAddPreview, useAddPricing } from "../queries";

/** The add-done screen's address: Stripe appends ?place_create=<row>[&cancel=1]. */
const ADD_DONE_PATH = "/place/add-done";

/** ADD A PLACE, STEP 3 (MESITA-7138): the place, what is bought, the total,
 *  then Stripe Checkout (MESITA-6289). Every amount is the server's.
 *  A place already on Mesita opens, free mode falls back to the free create,
 *  a refusal says why. */
export function AddPayScreen({ target, priceCents, onOpen, onReturned }: {
  target: AddTarget;
  /** The place's own price when the pricing read has none (a 402's). */
  priceCents: number | null;
  onOpen: (placeId: string) => void;
  onReturned: (rowId: string, cancelled: boolean) => void;
}) {
  const t = useT();
  const locale = useLocale();
  const pricing = useAddPricing();
  const facts = useAddPreview(target.gid).data;
  const read = pricing?.paid ? pricing.price_cents : null;
  const cents = read ?? priceCents;
  const price = cents ? placeCreatePrice(cents) : null;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ text: string; retry: boolean } | null>(null);
  const name = facts?.name || target.name;
  const address = facts?.address || target.address;

  const pay = async () => {
    if (busy) return;
    setBusy(true);
    setError(null);
    const answer = await startPlaceCreate({
      googlePlaceId: target.gid,
      name,
      returnUrl: webReturnUrl(ADD_DONE_PATH),
    });
    if (answer.kind === "checkout") {
      const end = await openCheckout(answer.url, ADD_DONE_PATH);
      setBusy(false);
      onReturned(answer.rowId, end.kind !== "returned" || end.params.cancel === "1");
      return;
    }
    if (answer.kind === "exists") {
      // Still building (MESITA-6926): wait for it, then open it.
      if (answer.building) await waitPlaceBuilt(target.gid);
      onOpen(answer.placeId);
      return;
    }
    if (answer.kind === "free") {
      try {
        const made = await createPlace(target.gid);
        if (made.kind === "opened") {
          if (made.building) await waitPlaceBuilt(target.gid);
          onOpen(made.id);
          return;
        }
      } catch {
        // said below
      }
      setError({ text: t("search.generate.addFailed"), retry: true });
    } else {
      const words = refusalWords(answer.code, answer.error);
      setError({ text: words.said ?? t(words.key), retry: words.retry });
    }
    setBusy(false);
  };

  return (
    <Screen
      tint={colors.paper}
      foot={
        <TaskFoot
          wrong={error?.text ?? null}
          buttons={[
            {
              label: error?.retry ? t("search.paid.tryAgain") : price ? t("create.pay", { price }) : t("create.next"),
              busy,
              disabled: !price || (error !== null && !error.retry),
              onPress: () => void pay(),
            },
          ]}
        />
      }
    >
      <View style={styles.place}>
        <GooglePhoto url={facts?.photoUrl ?? null} author={null} loading={false} style={styles.photo} />
        <View style={styles.words}>
          <Text role="strong" numberOfLines={1}>{name}</Text>
          {address ? <Text role="caption" tone="muted" numberOfLines={2}>{address}</Text> : null}
        </View>
      </View>
      <View style={styles.bill}>
        <View style={styles.line}>
          <Text role="body" style={styles.words}>{t("create.sold.title")}</Text>
          <Text role="body">{price ?? "—"}</Text>
        </View>
        <View style={[styles.line, styles.total]}>
          <Text role="strong" style={styles.words}>{t("create.total")}</Text>
          <Text role="title">{price ?? "—"}</Text>
        </View>
      </View>
      {read ? <Text role="caption" tone="muted">{placeNoRefund(pricing?.no_refund, locale)}</Text> : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  place: { flexDirection: "row", alignItems: "center", gap: space.md },
  photo: { width: 64, height: 64, borderRadius: radius.lg },
  words: { flex: 1, minWidth: 0, gap: 2 },
  bill: { borderRadius: radius.panel, borderWidth: 1, borderColor: colors.border, paddingHorizontal: space.lg },
  line: { flexDirection: "row", alignItems: "center", gap: space.md, minHeight: 52 },
  total: { borderTopWidth: 1, borderTopColor: colors.border },
});
