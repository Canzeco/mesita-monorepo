import { clock } from "@/lib/clock";
import { usePlaceT } from "@/lib/i18n/place-catalog";
import { useQuery } from "@tanstack/react-query";
import { useFocusEffect, useRouter } from "expo-router";
import { useCallback, useEffect, useRef, useState } from "react";
import { Pressable, ScrollView, StyleSheet, useWindowDimensions, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { moneyLabel } from "@/generated/shared/lib/money";
import { PageLoading } from "@/components/page-loading";
import { Icon } from "@/components/icon";
import { TaskHeader } from "@/components/task-header";
import { Text } from "@/components/text";
import { checkoutLines, creditsHelp, creditsOwedBy } from "@/generated/shared/lib/credits-help";
import { useLocale, useT } from "@/lib/i18n/useT";
import i18n from "@/lib/i18n/config";
import { ALWAYS_SHOWN, offerLockWord, RETIRED_VOUCHERS, OFFERS_PAGE_TONE, placeCreditWords, prepayRowWords, prepaySplitWords } from "@/generated/shared/lib/offers";
import type { PlaceDetail, PlaceMoney, VoucherKey } from "@/generated/shared/place-detail";
import { useErrorCopy } from "@/lib/error-copy";
import { trackEvent } from "@/lib/track";
import { colors, pressedStyle, radius, soldOutOpacity, space, text, toneFill, voucherRadius } from "@/theme";

import { getPlaceDetail } from "../api";
import { paidPurchases, paidSinceCheckout } from "../paid-purchases";
import { payPick } from "../pay-pick";
import { HowItWorks } from "./offers-how";

const NAME: Record<VoucherKey, string> = {
  get voucher_welcome() { return i18n.t("place.label.welcomeBonus"); },
  get voucher_200() { return i18n.t("place.label.smallBonus"); },
  get voucher_1000() { return i18n.t("place.label.mediumBonus"); },
  get voucher_5000() { return i18n.t("place.label.bigBonus"); },
};

/** The row's name: the size alone (the web's Product.short). */
const SHORT: Record<VoucherKey, string> = {
  get voucher_welcome() { return i18n.t("place.label.welcome"); },
  get voucher_200() { return i18n.t("place.label.small"); },
  get voucher_1000() { return i18n.t("place.label.medium"); },
  get voucher_5000() { return i18n.t("place.label.big"); },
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
  return s === "sold_out" ? i18n.t("place.label.soldOut") : null;
}

/** "Not read yet": a number before its catalog line arrives. */
const UNREAD = "…";

function isVoucherKey(value: string): value is VoucherKey {
  return value in NAME;
}

/** The header's credits line (the deleted web guest app's creditHere, MESITA-5113): ready now,
 *  and the pending part after a dot, never a clock the server did not send. */
function creditParts(box: PlaceMoney | undefined): { ready: string; pending: string | null } | null {
  const balance = box?.balance;
  if (!balance) return null;
  const currency = box?.currency ?? "mxn";
  const ready = moneyLabel(balance.spendable_cents, currency);
  if (balance.pending_cents <= 0) return { ready, pending: null };
  // In the guest's language (MESITA-5954): "+MX$150 llega a las 6:40 pm".
  const when = clock(balance.next_ready_at);
  const amount = `+${moneyLabel(balance.pending_cents, currency)}`;
  return { ready, pending: when ? i18n.t("pay.offersCredit.landsAt", { amount, time: when }) : i18n.t("pay.offersCredit.landsSoon", { amount }) };
}

/** The one header (MESITA-6794): the place, over the guest's credits here. */
function Header({ onBack, place, moneyBox }: { onBack: () => void; place?: PlaceDetail | null; moneyBox?: PlaceMoney }) {
  const t = useT();
  const credit = creditParts(moneyBox);
  const line = credit ? [t("pay.offersCredit.youHave", { amount: credit.ready }), credit.pending].filter(Boolean).join(" · ") : null;
  return <TaskHeader title={place?.name ?? t("app.label.buyCredits")} line={line} back={onBack} />;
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
  const insets = useSafeAreaInsets();
  const locale = useLocale();
  // Under 380pt wide the Bonus square is 80, its percent 28 (the web's
  // max-[379px]: variant, MESITA-6429).
  const narrow = useWindowDimensions().width < 380;
  // The guest's own pick; until the first tap (undefined), the asked offer.
  const [picked, setPicked] = useState<VoucherKey | null | undefined>(undefined);
  // How many of the pick (MESITA-7238): back to one on another pick.
  const [qty, setQty] = useState(1);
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
        setQty(1);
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
        <PageLoading />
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
  const creditLine = placeCreditWords(moneyBox?.place_credit, currency, locale, place?.name);
  const asked = isVoucherKey(offerKey) ? offerKey : null;
  // Only a voucher this guest can buy now, with a price, is ever the pick.
  // Never a pack that went off sale (Welcome, Medium: MESITA-6667).
  const buyable = (key: VoucherKey) => !RETIRED_VOUCHERS.includes(key) && offerLockWord(moneyBox, key) === null && moneyBox?.catalog[key] != null;
  // A PACK IS PICKED ON OPEN (MESITA-6219, D7, the web's vouchers.tsx;
  // MESITA-6292): the asked one, else Big when it can be bought, else
  // Small (MESITA-6667).
  const opener = (["voucher_5000", "voucher_200"] as const).find(buyable) ?? null;
  const want = picked !== undefined ? picked : asked && buyable(asked) ? asked : opener;
  // The button's words and the checkout's key are one pick (MESITA-6373).
  const pick = payPick(want, moneyBox?.catalog, currency, buyable, qty, want ? (moneyBox?.stock?.[want]?.max_qty ?? null) : null);
  const anyBuyable = [...ALWAYS_SHOWN, ...sell].some(buyable);
  const dim = moneyBox?.test_mode !== true;
  const keys = [...ALWAYS_SHOWN, ...sell.filter((k) => !ALWAYS_SHOWN.includes(k) && !RETIRED_VOUCHERS.includes(k))];
  // Sold-out packs go last (the web's `ordered`).
  const soldOut = (key: VoucherKey) => stockWord(moneyBox, key) !== null;
  const ordered = [...keys].sort((a, b) => Number(soldOut(a)) - Number(soldOut(b)));
  const buy = () => {
    if (!pick) return;
    const key = pick.key;
    paidAtCheckout.current = paidPurchases.last(id);
    // Measured (MESITA-4375, the web's offer_sheet_opened): the buy step opened.
    // Whether a card is saved is the buy screen's to know; it is not sent here.
    trackEvent("offer_sheet_opened", { place_id: id, voucher: key });
    router.push({ pathname: "/wallet/place/[id]/buy", params: { id, voucher: key, qty: String(pick.qty), name: NAME[key] } });
  };
  // THE FINE PRINT (the web's `fine`): never expire, then no refund and the
  // invoice, centred under the button (or under the list with no bar).
  const fine = (
    <View style={styles.fine} testID="offers-legal">
      <Text role="caption" tone="muted" style={styles.center}>{creditsOwedBy(locale, place?.name)}</Text>
      <Text role="caption" tone="muted" style={styles.center}>{creditsHelp(locale).footer}</Text>
      <Text role="caption" tone="muted" style={styles.center}>{`${legal.noRefund} ${legal.invoice}`}</Text>
    </View>
  );
  return (
    <View style={styles.screen}>
      <Header onBack={back} place={place} moneyBox={moneyBox} />
      <ScrollView style={styles.fill} contentContainerStyle={styles.page}>
      {failed ? (
        <View style={styles.failed} accessibilityRole="alert" testID="offers-failed">
          <Text role="small" style={styles.failedText}>{copy.offline ? copy.message : pt("offersLoadFailed")}</Text>
          <Pressable accessibilityRole="button" onPress={() => void query.refetch()} hitSlop={8}>
            <Text role="label" style={styles.link}>{pt("retry")}</Text>
          </Pressable>
        </View>
      ) : null}
      {moneyBox?.test_mode ? <Text role="small">{t("tickets.testModeLine")}</Text> : null}
      {moneyBox?.vouchers_on_sale === false && moneyBox?.vouchers_paused === "limit" ? <Text role="strong">{pt("soldOutAll")}</Text> : null}
      {/* THE PLACE'S CREDIT, ONE THIN LINE (MESITA-5599, MESITA-6219 D5,
          the web's): "Taquería Orinoco has MX$14,664 left to sell". */}
      {creditLine ? <Text style={styles.credit} testID="offers-place-credit">{creditLine}</Text> : null}
      {/* THE H1 CARDS (Pato, 2026-12-08, MESITA-6429, the web's
          vouchers.tsx): each voucher a green card, the size in capitals,
          "Pay X" / "Get Y right now" / "Get Z in 3 hours", the bonus percent
          in a black square that says Bonus. Picked: a 3pt ink ring. Sold
          out fades the green and the square, never the words; a voucher
          shut here is grey with its reason and a lock. THE FOUR, ALWAYS
          (MESITA-5439); sold out last. */}
      <View style={styles.list} testID="offers-list">
        {ordered.map((key) => {
          const line = moneyBox?.catalog[key];
          const words = line ? prepayRowWords(line, currency, locale) : null;
          const fill = toneFill(OFFERS_PAGE_TONE[key]);
          const out = soldOut(key);
          const can = !failed && buyable(key);
          const blocked = !failed && !can;
          const shut = blocked && !out;
          const lock = shut ? (offerLockWord(moneyBox, key, locale) ?? "").replace(/\.$/, "") : "";
          const on = pick?.key === key;
          const pay = words ? words.payAmount : UNREAD;
          const now = words ? words.now : pt("cardNow", { amount: UNREAD });
          const later = words ? words.later : pt("cardLater", { amount: UNREAD, wait: UNREAD });
          const pct = words?.pct ?? UNREAD;
          const note = shut ? lock : !blocked && RULE[key] ? t(RULE[key]) : "";
          const label = [SHORT[key], pt("payOnly", { pay }), now, later, out ? t("place.label.soldOut") : shut ? lock : `${pct} ${pt("cardBonus")}`].filter(Boolean).join(", ");
          const ink = shut ? colors.muted : fill.ink;
          const bg = shut ? colors.inkTenth : out ? colors.prepayFaded : fill.bg;
          return (
            <Pressable
              key={key}
              accessibilityRole="radio"
              accessibilityLabel={label}
              accessibilityState={{ disabled: !can, checked: on }}
              disabled={!can}
              onPress={() => {
                if (!on) setQty(1);
                setPicked(key);
                paidAtCheckout.current = undefined;
              }}
              style={({ pressed }) => [
                styles.card,
                { backgroundColor: bg, borderColor: on ? colors.ink : bg },
                shut && dim && styles.cardOff,
                pressed && can && styles.cardPressed,
              ]}
              testID={`voucher-${key}`}
            >
              <View style={styles.cardBody}>
                <Text role="voucherSize" style={[styles.sizeWord, { color: ink }]}>{SHORT[key]}</Text>
                <Text role="voucherLine" style={{ color: ink }}>
                  {t("app.label.pay")}{" "}<Text role="voucherLineBold" style={{ color: ink }}>{pay}</Text>
                </Text>
                <Text role="voucherLineBold" style={{ color: ink }}>{now}</Text>
                {later ? <Text role="voucherLineBold" style={{ color: ink }}>{later}</Text> : null}
                {note ? <Text role="voucherNote" style={[styles.note, { color: ink }, !shut && styles.noteSoft]}>{note}</Text> : null}
              </View>
              <View
                style={[
                  styles.square,
                  narrow && styles.squareNarrow,
                  { backgroundColor: shut ? colors.inkFifth : out ? colors.voucherSquareFaded : colors.voucherSquare },
                ]}
              >
                {out ? (
                  <Text role="voucherBonus" tone="onInk" style={styles.center}>{t("place.label.soldOut")}</Text>
                ) : shut ? (
                  <Icon name="lock" size={24} strokeWidth={2.5} color={colors.muted} />
                ) : (
                  <>
                    <Text role={narrow ? "voucherPctNarrow" : "voucherPct"} tone="onInk">{pct}</Text>
                    <Text role="voucherBonus" tone="onInk">{pt("cardBonus")}</Text>
                  </>
                )}
              </View>
            </Pressable>
          );
        })}
      </View>
      {moneyBox ? <HowItWorks offers={keys.map((key) => ({ key, short: SHORT[key] }))} catalog={moneyBox.catalog} currency={currency} /> : null}
      {failed ? fine : null}
      </ScrollView>
      {/* THE PAY BAR, ONE BUTTON (MESITA-5584, the web's): green with the
          pick's two amounts; solid grey "Select an offer" when nothing can
          be bought. No bar on a failed read: the fine print stays under the
          list. */}
      {failed ? null : (
        <View style={[styles.footer, { paddingBottom: Math.max(space.md, insets.bottom) }]}>
          {/* HOW MANY (Pato, 2026-12-17, MESITA-7238): 1 to 5 of the pick in
              one payment, never more than the place's credit fits. */}
          {pick && anyBuyable ? (
            <View style={styles.many} testID="offers-qty">
              <View style={styles.manyWords}>
                <Text role="strong">{`${pick.qty} × ${SHORT[pick.key]}`}</Text>
                <Text role="caption" tone="muted">{prepaySplitWords(pick.total, currency, locale)}</Text>
              </View>
              <View style={styles.stepper}>
                <Step icon="minus" label={t("place.offers.fewer")} off={pick.qty <= 1} onPress={() => setQty(pick.qty - 1)} />
                <Text role="strong" style={[styles.tabular, styles.count]}>{String(pick.qty)}</Text>
                <Step icon="plus" label={t("place.offers.more")} off={pick.qty >= pick.max} onPress={() => setQty(pick.qty + 1)} />
              </View>
            </View>
          ) : null}
          {pick && anyBuyable ? (
            <Pressable accessibilityRole="button" onPress={buy} style={({ pressed }) => [styles.payButton, pressed && pressedStyle]} testID="offers-pay">
              <Text role="strong" tone="onPay" style={styles.tabular}>{pt("payOnly", { pay: pick.pay })}</Text>
            </Pressable>
          ) : (
            <View accessibilityRole="button" accessibilityState={{ disabled: true }} style={[styles.payButton, styles.payOff]} testID="offers-pay">
              <Text role="strong" tone="muted">{pt("selectOffer")}</Text>
            </View>
          )}
          {fine}
        </View>
      )}
    </View>
  );
}

/** One end of the quantity's stepper. */
function Step({ icon, label, off, onPress }: { icon: "minus" | "plus"; label: string; off: boolean; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ disabled: off }} disabled={off} onPress={onPress} style={({ pressed }) => [styles.step, off && styles.stepOff, pressed && pressedStyle]}>
      <Icon name={icon} size={20} strokeWidth={2.5} color={colors.ink} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.fill },
  fill: { flex: 1, backgroundColor: colors.fill },
  page: { padding: space.lg, gap: space.md },
  credit: { ...text.xs, color: colors.muted, fontVariant: ["tabular-nums"], paddingHorizontal: space.xs },
  // THE H1 CARD (MESITA-6429, the web's): 16 between cards, 16 inside, 10
  // corners, a 3pt ink ring when picked (drawn inside, so the card never
  // moves), a 16 gap to the square.
  list: { gap: space.lg },
  card: { flexDirection: "row", alignItems: "center", gap: space.lg, padding: space.lg, borderRadius: voucherRadius.card, borderWidth: 3, overflow: "hidden" },
  cardOff: { opacity: soldOutOpacity },
  cardPressed: { opacity: 0.9 },
  // Never cut: a long line wraps (Big at 375pt).
  cardBody: { flex: 1, minWidth: 0 },
  sizeWord: { marginBottom: space.xs },
  note: { marginTop: space.xs },
  noteSoft: { opacity: 0.7 },
  square: { width: 96, height: 96, borderRadius: voucherRadius.square, alignItems: "center", justifyContent: "center", gap: space.xs, flexShrink: 0 },
  squareNarrow: { width: 80, height: 80 },
  tabular: { fontVariant: ["tabular-nums"] },
  link: { textDecorationLine: "underline" },
  footer: { gap: 4, paddingHorizontal: space.lg, paddingTop: space.md, backgroundColor: colors.paper, borderTopWidth: 1, borderColor: colors.border },
  many: { flexDirection: "row", alignItems: "center", gap: space.md, paddingBottom: space.sm },
  manyWords: { flex: 1, minWidth: 0 },
  stepper: { flexDirection: "row", alignItems: "center" },
  step: { width: 44, height: 44, borderRadius: radius.full, alignItems: "center", justifyContent: "center", backgroundColor: colors.fill },
  stepOff: { opacity: 0.35 },
  count: { minWidth: 36, textAlign: "center" },
  payButton: { height: 48, borderRadius: radius.full, alignItems: "center", justifyContent: "center", backgroundColor: colors.pay },
  payOff: { backgroundColor: colors.inkTenth },
  fine: { paddingTop: 4 },
  center: { textAlign: "center" },
  failed: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: space.md, padding: space.md, backgroundColor: colors.paper, borderRadius: radius["2xl"] },
  failedText: { flex: 1 },
});
