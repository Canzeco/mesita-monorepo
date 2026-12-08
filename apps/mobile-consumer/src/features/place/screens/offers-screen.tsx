import { Image } from "expo-image";
import { usePlaceT } from "@/lib/i18n/place-catalog";
import { useQuery } from "@tanstack/react-query";
import { useFocusEffect, useRouter } from "expo-router";
import { useCallback, useEffect, useRef, useState } from "react";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { moneyLabel } from "@/generated/shared/lib/money";
import { Button } from "@/components/button";
import { Icon } from "@/components/icon";
import { Skeleton } from "@/components/skeleton";
import { Text } from "@/components/text";
import { checkoutLines, CREDITS_FOOTER, IN_PERSON } from "@/generated/shared/lib/credits-help";
import { useLocale, useT } from "@/lib/i18n/useT";
import i18n from "@/lib/i18n/config";
import { guestTag } from "@/lib/i18n/date-tag";
import { ALWAYS_SHOWN, bonusAfterSec, bonusWaitSpan, offerLockWord, OFFERS_PAGE_TONE, placeCreditWords, prepayRowWords } from "@/generated/shared/lib/offers";
import type { PlaceDetail, PlaceMoney, VoucherCatalogLine, VoucherKey } from "@/generated/shared/place-detail";
import { useRequireAccount } from "@/features/auth";
import { useErrorCopy } from "@/lib/error-copy";
import { trackEvent } from "@/lib/track";
import { colors, disabledOpacity, pressedStyle, radius, space, text, toneFill, tracking, weight } from "@/theme";

import { getPlaceDetail } from "../api";
import { paidPurchases, paidSinceCheckout } from "../paid-purchases";

const NAME: Record<VoucherKey, string> = {
  voucher_welcome: "Welcome Bonus",
  voucher_200: "Small Bonus",
  voucher_1000: "Medium Bonus",
  voucher_5000: "Big Bonus",
};

/** The row's name: the size alone (the web's Product.short). */
const SHORT: Record<VoucherKey, string> = {
  voucher_welcome: "Welcome",
  voucher_200: "Small",
  voucher_1000: "Medium",
  voucher_5000: "Big",
};

/** The row's rule (the web's Product.brief): Welcome's alone; the others say
 *  their stock (MESITA-5300, the web's: Sold out; plenty says nothing,
 *  MESITA-5362; "Few left" left the server's answer with MESITA-5583). */
const RULE: Partial<Record<VoucherKey, string>> = {
  voucher_welcome: "place.offers.onePerGuest",
};

/** The stock word, the server's; none when the room is unknown. */
function stockWord(box: PlaceMoney | undefined, key: VoucherKey): string | null {
  const soldOutAll = box?.vouchers_on_sale === false && box?.vouchers_paused === "limit";
  // MESITA-5744: no credit line has no stock to count, never Sold out.
  if (box?.vouchers_on_sale === false && box?.vouchers_paused === "no_line") return null;
  const s = soldOutAll ? "sold_out" : box?.stock?.[key]?.state;
  return s === "sold_out" ? "Sold out" : null;
}

/** "Not read yet": a number before its catalog line arrives. */
const UNREAD = "…";

/** The badge, "+15%": the server's catalog line only. */
function bonusTag(line: VoucherCatalogLine): string {
  return line.price_cents > 0 ? `+${Math.round((line.bonus_cents * 100) / line.price_cents)}%` : UNREAD;
}

function isVoucherKey(value: string): value is VoucherKey {
  return value in NAME;
}

/** The header's credits line (the web's creditHere, MESITA-5113): ready now,
 *  and the pending part after a dot, never a clock the server did not send. */
function creditParts(box: PlaceMoney | undefined): { ready: string; pending: string | null } | null {
  const balance = box?.balance;
  if (!balance) return null;
  const currency = box?.currency ?? "mxn";
  const ready = moneyLabel(balance.spendable_cents, currency);
  if (balance.pending_cents <= 0) return { ready, pending: null };
  const at = balance.next_ready_at ? new Date(balance.next_ready_at) : null;
  // In the guest's language (MESITA-5954): "+MX$150 llega a las 18:40".
  const when = at && !Number.isNaN(at.getTime()) ? at.toLocaleTimeString(guestTag(), { hour: "numeric", minute: "2-digit" }) : "";
  const amount = `+${moneyLabel(balance.pending_cents, currency)}`;
  return { ready, pending: when ? i18n.t("pay.offersCredit.landsAt", { amount, time: when }) : i18n.t("pay.offersCredit.landsSoon", { amount }) };
}

/** ONE BLACK HEADER (the web's OffersPageBody, MESITA-5113): drawn, never the
 *  system's (MESITA-5102). Back, the place's photo, its name over the
 *  guest's credits here, and an "Offers" pill at the right. */
function Header({ onBack, place, moneyBox }: { onBack: () => void; place?: PlaceDetail | null; moneyBox?: PlaceMoney }) {
  const credit = creditParts(moneyBox);
  const insets = useSafeAreaInsets();
  return (
    // Under the status bar, never behind it (MESITA-5435).
    <View style={[styles.top, { minHeight: 64 + insets.top, paddingTop: space.sm + insets.top }]}>
      <Pressable accessibilityRole="button" accessibilityLabel="Back" onPress={onBack} style={styles.iconBtn}>
        <Icon strokeWidth={2.25} name="arrow-left" size={22} color={colors.onInk} />
      </Pressable>
      {place?.profilePhoto ? <Image source={place.profilePhoto} style={styles.topPhoto} contentFit="cover" /> : null}
      <View style={styles.topName}>
        <Text role="strong" tone="onInk" numberOfLines={1}>{place?.name ?? "Offers"}</Text>
        {credit ? (
          <View style={styles.topCreditRow}>
            <Text role="strong" tone="onInk">{credit.ready}</Text>
            {credit.pending ? <Text role="caption" tone="onInk" style={styles.topPending} numberOfLines={1}>· {credit.pending}</Text> : null}
          </View>
        ) : null}
      </View>
      <View style={styles.headerPill}>
        <Text role="tag" tone="ink">Offers</Text>
      </View>
    </View>
  );
}

/** What this place sells: ONE COLUMN OF FOUR ROWS, ONE WAY TO BUY (Pato,
 *  2026-12-04, Genesis B3, MESITA-5584, the web's PrepaySection). A tap
 *  picks a row, one at a time; the button at the bottom reads the row's own
 *  words, "Pay MX$1,000 · Get MX$1,150", and opens the native checkout with
 *  the guest's saved card (MESITA-5430). An asked offer (`key`) opens picked
 *  when it can be bought; its own page between the list and the checkout
 *  went. */
export function OffersScreen({ id, offerKey = "" }: { id: string; offerKey?: string }) {
  const pt = usePlaceT();
  const t = useT();
  const router = useRouter();
  const requireAccount = useRequireAccount();
  const insets = useSafeAreaInsets();
  const locale = useLocale();
  // The guest's own pick; until the first tap (undefined), the asked offer.
  const [picked, setPicked] = useState<VoucherKey | null | undefined>(undefined);
  // The last purchase seen paid here when the checkout opened (null: none
  // yet); undefined while no checkout is open.
  const paidAtCheckout = useRef<string | null | undefined>(undefined);
  // THE PICK CLEARS AFTER A PURCHASE (MESITA-5650, MESITA-5886): the buy
  // screen notes each purchase it saw paid; a new one since the checkout
  // opened clears the pick, for good. A gift raising the guest's credit, or
  // credit spent, is no purchase. Back from a checkout that charged nothing,
  // the pick stays.
  useEffect(
    () =>
      paidPurchases.subscribe(() => {
        if (!paidSinceCheckout(paidAtCheckout.current, paidPurchases.last(id))) return;
        paidAtCheckout.current = undefined;
        setPicked(null);
      }),
    [id],
  );
  const back = () => router.back();
  const query = useQuery({ queryKey: ["place-detail", id], queryFn: ({ signal }) => getPlaceDetail(id, signal) });
  const copy = useErrorCopy(query.error);
  // BACK FROM ME › WELCOME (MESITA-5785): the offer is read again when the
  // screen regains focus, so a requirement just finished puts Welcome on
  // sale without an app reload. The first focus is the mount's own read.
  const reread = query.refetch;
  const focused = useRef(false);
  useFocusEffect(
    useCallback(() => {
      if (focused.current) void reread();
      focused.current = true;
    }, [reread]),
  );
  if (query.isPending) {
    return (
      <View style={styles.screen}>
        <Header onBack={back} />
        <Skeleton style={styles.fill} />
      </View>
    );
  }
  // A FAILED READ KEEPS THE FOUR ROWS (MESITA-5439, MESITA-6154, the web's
  // vouchers.tsx; MESITA-6292): one line with Retry above them, never a
  // whole-screen error. The rows wait unread and can't be picked.
  const failed = query.isError;
  const place = query.data;
  const moneyBox = place?.money;
  const legal = checkoutLines(moneyBox?.checkout_copy, locale);
  const sell = moneyBox?.sell ?? [];
  const currency = moneyBox?.currency ?? "mxn";
  const creditLine = placeCreditWords(moneyBox?.place_credit, currency);
  const asked = isVoucherKey(offerKey) ? offerKey : null;
  // Only a voucher this guest can buy now, with a price, is ever the pick.
  const buyable = (key: VoucherKey) => offerLockWord(moneyBox, key) === null && moneyBox?.catalog[key] != null;
  // A PACK IS PICKED ON OPEN (MESITA-6219, D7, the web's vouchers.tsx;
  // MESITA-6292): the asked one, else Medium when it can be bought, else
  // the cheapest that can.
  const opener = (["voucher_1000", "voucher_200", "voucher_5000"] as const).find(buyable) ?? null;
  const want = picked !== undefined ? picked : asked && buyable(asked) ? asked : opener;
  const selected = want && buyable(want) ? want : null;
  const chosen = selected ? moneyBox?.catalog[selected] : undefined;
  // HOW IT WORKS (the web's four steps, MESITA-5254): step 3 is the server's
  // own wait (bonus_after_sec, MESITA-5994), of the picked offer, else the
  // first one on sale; never a typed "3 hours".
  const waitLine = chosen ?? sell.map((key) => moneyBox?.catalog[key]).find((line) => line != null);
  const howItWorks = t("place.offers.howItWorks", { wait: bonusWaitSpan(bonusAfterSec(waitLine), locale) });
  const buy = () => {
    if (!selected) return;
    const path = `/wallet/place/${id}/buy?voucher=${selected}&name=${encodeURIComponent(NAME[selected])}`;
    if (!requireAccount(path)) return;
    paidAtCheckout.current = paidPurchases.last(id);
    // Measured (MESITA-4375, the web's offer_sheet_opened): the buy step opened.
    // Whether a card is saved is the buy screen's to know; it is not sent here.
    trackEvent("offer_sheet_opened", { place_id: id, voucher: selected });
    router.push({ pathname: "/wallet/place/[id]/buy", params: { id, voucher: selected, name: NAME[selected] } });
  };
  return (
    <View style={styles.screen}>
      <Header onBack={back} place={place} moneyBox={moneyBox} />
      <ScrollView style={styles.fill} contentContainerStyle={styles.page}>
      {failed ? (
        <View style={styles.failed} accessibilityRole="alert" testID="offers-failed">
          <Text role="small" style={styles.failedText}>{copy.offline ? copy.message : pt("offersLoadFailed")}</Text>
          <Pressable accessibilityRole="button" onPress={() => void query.refetch()} hitSlop={8}>
            <Text role="strong" style={styles.link}>{pt("retry")}</Text>
          </Pressable>
        </View>
      ) : null}
      {moneyBox?.test_mode ? <Text role="small">{t("tickets.testModeLine")}</Text> : null}
      {moneyBox?.vouchers_on_sale === false && moneyBox?.vouchers_paused === "limit" ? <Text role="strong">{pt("soldOutAll")}</Text> : null}
      {/* THE PLACE'S CREDIT, ONE THIN LINE (MESITA-5599, the web's):
          "MX$4,000 of MX$6,000 credits available" above the rows; no line
          when the read carries no amounts. */}
      {creditLine ? <Text style={styles.credit} testID="offers-place-credit">{creditLine}</Text> : null}
      {/* ROWS (MESITA-5584, the web's): one column in the server's order.
          Left, the offer's colour with its name and "+N%". Middle, "Pay
          MX$1,000 · Get MX$1,150" and under it "MX$1,000 now · +MX$150 in
          3 h". Right, the pick mark. THE FOUR, ALWAYS (Pato, 2026-12-02,
          MESITA-5439): one the guest can't buy keeps its row, grey, with its
          word and a lock, and can't be picked. Two columns of tiles before
          (MESITA-5360). */}
      <View style={styles.list} testID="offers-list">
        {[...ALWAYS_SHOWN, ...sell.filter((k) => !ALWAYS_SHOWN.includes(k))].map((key) => {
          const line = moneyBox?.catalog[key];
          const words = line ? prepayRowWords(line, currency) : null;
          const fill = toneFill(OFFERS_PAGE_TONE[key]);
          const stock = stockWord(moneyBox, key);
          const lock = offerLockWord(moneyBox, key);
          const blocked = lock !== null;
          const on = selected === key;
          const left = blocked ? { bg: colors.bone, ink: colors.muted } : fill;
          return (
            <Pressable
              key={key}
              accessibilityRole="button"
              accessibilityLabel={blocked ? `${SHORT[key]}, ${lock}` : words ? `${SHORT[key]}, ${words.title}` : SHORT[key]}
              accessibilityState={{ disabled: blocked || !line, selected: on }}
              disabled={blocked || !line}
              onPress={() => {
                setPicked(key);
                paidAtCheckout.current = undefined;
              }}
              style={({ pressed }) => [styles.row, on && styles.rowOn, blocked && !moneyBox?.test_mode && styles.rowOff, pressed && pressedStyle]}
              testID={`voucher-${key}`}
            >
              <View style={[styles.rowLeft, { backgroundColor: left.bg }]}>
                <Text style={[styles.name, { color: left.ink }]} numberOfLines={1}>{SHORT[key]}</Text>
                <Text style={[styles.bonusWords, { color: left.ink }]}>{line ? bonusTag(line) : UNREAD}</Text>
              </View>
              <View style={styles.rowBody}>
                <Text style={[styles.deal, blocked && styles.dealOff]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}>
                  {words ? words.title : UNREAD}
                </Text>
                {/* Now and in 3 h, on every voucher before the purchase (B5). */}
                {words ? <Text style={styles.foot}>{words.split}</Text> : null}
                {blocked ? (
                  <Text style={[styles.foot, styles.few]}>{lock}</Text>
                ) : (
                  <>
                    {RULE[key] ? <Text style={styles.foot}>{t(RULE[key])}</Text> : null}
                    {stock ? <Text style={styles.foot}>{stock}</Text> : null}
                  </>
                )}
              </View>
              {/* The pick circle only on a row a tap can pick (MESITA-5650,
                  the web's): a row with no price yet draws no mark. */}
              <View style={styles.rowMark}>
                {blocked ? (
                  lock === "Sold out" ? null : <Icon name="lock" size={16} strokeWidth={2.5} color={colors.muted} />
                ) : line ? (
                  <View style={[styles.radio, on && styles.radioOn]}>
                    {on ? <Icon name="check" size={12} strokeWidth={3.5} color={colors.onInk} /> : null}
                  </View>
                ) : null}
              </View>
            </Pressable>
          );
        })}
      </View>
      {/* IN PERSON ONLY, ITS OWN BOX (MESITA-5302), above the steps. */}
      <View style={styles.inPerson} testID="offers-in-person">
        <Text role="strong">{IN_PERSON.title}</Text>
        <Text role="small">{IN_PERSON.text}</Text>
      </View>
      <Text role="caption" tone="muted">{howItWorks}</Text>
      <Text role="caption" tone="muted">{CREDITS_FOOTER}</Text>
      {/* NOT REFUNDABLE, INVOICE FROM THE PLACE (Genesis B6, MESITA-5655),
          the web's: Admin › Offers' wording, in the guest's language. */}
      <View testID="offers-legal">
        <Text role="caption" tone="muted">{legal.noRefund}</Text>
        <Text role="caption" tone="muted">{legal.invoice}</Text>
      </View>
      </ScrollView>
      {/* ONE BUTTON (MESITA-5584): nothing picked, it waits; a row picked,
          it reads that row's pay and get amounts and opens the checkout. */}
      <View style={[styles.footer, { paddingBottom: space.lg + insets.bottom }]}>
        <Button
          label={chosen ? prepayRowWords(chosen, currency).title : "Select an offer"}
          disabled={!chosen}
          onPress={buy}
          testID="offers-pay"
        />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.fill },
  fill: { flex: 1, backgroundColor: colors.fill },
  page: { padding: space.lg, gap: space.md },
  facts: { gap: space.xs },
  // ONE BLACK HEADER (MESITA-5113, the web's bg-foreground row): Back, the
  // place's photo, its name over the guest's credits here, and an "Offers"
  // pill at the right, drawn, never the system's (MESITA-5102).
  top: { flexDirection: "row", alignItems: "center", gap: space.sm, minHeight: 64, backgroundColor: colors.ink, paddingVertical: space.sm, paddingLeft: space.xs, paddingRight: space.lg },
  iconBtn: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  topPhoto: { width: 48, height: 32, borderRadius: radius.md },
  topName: { flex: 1, minWidth: 0, gap: 2 },
  topCreditRow: { flexDirection: "row", alignItems: "baseline", gap: 4, minWidth: 0 },
  topPending: { opacity: 0.7, flexShrink: 1 },
  headerPill: { backgroundColor: colors.onInk, borderRadius: radius.full, paddingHorizontal: space.sm, paddingVertical: 4 },
  credit: { ...text.xs, color: colors.muted, fontVariant: ["tabular-nums"], paddingHorizontal: space.xs },
  // A row per offer, one column (MESITA-5584): the colour block, the words,
  // the pick mark. The picked row wears an ink edge.
  list: { gap: space.sm },
  row: { flexDirection: "row", alignItems: "stretch", gap: 10, minHeight: 64, backgroundColor: colors.paper, borderRadius: radius["2xl"], borderWidth: 3, borderColor: colors.paper, overflow: "hidden" },
  rowOn: { borderColor: colors.ink },
  rowOff: { opacity: disabledOpacity },
  rowLeft: { width: 72, justifyContent: "center", gap: 2, paddingHorizontal: space.sm },
  name: { ...text.xs, fontWeight: weight.bold },
  bonusWords: { ...text.lg, lineHeight: text.lg.fontSize, fontWeight: weight.bold, letterSpacing: text.lg.fontSize * tracking.tight, fontVariant: ["tabular-nums"] },
  rowBody: { flex: 1, minWidth: 0, justifyContent: "center", gap: 2, paddingVertical: space.sm },
  deal: { ...text.sm, fontWeight: weight.bold, letterSpacing: text.sm.fontSize * tracking.tight, color: colors.ink, fontVariant: ["tabular-nums"] },
  dealOff: { color: colors.muted },
  foot: { ...text.xs, color: colors.muted, fontVariant: ["tabular-nums"] },
  few: { fontWeight: weight.bold, color: colors.ink },
  link: { textDecorationLine: "underline" },
  rowMark: { width: 28, alignItems: "flex-start", justifyContent: "center" },
  radio: { width: 20, height: 20, borderRadius: radius.full, borderWidth: 2, borderColor: colors.border, alignItems: "center", justifyContent: "center" },
  radioOn: { borderColor: colors.ink, backgroundColor: colors.ink },
  footer: { padding: space.lg, backgroundColor: colors.paper, borderTopWidth: 1, borderColor: colors.border },
  failed: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: space.md, padding: space.md, backgroundColor: colors.paper, borderRadius: radius["2xl"] },
  failedText: { flex: 1 },
  inPerson: { gap: space.xs, padding: space.md, backgroundColor: colors.paper, borderRadius: radius["2xl"] },
});
