import { useQuery, useQueryClient } from "@tanstack/react-query";
import * as Clipboard from "expo-clipboard";
import * as Crypto from "expo-crypto";
import { useRouter } from "expo-router";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Alert, Pressable, Share, StyleSheet, View } from "react-native";

import { currencyPrefix, moneyLabel, readAmount } from "@/generated/shared/lib/money";
import { AmountKeypad, pressKey } from "@/components/amount-keypad";
import { Button } from "@/components/button";
import { InstagramChannelMark, MessagesChannelMark, WhatsAppChannelMark } from "@/components/channel-marks";
import { ErrorState } from "@/components/error-state";
import { Icon } from "@/components/icon";
import { Screen } from "@/components/screen";
import { Skeleton } from "@/components/skeleton";
import { Text } from "@/components/text";
import { EdgeError } from "@/lib/edge";
import { colors, pressedStyle, radius, space } from "@/theme";

import {
  entryDate,
  getGiftLink,
  toWallet,
  walletQuery,
  giftLink,
  GIFT_PENDING,
  giftRefusal,
  isRefusal,
  sendCredit,
  takeBackCredit,
  WALLET_KEY,
  type LoyaltyCard,
} from "../api";
import { Mark } from "./loyalty-card-screen";
import { useT } from "@/lib/i18n/useT";
import { openExternal } from "@/lib/open-external";

// SEND GIFT (the web's /wallet/place/<id>/send, SendCreditPage, MESITA-5428).
// Open gifts first (MESITA-4390), then the amount on the twelve-key pad
// (MESITA-4333), Pack, then the gift card with one tap per channel
// (MESITA-4352): WhatsApp · Instagram · Messages · Copy link. Until a friend
// opens it, the sender can take it back. Every amount and refusal is the
// server's.

/** A packed gift keeps its card: sending everything can drop the place from
 *  the next read, and the link must stay on screen. */
type Packed = { card: LoyaltyCard; url: string; cents: number; giftId: string | null; reopened: boolean };

export function SendGiftScreen({ placeId }: { placeId: string }) {
  const t = useT();
  const router = useRouter();
  const client = useQueryClient();
  const wallet = useQuery(walletQuery(toWallet));
  const live = wallet.data?.cards.find((c) => c.placeId === placeId) ?? null;
  const [amount, setAmount] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // The server's "insufficient" refusal also offers Buy Credits (MESITA-6292,
  // the web's SendCredit `short`): the balance moved since the read.
  const [short, setShort] = useState(false);
  const [packed, setPacked] = useState<Packed | null>(null);
  const card = live ?? packed?.card ?? null;
  const [fresh, setFresh] = useState(false);
  const [opening, setOpening] = useState<string | null>(null);
  // One request id per amount: a retry after a lost answer replays, never sends twice.
  const attempt = useRef<{ id: string; cents: number } | null>(null);
  // Pay's Credits list reads the same wallet under its own key.
  const reread = () => {
    void client.invalidateQueries({ queryKey: WALLET_KEY });
  };

  useEffect(() => {
    if (wallet.data && !card) router.replace("/wallet/send");
  }, [wallet.data, card, router]);

  if (wallet.isError && !wallet.data) {
    return (
      <Screen center>
        <ErrorState title={t("pay.wallet.creditFailed")} message={t("pay.checkConnection")} onRetry={() => void wallet.refetch()} />
      </Screen>
    );
  }
  if (!card || !wallet.data) {
    return (
      <Screen>
        <Skeleton style={styles.placeBone} />
        <Skeleton style={styles.padBone} />
      </Screen>
    );
  }

  const shown = card;
  const currency = card.currency;
  const spendable = card.spendableCents;
  const canSend = wallet.data.canSend && !card.gone;
  const typed = readAmount(amount);
  const over = typed !== null && typed > spendable;
  const buy = card.gone || !card.sells ? null : () => router.push(`/place/${placeId}/offers`);

  async function pack() {
    const cents = readAmount(amount);
    if (!cents) {
      setError(t("pay.giftRefusal.amount_required"));
      return;
    }
    if (!attempt.current || attempt.current.cents !== cents) attempt.current = { id: Crypto.randomUUID(), cents };
    setBusy(true);
    setError(null);
    setShort(false);
    try {
      const r = await sendCredit({ placeId, amountCents: cents, requestId: attempt.current.id });
      attempt.current = null;
      reread();
      if (r.token) setPacked({ card: shown, url: giftLink(r.token), cents: r.amountCents, giftId: r.giftId || null, reopened: false });
      else {
        // A replay: the link went out on the first answer, which was lost.
        Alert.alert(t("pay.send.packedTitle"), t("pay.send.packedWaiting"));
        router.back();
      }
    } catch (err) {
      if (isRefusal(err)) attempt.current = null;
      setShort(err instanceof EdgeError && err.code === "insufficient");
      setError(giftRefusal(err, t("pay.send.failed"), currency));
    } finally {
      setBusy(false);
    }
  }

  async function reopen(giftId: string, cents: number) {
    setOpening(giftId);
    try {
      const token = await getGiftLink(giftId);
      if (token) setPacked({ card: shown, url: giftLink(token), cents, giftId, reopened: true });
      else Alert.alert(t("pay.send.linkGone"));
    } catch (err) {
      Alert.alert(giftRefusal(err, t("pay.send.openFailed")));
      reread();
    } finally {
      setOpening(null);
    }
  }

  async function takeBack(giftId: string) {
    setOpening(giftId);
    try {
      const r = await takeBackCredit(giftId);
      Alert.alert(t("pay.send.backInBalance", { amount: moneyLabel(r.amountCents, r.currency) }));
      if (live) setPacked(null);
      else router.back();
    } catch (err) {
      Alert.alert(giftRefusal(err, t("pay.send.takeBackFailed")));
    } finally {
      setOpening(null);
      reread();
    }
  }

  if (packed) {
    return <PackedGift card={card} packed={packed} busy={opening !== null} onDone={() => (packed.reopened ? setPacked(null) : router.back())} onTakeBack={takeBack} />;
  }

  const placePanel = (
    <View style={styles.place}>
      <Mark card={card} />
      <View style={styles.flex}>
        <Text role="small" tone="muted">{t("pay.send.giftAt")}</Text>
        <Text role="strong" numberOfLines={1}>{card.name}</Text>
        <Text role="small" tone="muted">{t("pay.send.upToAmount", { amount: moneyLabel(spendable, currency) })}</Text>
      </View>
    </View>
  );

  const openHere = wallet.data.sentLinks.filter((l) => l.place_id === placeId);
  if (!fresh && openHere.length > 0) {
    return (
      <Screen
        footer={
          <>
            <Button label="New gift" onPress={() => setFresh(true)} />
            <Text role="caption" tone="muted" style={styles.center}>{t("pay.send.orView")}</Text>
          </>
        }
      >
        {placePanel}
        <Text role="heading">{t("pay.send.waitingFriend")}</Text>
        {openHere.map((l) => {
          const shareable = l.can_share !== false;
          return (
            <Pressable
              key={l.gift_id}
              accessibilityRole="button"
              disabled={opening !== null}
              onPress={() => void (shareable ? reopen(l.gift_id, l.amount_cents) : takeBack(l.gift_id))}
              style={({ pressed }) => [styles.openGift, pressed && pressedStyle]}
            >
              <View style={[styles.mini, !shareable && styles.dim]}>
                <Icon name="gift" size={16} color={colors.onInk} />
              </View>
              <View style={styles.flex}>
                <Text role="numeric">{moneyLabel(l.amount_cents, currency)}</Text>
                <Text role="small" tone="muted">{`${t("pay.send.packedOn", { date: entryDate(l.created_at) })}${shareable ? "" : ` · ${t("pay.send.linkNotSaved")}`}`}</Text>
              </View>
              <View style={[styles.pill, shareable ? styles.pillInk : styles.pillQuiet]}>
                <Text role="label" tone={shareable ? "onInk" : "ink"}>{opening === l.gift_id ? "…" : shareable ? "View" : "Take back"}</Text>
              </View>
            </Pressable>
          );
        })}
      </Screen>
    );
  }

  if (!canSend || spendable <= 0) {
    return (
      <Screen>
        <Text role="small" tone="muted" style={styles.center}>
          {!canSend
            ? card.gone
              ? t("pay.send.placeLeft")
              : t("pay.giftRefusal.not_live")
            : card.pendingCents > 0
              ? t(GIFT_PENDING)
              : t("pay.send.noCredit", { place: card.name })}
        </Text>
        {canSend && buy ? <Button label="Buy Credits" onPress={buy} /> : null}
      </Screen>
    );
  }

  const cents = typed ?? 0;
  return (
    <Screen
      footer={
        <>
          {(over || short) && buy ? <Button label="Buy Credits" kind="secondary" onPress={buy} /> : null}
          <Button label={busy ? "Packing…" : cents > 0 ? `Pack ${moneyLabel(cents, currency)}` : "Pack"} busy={busy} disabled={over || cents <= 0} onPress={() => void pack()} />
          <Text role="caption" tone="muted" style={styles.center}>{t("pay.send.intoCard")}</Text>
        </>
      }
    >
      {placePanel}
      <View style={styles.giftPanel}>
        <Text role="strong">Gift</Text>
        <Text role="hero" style={styles.center} accessibilityLabel={`Gift ${amount || "0"}`}>{`${currencyPrefix(currency)}${(amount || "0").replace(/\B(?=(\d{3})+(?!\d))/g, ",")}`}</Text>
        {error || over ? (
          <Text role="small" tone="danger" style={styles.center} accessibilityRole="alert">
            {error ?? t("pay.send.upTo", { amount: moneyLabel(spendable, currency) })}
          </Text>
        ) : null}
        <AmountKeypad
          onKey={(key) => {
            setAmount((t) => pressKey(t, key));
            setError(null);
            setShort(false);
          }}
        />
      </View>
    </Screen>
  );
}

function PackedGift({
  card,
  packed,
  busy,
  onDone,
  onTakeBack,
}: {
  card: LoyaltyCard;
  packed: Packed;
  busy: boolean;
  onDone: () => void;
  onTakeBack: (giftId: string) => void;
}) {
  const t = useT();
  const [said, setSaid] = useState<string | null>(null);
  const amount = moneyLabel(packed.cents, card.currency);
  const url = `https://${packed.url}`;
  const message = t("pay.send.message", { amount, place: card.name, url });
  // Instagram cannot be prefilled from a link: the phone's share sheet
  // carries the message, Instagram is in it (the web's MESITA-4392).
  const instagram = () =>
    void Share.share({ message }).catch(() => {
      void Clipboard.setStringAsync(message).then(() => setSaid(t("pay.send.copiedInstagram")));
      void openExternal("https://www.instagram.com/direct/inbox/");
    });
  const copy = () =>
    void Clipboard.setStringAsync(url)
      .then(() => setSaid(t("pay.send.copied")))
      .catch(() => setSaid(t("pay.send.copyFailed")));
  return (
    <Screen
      footer={
        <>
          <Button label="Done" kind="secondary" onPress={onDone} />
          {packed.giftId ? <Button label="Take it back" kind="quiet" disabled={busy} onPress={() => onTakeBack(packed.giftId!)} /> : null}
        </>
      }
    >
      <View style={styles.giftCard} accessibilityRole="image" accessibilityLabel={t("pay.gift.cardLabel", { amount, place: card.name })}>
        <View style={styles.cardTop}>
          <Mark card={card} size={28} />
          <Text role="label" tone="onInk" numberOfLines={2} style={styles.flex}>{card.name}</Text>
          <Icon name="gift" size={20} color={colors.onInk} />
        </View>
        <Text role="cover" tone="onInk">{amount}</Text>
      </View>
      <Text role="title" style={styles.center}>{t(packed.reopened ? "pay.send.toOneFriend" : "pay.send.packed")}</Text>
      <Text role="small" tone="muted" style={styles.center}>{t("pay.send.firstGetsIt")}</Text>
      <View style={styles.channels}>
        <Channel label="WhatsApp" face={colors.paper} onPress={() => void openExternal(`https://wa.me/?text=${encodeURIComponent(message)}`)}>
          <WhatsAppChannelMark size={24} />
        </Channel>
        <Channel label="Instagram" face={colors.paper} onPress={instagram}>
          <InstagramChannelMark size={24} />
        </Channel>
        <Channel label="Messages" face={colors.paper} onPress={() => void openExternal(`sms:?&body=${encodeURIComponent(message)}`)}>
          <MessagesChannelMark size={24} />
        </Channel>
        <Channel label="Copy link" face={colors.ink} onPress={copy}>
          <Icon name="link-2" size={24} color={colors.onInk} />
        </Channel>
      </View>
      {said ? <Text role="small" style={styles.center}>{said}</Text> : null}
    </Screen>
  );
}

function Channel({ label, face, onPress, children }: { label: string; face: string; onPress: () => void; children: ReactNode }) {
  const t = useT();
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={t("pay.send.sendBy", { channel: label })} onPress={onPress} style={({ pressed }) => [styles.channel, pressed && pressedStyle]}>
      <View style={[styles.channelFace, { backgroundColor: face }]}>{children}</View>
      <Text role="label">{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  center: { textAlign: "center" },
  dim: { opacity: 0.5 },
  place: { flexDirection: "row", alignItems: "center", gap: space.md, backgroundColor: colors.paper, borderRadius: radius.panel, borderWidth: 1, borderColor: colors.border, padding: space.lg },
  giftPanel: { backgroundColor: colors.paper, borderRadius: radius.panel, borderWidth: 1, borderColor: colors.border, padding: space.lg, gap: space.sm },
  openGift: { flexDirection: "row", alignItems: "center", gap: space.md, backgroundColor: colors.paper, borderRadius: radius.panel, borderWidth: 1, borderColor: colors.border, padding: space.md },
  mini: { width: 44, height: 28, borderRadius: radius.md, backgroundColor: colors.brand, alignItems: "center", justifyContent: "center" },
  pill: { borderRadius: radius.full, paddingHorizontal: space.lg, paddingVertical: space.sm },
  pillInk: { backgroundColor: colors.ink },
  pillQuiet: { backgroundColor: colors.paper, borderWidth: 1, borderColor: colors.border },
  giftCard: { alignSelf: "center", width: "80%", aspectRatio: 1.586, borderRadius: radius["2xl"], backgroundColor: colors.brand, padding: space.lg, justifyContent: "space-between", marginTop: space.lg },
  cardTop: { flexDirection: "row", alignItems: "center", gap: space.sm },
  channels: { flexDirection: "row", justifyContent: "space-between", marginTop: space.md },
  channel: { flex: 1, alignItems: "center", gap: space.sm },
  channelFace: { width: 56, height: 56, borderRadius: 28, alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: colors.border },
  placeBone: { height: 88, borderRadius: radius.panel },
  padBone: { height: 360, borderRadius: radius.panel },
});
