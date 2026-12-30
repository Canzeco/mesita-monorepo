import { useMemo, useState } from "react";
import { Pressable, StyleSheet, TextInput, View } from "react-native";

import { Icon } from "@/components/icon";
import { Skeleton } from "@/components/skeleton";
import { Text } from "@/components/text";
import { ThinScroll } from "@/components/thin-scroll";
import { useKeyboardHeight } from "@/components/use-keyboard-height";
import { CardStack } from "@/features/wallet";
import { useT } from "@/lib/i18n/useT";
import { buttonHeight, colors, pressedStyle, radius, space } from "@/theme";

import type { Credit } from "../api";
import { HowToAddCard } from "./how-to-add-card";

/** The search row, one whole card and their margins: the box is never shorter. */
export const CARDS_BOX_MIN = 296;

/** Letters alone: "Café" is found by "cafe". */
const plain = (text: string) => text.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();

/** THE BLACK BOX OF CARDS ON PAY (Pato, 2026-12-28, MESITA-8099): a search and
 *  a white + on top, then the guest's cards in one stack that scrolls inside.
 *  The search only filters what is already here, by the place's name. The +
 *  adds nothing: it says how a card gets here. With no card yet, the box says
 *  so and offers the same words; while a first purchase confirms it says that
 *  instead, and a read that failed never reads as an empty box: that would
 *  look like lost money. */
export function CardsBox({ cards, settling, failed, now, onOpen, onBuy, onScan, onRetry }: {
  /** Undefined while they load. */
  cards: Credit[] | undefined;
  /** A purchase is still being confirmed. */
  settling: boolean;
  failed: boolean;
  now: number;
  onOpen: (placeId: string) => void;
  /** The Buy Credits list. */
  onBuy: () => void;
  /** The camera, for a place's QR; left out, the row is not drawn. */
  onScan?: () => void;
  onRetry: () => void;
}) {
  const t = useT();
  const keyboard = useKeyboardHeight();
  const [query, setQuery] = useState("");
  const [how, setHow] = useState(false);
  const wanted = plain(query);
  const shown = useMemo(() => (cards ?? []).filter((card) => plain(card.name).includes(wanted)), [cards, wanted]);
  return (
    <View style={styles.box}>
      {failed ? (
        <View style={styles.middle}>
          <Text role="label" tone="onInk">{t("pay.wallet.creditsFailed")}</Text>
          <Text role="small" tone="onInkSoft" style={styles.centered}>{t("pay.checkConnection")}</Text>
          <Pressable accessibilityRole="button" onPress={onRetry} style={({ pressed }) => [styles.white, pressed && pressedStyle]}>
            <Text role="strong">{t("pay.checkoutRetry")}</Text>
          </Pressable>
        </View>
      ) : !cards ? (
        <Skeleton style={styles.bone} />
      ) : cards.length === 0 ? (
        <View style={styles.middle}>
          <View style={styles.mark}>
            <Icon strokeWidth={2} name="wallet" size={26} color={colors.onInk} />
          </View>
          {settling ? (
            <Text role="payTitle" tone="onInk" accessibilityLiveRegion="polite" style={styles.centered}>{t("pay.card.confirming")}</Text>
          ) : (
            <>
              <Text role="payTitle" tone="onInk" accessibilityRole="header" style={styles.centered}>{t("pay.cards.none")}</Text>
              <Text role="small" tone="onInkSoft" style={styles.centered}>{t("pay.cards.noneLine")}</Text>
              <Pressable accessibilityRole="button" onPress={() => setHow(true)} style={({ pressed }) => [styles.white, pressed && pressedStyle]}>
                <Icon strokeWidth={2.25} name="plus" size={18} />
                <Text role="strong">{t("pay.cards.add")}</Text>
              </Pressable>
            </>
          )}
        </View>
      ) : (
        <>
          <View style={styles.top}>
            <View style={styles.search}>
              <Icon strokeWidth={2} name="search" size={18} color={colors.onInkSoft} />
              <TextInput
                value={query}
                onChangeText={setQuery}
                placeholder={t("pay.cards.search")}
                accessibilityLabel={t("pay.cards.search")}
                placeholderTextColor={colors.onInkSoft}
                autoCorrect={false}
                returnKeyType="search"
                clearButtonMode="while-editing"
                keyboardAppearance="dark"
                style={styles.input}
              />
            </View>
            <Pressable accessibilityRole="button" accessibilityLabel={t("pay.cards.how.title")} onPress={() => setHow(true)} style={({ pressed }) => [styles.plus, pressed && pressedStyle]}>
              <Icon strokeWidth={2.25} name="plus" size={22} />
            </Pressable>
          </View>
          {settling ? <Text role="small" tone="onInkSoft" accessibilityLiveRegion="polite" style={styles.line}>{t("pay.card.confirming")}</Text> : null}
          {shown.length === 0 ? (
            <Text role="small" tone="onInkSoft" accessibilityLiveRegion="polite" style={styles.line}>{t("pay.cards.noMatch")}</Text>
          ) : (
            // Every card can be brought over the keyboard.
            <ThinScroll contentContainerStyle={{ paddingBottom: keyboard }}>
              <CardStack cards={shown} now={now} onOpen={onOpen} />
            </ThinScroll>
          )}
        </>
      )}
      <HowToAddCard
        open={how}
        onClose={() => setHow(false)}
        onBuy={() => {
          setHow(false);
          onBuy();
        }}
        onScan={
          onScan
            ? () => {
                setHow(false);
                onScan();
              }
            : undefined
        }
      />
    </View>
  );
}

const styles = StyleSheet.create({
  centered: { textAlign: "center" },
  // It fills what is left of the page. 12 on every side; the scrollbar stands in the right one.
  box: { flex: 1, minHeight: CARDS_BOX_MIN, borderRadius: radius.panel, backgroundColor: colors.ink, paddingVertical: space.md, gap: space.md, overflow: "hidden" },
  top: { flexDirection: "row", gap: space.sm, paddingHorizontal: space.md },
  search: { flex: 1, minHeight: 44, flexDirection: "row", alignItems: "center", gap: space.sm, paddingHorizontal: space.md, borderRadius: radius.full, backgroundColor: colors.subPageTrack },
  input: { flex: 1, minHeight: 44, paddingVertical: 0, letterSpacing: 0, color: colors.onInk },
  plus: { width: 44, height: 44, borderRadius: radius.full, backgroundColor: colors.paper, alignItems: "center", justifyContent: "center" },
  line: { paddingHorizontal: space.lg },
  bone: { height: 208, marginHorizontal: space.md, borderRadius: radius.panel, backgroundColor: colors.subPageTrack },
  middle: { flex: 1, paddingHorizontal: space.card, gap: space.sm, alignItems: "center", justifyContent: "center" },
  mark: { width: 56, height: 56, borderRadius: radius.full, backgroundColor: colors.subPageTrack, alignItems: "center", justifyContent: "center" },
  white: { minHeight: buttonHeight.main, marginTop: space.sm, paddingHorizontal: space.xl, flexDirection: "row", alignItems: "center", gap: space.sm, borderRadius: radius.full, backgroundColor: colors.paper },
});
