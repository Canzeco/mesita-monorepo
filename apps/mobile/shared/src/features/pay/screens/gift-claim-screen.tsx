import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useRouter, type Href } from "expo-router";
import { useState, type ReactNode } from "react";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";

import { moneyLabel } from "@/generated/shared/lib/money";
import { PageLoading } from "@/components/page-loading";
import { Button } from "@/components/button";
import { ErrorState } from "@/components/error-state";
import { GiftCardFace } from "@/components/gift-card-face";
import { Icon } from "@/components/icon";
import { Text } from "@/components/text";
import { useCapabilities } from "@/features/auth";
import { WALLET_KEY } from "@/features/wallet";
import { EdgeError } from "@/lib/edge";
import { useErrorCopy } from "@/lib/error-copy";
import { colors, radius, space } from "@/theme";

import { claimGiftLink, GIFT_LINK_REFUSAL, lookGiftLink } from "../gift-link-api";
import { features, placePath } from "@/lib/app-features";
import { useT } from "@/lib/i18n/useT";
import i18n from "@/lib/i18n/config";

/** The refusals that end the link: taking it again cannot work. */
const FINAL_REFUSALS = new Set(["gone", "claimed", "taken_back", "own_gift"]);

/** A friend's link, opened at /pay/gift/<token> — the native door to the
 *  web's /wallet/gift/<token> and its short /g/<token> (MESITA-5387): the
 *  gift card, then Take. Only a member reaches it: the phone has no
 *  signed-out view (MESITA-6842), so a signed-out friend signs in first and
 *  returns here with the link remembered. The look is consumer-gift-claim's
 *  `look` (docs/links/README.md). */
export function GiftClaimScreen({ token }: { token: string }) {
  if (!token) {
    return (
      <View style={styles.missing}>
        <Text role="body">{GIFT_LINK_REFUSAL.gone}</Text>
      </View>
    );
  }
  return <MemberClaim token={token} />;
}

function MemberClaim({ token }: { token: string }) {
  const t = useT();
  const router = useRouter();
  const queryClient = useQueryClient();
  // MESITA-7724: Payments off, a friend's gift is still taken; its credits
  // page does not open, so the button goes to Me, which says what is held.
  const paymentsOn = useCapabilities().payments;
  const openCredits = (id: string) => (
    <Button
      label={t(paymentsOn ? "pay.claim.openCard" : "app.label.done")}
      onPress={() => (paymentsOn ? router.replace({ pathname: "/wallet/place/[id]", params: { id } }) : router.replace("/me"))}
    />
  );
  const [busy, setBusy] = useState(false);
  const [claimError, setClaimError] = useState<string | null>(null);
  // A refusal that ends the link (MESITA-5993): no Try again under it.
  const [claimFinal, setClaimFinal] = useState(false);
  const [claimed, setClaimed] = useState<{ amountCents: number; currency: string; placeId: string | null } | null>(null);
  const look = useQuery({
    queryKey: ["gift-link", token],
    queryFn: ({ signal }) => lookGiftLink(token, signal),
  });
  const copy = useErrorCopy(look.error);

  if (look.isPending) return <PageLoading />;
  if (look.isError) {
    const code = look.error instanceof EdgeError ? look.error.code : "";
    if (FINAL_REFUSALS.has(code) && GIFT_LINK_REFUSAL[code]) {
      return (
        <Frame>
          <Text role="small">{GIFT_LINK_REFUSAL[code]}</Text>
        </Frame>
      );
    }
    return (
      <ErrorState
        title={t("pay.claim.openFailed")}
        message={copy.message}
        offline={copy.offline}
        requestId={copy.requestId}
        onRetry={() => void look.refetch()}
      />
    );
  }
  const gift = look.data;
  const name = gift.placeName ?? t("pay.label.thisPlace");
  const placeId = claimed?.placeId ?? gift.placeId;

  const take = () => {
    setBusy(true);
    setClaimError(null);
    claimGiftLink(token)
      .then((r) => {
        setClaimed({ amountCents: r.amountCents, currency: r.currency, placeId: r.placeId || gift.placeId });
        void queryClient.invalidateQueries({ queryKey: WALLET_KEY });
      })
      .catch((err: unknown) => {
        const code = err instanceof EdgeError ? err.code : "";
        setClaimFinal(FINAL_REFUSALS.has(code));
        setClaimError(GIFT_LINK_REFUSAL[code] ?? i18n.t("pay.send.takeFailed"));
      })
      .finally(() => setBusy(false));
  };

  let body;
  if (claimed) {
    body = (
      <>
        <GiftFace name={name} photo={null} amount={moneyLabel(claimed.amountCents, claimed.currency)} />
        <Text role="title">{moneyLabel(claimed.amountCents, claimed.currency)}{" "}{t("pay.label.isYours")}</Text>
        <Text role="small" tone="muted">{t("pay.claim.taken", { place: name })}</Text>
        {claimed.placeId ? openCredits(claimed.placeId) : null}
      </>
    );
  } else if (claimError) {
    // Any other failure (no connection, too many tries, a server error) keeps
    // the button under its line, so the guest can try again.
    body = (
      <>
        <Text role="small" accessibilityRole="alert">{claimError}</Text>
        {claimFinal ? null : <Button label={busy ? t("pay.label.taking") : t("pay.label.takeTheCredit")} busy={busy} onPress={take} />}
      </>
    );
  } else if (gift.yours || gift.status === "claimed") {
    body = (
      <>
        <Text role="small">{gift.yours ? t("pay.send.alreadyYours", { place: name }) : GIFT_LINK_REFUSAL.claimed}</Text>
        {gift.yours && gift.placeId ? openCredits(gift.placeId) : null}
      </>
    );
  } else if (gift.status === "taken_back") {
    body = <Text role="small">{GIFT_LINK_REFUSAL.taken_back}</Text>;
  } else if (gift.status === "unknown") {
    // A status this build does not know: never offer Take on it.
    body = <Text role="small">{t("pay.send.openFailed")}</Text>;
  } else if (gift.mine) {
    body = <Text role="small">{GIFT_LINK_REFUSAL.own_gift}</Text>;
  } else {
    const amount = moneyLabel(gift.amountCents, gift.currency);
    body = (
      <>
        <GiftFace name={name} photo={null} amount={amount} />
        <Text role="title">{amount}</Text>
        <Text role="small" tone="muted">{t("pay.send.fromFriend", { place: name })}</Text>
        <Button label={busy ? t("pay.label.taking") : t("pay.label.takeTheCredit")} busy={busy} onPress={take} />
      </>
    );
  }

  return (
    <Frame>
      {body}
      {/* Mesita Wallet has no page for a place, and no card there before the gift is taken. */}
      {features.discovery && placeId && !claimed ? (
        <Pressable accessibilityRole="button" onPress={() => router.push(placePath(placeId) as Href)}>
          <Text role="label" tone="muted">{t("pay.label.open", { name })}</Text>
        </Pressable>
      ) : null}
    </Frame>
  );
}

function Frame({ children }: { children: ReactNode }) {
  const t = useT();
  return (
    <ScrollView style={styles.fill} contentContainerStyle={styles.page}>
      <View style={styles.badge}>
        <Icon strokeWidth={2} name="gift" size={20} />
      </View>
      <Text role="heading">{t("pay.send.creditFromFriend")}</Text>
      {children}
    </ScrollView>
  );
}

/** THE GIFT CARD (the web's GiftCardFace, MESITA-4333): the place and the
 *  amount on a card, as Send Gift packs it. */
function GiftFace({ name, photo, amount }: { name: string; photo: string | null; amount: string }) {
  const t = useT();
  return <GiftCardFace name={name} photo={photo} amount={amount} accessibilityLabel={t("pay.gift.cardLabel", { amount, place: name })} />;
}

const styles = StyleSheet.create({
  fill: { flex: 1, backgroundColor: colors.page },
  page: { padding: space.lg, gap: space.sm },
  missing: { flex: 1, backgroundColor: colors.page, alignItems: "center", justifyContent: "center", padding: space.lg },
  badge: { width: 40, height: 40, borderRadius: radius.lg, backgroundColor: colors.fill, alignItems: "center", justifyContent: "center", marginBottom: space.xs },
});
