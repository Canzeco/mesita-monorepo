import { useState, type ReactNode } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Alert, Platform, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { isPlatformPaySupported } from "@stripe/stripe-react-native";

import { PageLoading } from "@/components/page-loading";
import { CardMark } from "@/components/card-mark";
import { ErrorState } from "@/components/error-state";
import { Icon } from "@/components/icon";
import { Spinner } from "@/components/spinner";
import { Text } from "@/components/text";
import { defaultCardId, LAST_CARD_KEY, readLastCard, writeLastCard } from "@/features/pay";
import { EdgeError } from "@/lib/edge";
import { env } from "@/lib/env";
import { useErrorCopy } from "@/lib/error-copy";
import { toast } from "@/lib/toast";
import { colors, pressedStyle, radius, space } from "@/theme";

import { CARD_REFUSAL, listCards, MAX_SAVED_CARDS, type PayMethod, removeCard, setPayMethod } from "../cards";
import { useT } from "@/lib/i18n/useT";

// PAYMENT METHODS (MESITA-5399; redesigned white, MESITA-7139): two boxes of
// rows. Cards: each saved card with its network's mark and a trash button,
// then Add card. Wallets: Apple Pay and Google Pay, always both, so the page
// says what Mesita takes; the one this phone cannot use says why. Tapping a
// row makes it the guest's default, shown by a filled check. Apple Pay needs the build's
// merchant id (EXPO_PUBLIC_APPLE_MERCHANT_ID, MESITA-5842; Pato creates it in
// MESITA-5914): without it the row reads "Not available yet" and the phone is
// never asked. With it, as Google Pay, the SDK's own isPlatformPaySupported
// says whether this phone's wallet is ready.

/** Whether this phone's wallet is ready, asked once and cached; a native
 *  failure (no Play Services, SDK not yet initialized) reads as "not on this
 *  phone" rather than throwing (MESITA-5399 §4). The same key as the buy
 *  screen's, so the phone is asked once. */
function useWalletSupport(testMode: boolean) {
  return useQuery({
    queryKey: ["wallet-ready", testMode],
    queryFn: () => isPlatformPaySupported({ googlePay: { testEnv: testMode } }).catch(() => false),
    enabled: Platform.OS === "android" || (Platform.OS === "ios" && !!env.appleMerchantId),
    staleTime: Infinity,
  });
}

export function CardScreen({ onAddCard }: { onAddCard: () => void }) {
  const t = useT();
  const queryClient = useQueryClient();
  const query = useQuery({ queryKey: ["cards"], queryFn: ({ signal }) => listCards(signal) });
  const copy = useErrorCopy(query.error);
  const walletReady = useWalletSupport(query.data?.testMode ?? false);
  // Which saved card is the default: this phone's last pick (the web's
  // lastCard), else the one in use, else the first usable (MESITA-5989).
  const lastCard = useQuery({ queryKey: LAST_CARD_KEY, queryFn: readLastCard, staleTime: Infinity });
  // The guest's last pick here, shown before the server answers and kept
  // after (the deleted web guest app's `picked`, PaymentMethodsPage.tsx).
  const [picked, setPicked] = useState<PayMethod | null>(null);
  const [saving, setSaving] = useState(false);
  const [said, setSaid] = useState<string | null>(null);
  // The card whose remove is in flight.
  const [removing, setRemoving] = useState<string | null>(null);

  if (query.isPending) return <PageLoading />;
  if (query.isError) return <ErrorState title={t("me.methods.cardsFailed")} message={t("bookings.list.checkConnection")} offline={copy.offline} requestId={copy.requestId} onRetry={() => void query.refetch()} />;

  const { cards, testMode, payMethod } = query.data;
  const checked = picked ?? payMethod;
  const defaultCard = defaultCardId(cards.filter((card) => !card.expired), lastCard.data ?? null);

  const choose = (next: PayMethod, cardId?: string) => {
    if (saving || (checked === next && (next !== "card" || !cardId || cardId === defaultCard))) return;
    setSaid(null);
    // The picked card lights at once; it is remembered (and the purchase and
    // Prepay cards re-read) only once the server takes the method, and rolls
    // back with it when refused.
    const lastBefore = lastCard.data ?? null;
    if (cardId) queryClient.setQueryData(LAST_CARD_KEY, cardId);
    const before = picked;
    setPicked(next);
    setSaving(true);
    void setPayMethod(next)
      .then(async () => {
        if (cardId) {
          await writeLastCard(cardId);
          void queryClient.invalidateQueries({ queryKey: ["pay-card"] });
          void queryClient.invalidateQueries({ queryKey: ["bill-offer"] });
        }
        await queryClient.invalidateQueries({ queryKey: ["cards"] });
      })
      .catch((err: unknown) => {
        setPicked(before);
        if (cardId) queryClient.setQueryData(LAST_CARD_KEY, lastBefore);
        const code = err instanceof EdgeError ? err.code : "";
        setSaid(t((code && CARD_REFUSAL[code]) || "me.methods.defaultFailed", { max: MAX_SAVED_CARDS }));
      })
      .finally(() => setSaving(false));
  };

  // REMOVE ON THE ROW (the deleted web guest app's PaymentMethodsPage, MESITA-6289): a trash
  // button beside each saved card, asked once, the list read again after.
  const askRemove = (id: string, title: string) => {
    if (removing) return;
    Alert.alert(t("me.methods.removeTitle", { card: title }), t("me.methods.addAgain"), [
      { text: t("app.label.cancel"), style: "cancel" },
      {
        text: t("app.label.remove"),
        style: "destructive",
        onPress: () => {
          setRemoving(id);
          setSaid(null);
          void removeCard(id)
            .then(async () => {
              toast(t("me.methods.removed"));
              await queryClient.invalidateQueries({ queryKey: ["cards"] });
              void queryClient.invalidateQueries({ queryKey: ["pay-card"] });
            })
            .catch((err: unknown) => {
              const code = err instanceof EdgeError ? err.code : "";
              setSaid(t((code && CARD_REFUSAL[code]) || "me.methods.removeFailed", { max: MAX_SAVED_CARDS }));
            })
            .finally(() => setRemoving(null));
        },
      },
    ]);
  };

  const cardDefault = checked !== "apple_pay" && checked !== "google_pay";
  const full = cards.length >= MAX_SAVED_CARDS;
  const ios = Platform.OS === "ios";
  const wallet = (key: "apple_pay" | "google_pay"): { line: string; usable: boolean } => {
    const here = ios === (key === "apple_pay");
    if (!here) return { line: t(key === "apple_pay" ? "me.methods.onIphone" : "me.methods.onAndroid"), usable: false };
    if (ios && !env.appleMerchantId) return { line: t("me.methods.notYet"), usable: false };
    return walletReady.data ? { line: t("me.methods.onPhone"), usable: true } : { line: t("me.methods.notOnPhone"), usable: false };
  };

  return (
    <ScrollView style={styles.fill} contentContainerStyle={styles.page}>
      {testMode ? <Text role="small" tone="muted">{t("me.methods.testMode")}</Text> : null}
      <View style={styles.box}>
        {cards.map((card, at) => {
          const brand = card.brand ? card.brand.charAt(0).toUpperCase() + card.brand.slice(1) : t("app.label.card");
          const title = `${brand} ···· ${card.last4}`;
          const exp = card.expired ? t("me.methods.expired") : card.exp ? t("me.methods.expires", { date: card.exp }) : "";
          return (
            <Row
              key={card.id}
              first={at === 0}
              mark={{ brand: card.brand ?? "" }}
              title={title}
              line={exp}
              on={cardDefault && !card.expired && card.id === defaultCard}
              onPick={card.expired ? null : () => choose("card", card.id)}
              saving={saving}
              // Its own button beside the row's, so a screen reader reaches both.
              trailing={
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={t("settings.label.remove", { title })}
                  accessibilityState={{ busy: removing === card.id, disabled: removing !== null }}
                  disabled={removing !== null}
                  onPress={() => askRemove(card.id, title)}
                  style={({ pressed }) => [styles.remove, pressed && pressedStyle]}
                >
                  {removing === card.id ? <Spinner /> : <Icon name="trash-2" size={18} strokeWidth={2} color={colors.muted} />}
                </Pressable>
              }
            />
          );
        })}
        {full ? null : (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t("settings.label.addCard")}
            onPress={onAddCard}
            style={({ pressed }) => [styles.row, styles.pad, cards.length > 0 && styles.line, pressed && pressedStyle]}
            testID="add-card"
          >
            <View style={[styles.mark, styles.plus]}>
              <Icon name="plus" size={18} strokeWidth={2.25} color={colors.onInk} />
            </View>
            <Text role="strong" style={styles.grow}>{t("settings.label.addCard")}</Text>
            <Icon name="chevron-right" size={18} strokeWidth={2} color={colors.muted} />
          </Pressable>
        )}
      </View>
      <View style={styles.box}>
        {(["apple_pay", "google_pay"] as const).map((key, at) => {
          const { line, usable } = wallet(key);
          return (
            <Row
              key={key}
              first={at === 0}
              mark={key}
              title={key === "apple_pay" ? "Apple Pay" : "Google Pay"}
              line={line}
              on={usable && checked === key}
              onPick={usable ? () => choose(key) : null}
              saving={saving}
            />
          );
        })}
      </View>
      {said ? <Text role="small" tone="danger" accessibilityLiveRegion="polite">{said}</Text> : null}
      <Text role="small" tone="muted" style={styles.foot}>{t("me.methods.explain")}</Text>
    </ScrollView>
  );
}

/** One way to pay. With `onPick` the row is the radio; without, it only reads. */
function Row({ first, mark, title, line, on, onPick, saving, trailing }: {
  first: boolean;
  mark: "apple_pay" | "google_pay" | { brand: string };
  title: string;
  line: string;
  on: boolean;
  onPick: (() => void) | null;
  saving: boolean;
  trailing?: ReactNode;
}) {
  return (
    <View style={[styles.row, !first && styles.line]}>
      <Pressable
        accessibilityRole={onPick ? "radio" : undefined}
        accessibilityLabel={line ? `${title}, ${line}` : title}
        accessibilityState={onPick ? { checked: on, disabled: saving } : undefined}
        disabled={!onPick || saving}
        onPress={onPick ?? undefined}
        style={({ pressed }) => [styles.row, styles.pad, styles.grow, pressed && pressedStyle]}
      >
        <View style={styles.mark}>
          <CardMark of={mark} />
        </View>
        <View style={styles.grow}>
          <Text role="strong" tone={onPick ? "ink" : "muted"} numberOfLines={1}>{title}</Text>
          {line ? <Text role="caption" tone="muted" numberOfLines={1}>{line}</Text> : null}
        </View>
        {onPick ? (
          <View style={[styles.radio, on && styles.radioOn]}>
            {on ? <Icon name="check" size={14} strokeWidth={3} color={colors.onInk} /> : null}
          </View>
        ) : null}
      </Pressable>
      {trailing}
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1, backgroundColor: colors.paper },
  page: { padding: space.lg, gap: space.lg },
  box: { borderRadius: radius.panel, borderWidth: 1, borderColor: colors.border, overflow: "hidden" },
  row: { flexDirection: "row", alignItems: "center" },
  pad: { minHeight: 72, gap: space.md, paddingHorizontal: space.lg },
  line: { borderTopWidth: 1, borderTopColor: colors.border },
  grow: { flex: 1 },
  mark: { width: 48, height: 34, borderRadius: radius.md, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.paper, alignItems: "center", justifyContent: "center" },
  plus: { backgroundColor: colors.ink, borderColor: colors.ink },
  radio: { width: 24, height: 24, borderRadius: radius.full, borderWidth: 2, borderColor: colors.border, alignItems: "center", justifyContent: "center" },
  radioOn: { backgroundColor: colors.ink, borderColor: colors.ink },
  remove: { width: 44, height: 72, marginRight: space.xs, alignItems: "center", justifyContent: "center" },
  foot: { textAlign: "center" },
});
