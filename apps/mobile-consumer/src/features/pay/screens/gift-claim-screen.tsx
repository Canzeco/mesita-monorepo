import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Image } from "expo-image";
import { useRouter } from "expo-router";
import { useState, type ReactNode } from "react";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";

import { moneyLabel } from "@/generated/shared/lib/money";
import { Button } from "@/components/button";
import { ErrorState } from "@/components/error-state";
import { Icon } from "@/components/icon";
import { Skeleton } from "@/components/skeleton";
import { Text } from "@/components/text";
import { useGate, useRequireAccount } from "@/features/auth";
import { WALLET_KEY } from "@/features/wallet";
import { EdgeError } from "@/lib/edge";
import { useErrorCopy } from "@/lib/error-copy";
import { colors, radius, space } from "@/theme";

import { claimGiftLink, GIFT_LINK_REFUSAL, lookGiftLink, previewGiftLink } from "../api";
import { useT } from "@/lib/i18n/useT";
import i18n from "@/lib/i18n/config";

/** A friend's link, opened at /pay/gift/<token> — the native door to the
 *  web's /wallet/gift/<token> and its short /g/<token> (MESITA-5387): the
 *  gift card, then Take. A signed-out friend sees the gift first
 *  (consumer-gift-preview-get, MESITA-4229) and is asked to sign in only
 *  when taking it; a member's look is consumer-gift-claim's `look`. */
/** The refusals that end the link: taking it again cannot work. */
const FINAL_REFUSALS = new Set(["gone", "claimed", "taken_back", "own_gift"]);

export function GiftClaimScreen({ token }: { token: string }) {
  const { member } = useGate();
  if (!token) {
    return (
      <View style={styles.missing}>
        <Text role="body">{GIFT_LINK_REFUSAL.gone}</Text>
      </View>
    );
  }
  return member ? <MemberClaim token={token} /> : <SignedOutPreview token={token} />;
}

/** The gift before sign-in: what it holds and who sent it; Take asks to sign in. */
function SignedOutPreview({ token }: { token: string }) {
  const t = useT();
  const requireAccount = useRequireAccount();
  const preview = useQuery({
    queryKey: ["gift-preview", token],
    queryFn: ({ signal }) => previewGiftLink(token, signal),
    retry: (count, err) => !(err instanceof EdgeError && err.kind === "refusal") && count < 2,
  });
  const copy = useErrorCopy(preview.error);
  if (preview.isPending) return <Skeleton style={styles.fill} />;
  if (preview.isError) {
    if (preview.error instanceof EdgeError && preview.error.kind === "refusal") {
      return (
        <Frame>
          <Text role="small">{GIFT_LINK_REFUSAL.gone}</Text>
        </Frame>
      );
    }
    return <ErrorState title={t("pay.claim.openFailed")} message={copy.message} offline={copy.offline} requestId={copy.requestId} onRetry={() => void preview.refetch()} />;
  }
  const gift = preview.data;
  const amount = moneyLabel(gift.amountCents, gift.currency);
  const place = gift.placeName;
  const claimed = gift.status === "claimed";
  return (
    <Frame>
      <GiftFace name={place ?? "Mesita"} photo={gift.placePhoto} amount={amount} />
      <Text role="small" tone="muted">
        {claimed
          ? place ? t("pay.claim.claimed", { amount, place }) : t("pay.claim.claimedNoPlace", { amount })
          : place ? t("pay.claim.open", { amount, place }) : t("pay.claim.openNoPlace", { amount })}
      </Text>
      {claimed || gift.status !== "open" ? null : (
        <Button label="Take the credit" onPress={() => void requireAccount(`/pay/gift/${encodeURIComponent(token)}`)} />
      )}
    </Frame>
  );
}

function MemberClaim({ token }: { token: string }) {
  const t = useT();
  const router = useRouter();
  const queryClient = useQueryClient();
  const requireAccount = useRequireAccount();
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

  if (look.isPending) return <Skeleton style={styles.fill} />;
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
  const name = gift.placeName ?? "this place";
  const placeId = claimed?.placeId ?? gift.placeId;

  const take = () => {
    if (!requireAccount(`/pay/gift/${encodeURIComponent(token)}`)) return;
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
        <Text role="title">{moneyLabel(claimed.amountCents, claimed.currency)} is yours</Text>
        <Text role="small" tone="muted">{t("pay.claim.taken", { place: name })}</Text>
        {claimed.placeId ? (
          <Button label={t("pay.claim.openCard")} onPress={() => router.replace({ pathname: "/wallet/place/[id]", params: { id: claimed.placeId! } })} />
        ) : null}
      </>
    );
  } else if (claimError) {
    // Any other failure (no connection, too many tries, a server error) keeps
    // the button under its line, so the guest can try again.
    body = (
      <>
        <Text role="small" accessibilityRole="alert">{claimError}</Text>
        {claimFinal ? null : <Button label={busy ? "Taking…" : "Take the credit"} busy={busy} onPress={take} />}
      </>
    );
  } else if (gift.yours || gift.status === "claimed") {
    body = (
      <>
        <Text role="small">{gift.yours ? t("pay.send.alreadyYours", { place: name }) : GIFT_LINK_REFUSAL.claimed}</Text>
        {gift.yours && gift.placeId ? (
          <Button label={t("pay.claim.openCard")} onPress={() => router.replace({ pathname: "/wallet/place/[id]", params: { id: gift.placeId! } })} />
        ) : null}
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
        <Button label={busy ? "Taking…" : "Take the credit"} busy={busy} onPress={take} />
      </>
    );
  }

  return (
    <Frame>
      {body}
      {placeId && !claimed ? (
        <Pressable accessibilityRole="button" onPress={() => router.push({ pathname: "/place/[id]", params: { id: placeId } })}>
          <Text role="label" tone="muted">{`Open ${name}`}</Text>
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
  return (
    <View style={styles.giftCard} accessibilityRole="image" accessibilityLabel={t("pay.gift.cardLabel", { amount, place: name })}>
      <View style={styles.cardTop}>
        {photo ? (
          <Image source={{ uri: photo }} style={styles.mark} contentFit="cover" />
        ) : (
          <View style={styles.mark}>
            <Text role="label">{name.trim().charAt(0).toUpperCase() || "?"}</Text>
          </View>
        )}
        <Text role="label" tone="onInk" numberOfLines={2} style={styles.flex}>{name}</Text>
        <Icon name="gift" size={20} color={colors.onInk} />
      </View>
      <View>
        <Text role="cover" tone="onInk">{amount}</Text>
        <Text role="tag" tone="onInkSoft">Gift Card</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1, backgroundColor: colors.page },
  flex: { flex: 1 },
  page: { padding: space.lg, gap: space.sm },
  missing: { flex: 1, backgroundColor: colors.page, alignItems: "center", justifyContent: "center", padding: space.lg },
  badge: { width: 40, height: 40, borderRadius: radius.lg, backgroundColor: colors.fill, alignItems: "center", justifyContent: "center", marginBottom: space.xs },
  giftCard: { alignSelf: "center", width: "80%", aspectRatio: 1.586, borderRadius: radius["2xl"], backgroundColor: colors.brand, padding: space.lg, justifyContent: "space-between", marginVertical: space.md },
  cardTop: { flexDirection: "row", alignItems: "center", gap: space.sm },
  mark: { width: 28, height: 28, borderRadius: 14, backgroundColor: colors.fill, alignItems: "center", justifyContent: "center", overflow: "hidden" },
});
