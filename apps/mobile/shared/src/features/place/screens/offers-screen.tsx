import { clock } from "@/lib/clock";
import { placeWord, usePlaceT } from "@/lib/i18n/place-catalog";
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
import { ALWAYS_SHOWN, bonusPctWords, offerLockWord, RETIRED_VOUCHERS, placeCreditWords, prepayOnSale, prepayRowWords, prepaySplitWords, specialBuyable, specialLeftWords, VOUCHER_TONE } from "@/generated/shared/lib/offers";
import { isSpecialVoucher, type SpecialVoucherKey } from "@/generated/shared/money-state";
import type { PlaceDetail, PlaceMoney, VoucherCatalogLine, VoucherKey } from "@/generated/shared/place-detail";
import { useErrorCopy } from "@/lib/error-copy";
import { trackEvent } from "@/lib/track";
import { DS } from "@/generated/design-system";
import { colors, pressedStyle, radius, soldOutOpacity, space, text, toneFill, voucherRadius } from "@/theme";

import { getPlaceDetail } from "../api";
import { paidPurchases, paidSinceCheckout } from "../paid-purchases";
import { payPick, specialPick } from "../pay-pick";
import { useHeldSpecials, withHeldRows } from "../held-special";
import { usePlaceSpecial } from "../queries";
import { HowItWorks } from "./offers-how";

/** A row's key: a Standard voucher, or a Special one (MESITA-7727). */
type RowKey = VoucherKey | SpecialVoucherKey;

const NAME: Record<RowKey, string> = {
  get voucher_200() { return placeWord("wordSmallBonus"); },
  get voucher_1000() { return i18n.t("place.label.mediumBonus"); },
  get voucher_5000() { return placeWord("wordBigBonus"); },
  get special_small() { return placeWord("wordSpecialSmall"); },
  get special_big() { return placeWord("wordSpecialBig"); },
};

/** The row's name: the size alone (the web's Product.short). */
const SHORT: Record<RowKey, string> = {
  get voucher_200() { return placeWord("wordSmall"); },
  get voucher_1000() { return i18n.t("place.label.medium"); },
  get voucher_5000() { return placeWord("wordBig"); },
  get special_small() { return placeWord("wordSpecialSmall"); },
  get special_big() { return placeWord("wordSpecialBig"); },
};

/** The stock word, the server's; none when the room is unknown. */
function stockWord(box: PlaceMoney | undefined, key: VoucherKey): string | null {
  const soldOutAll = box?.vouchers_on_sale === false && box?.vouchers_paused === "limit";
  // MESITA-5744: no credit line has no stock to count, never Sold out.
  if (box?.vouchers_on_sale === false && box?.vouchers_paused === "no_line") return null;
  const s = soldOutAll ? "sold_out" : box?.stock?.[key]?.state;
  return s === "sold_out" ? placeWord("wordSoldOut") : null;
}

/** "Not read yet": a number before its catalog line arrives. */
const UNREAD = "…";

function isVoucherKey(value: string): value is VoucherKey {
  return value in NAME && !isSpecialVoucher(value);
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
 *  went. BID IS THE THIRD CHOICE (Pato, 2026-12-23, MESITA-7775: "que solo
 *  diga como Buy Credits y salgan los dos vouchers y salga la tercera que
 *  diga como Bid"): a blue card under the vouchers, only where the place
 *  takes a bid now (`takesBids`: the bids read lists it with a bid left, the
 *  answer Send a bid itself picks places from; the route hands it in. The
 *  place read's `bids` is only the flag and the place's switch and never
 *  decides). It opens Send a bid with this place picked, and is never the
 *  pick. Until the bids read answers, with the flag off or on a failed read
 *  there is no Bid card. WHERE THE PLACE SELLS NO VOUCHER AND TAKES A BID the
 *  page is the Bid card alone: no shut voucher cards, no pay bar with nothing
 *  to select. */
export function OffersScreen({ id, offerKey = "", takesBids: bidsNow = false }: { id: string; offerKey?: string; takesBids?: boolean }) {
  const pt = usePlaceT();
  const t = useT();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const locale = useLocale();
  // Under 380pt wide the Bonus square is 80, its percent 22 (the web's
  // max-[379px]: variant, MESITA-6429); 88 elsewhere, the system's.
  const narrow = useWindowDimensions().width < 380;
  // The guest's own pick; until the first tap (undefined), the asked offer.
  const [picked, setPicked] = useState<RowKey | null | undefined>(undefined);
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
  // THE SPECIAL VOUCHERS (MESITA-7727): the fresh money read's rows on sale
  // now. None while the server's gate is off: then this screen is the one it
  // was before Special existed.
  const special = usePlaceSpecial(id);
  // An undecided purchase of the guest's keeps its card, so it leads back to
  // the buy screen, where Pay checks that payment.
  const specials = withHeldRows(special.rows, useHeldSpecials(id));
  const rereadSpecial = special.reread;
  // The offer is read again when the screen regains focus (MESITA-5785), so
  // a place that just changed what it sells shows it without an app reload. The first focus is the mount's own read.
  const reread = query.refetch;
  const focused = useRef(false);
  useFocusEffect(
    useCallback(() => {
      if (focused.current) {
        void reread();
        rereadSpecial();
      }
      focused.current = true;
    }, [reread, rereadSpecial]),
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
  // A full balance limit is the Standard vouchers' own: with a Special one on
  // sale the place has not sold all its credit, and what is left under that
  // limit would read as all there is (MESITA-7727).
  const standardFull = moneyBox?.vouchers_on_sale === false && moneyBox?.vouchers_paused === "limit";
  const specialOnSale = special.rows.length > 0;
  const asked = isVoucherKey(offerKey) ? offerKey : null;
  // Only a voucher this guest can buy now, with a price, is ever the pick.
  // Never a pack that went off sale (Medium: MESITA-6667).
  const buyable = (key: VoucherKey) => !RETIRED_VOUCHERS.includes(key) && offerLockWord(moneyBox, key) === null && moneyBox?.catalog[key] != null;
  // A PACK IS PICKED ON OPEN (MESITA-6219, D7, the web's vouchers.tsx;
  // MESITA-6292): the asked one, else Big when it can be bought, else
  // Small (MESITA-6667).
  const opener = (["voucher_5000", "voucher_200"] as const).find(buyable) ?? null;
  // A Special voucher can be asked for by its key too; one is never picked
  // on open ahead of a Standard voucher the guest can buy.
  const specialOpener = specials.find(specialBuyable)?.voucher ?? null;
  const askedSpecial = isSpecialVoucher(offerKey) && specials.some((r) => r.voucher === offerKey && specialBuyable(r)) ? offerKey : null;
  const want: RowKey | null = picked !== undefined ? picked : askedSpecial ?? (asked && buyable(asked) ? asked : opener ?? specialOpener);
  // The button's words and the checkout's key are one pick (MESITA-6373). A
  // Special voucher is always one unit (specialPick).
  const pick = isSpecialVoucher(want)
    ? specialPick(want, specials, currency)
    : payPick(want, moneyBox?.catalog, currency, buyable, qty, want ? (moneyBox?.stock?.[want]?.max_qty ?? null) : null);
  const anyBuyable = [...ALWAYS_SHOWN, ...sell].some(buyable) || specials.some(specialBuyable);
  const dim = moneyBox?.test_mode !== true;
  // Bid, where the place takes one now; its percent is the bonus a bid starts at.
  const takesBids = !failed && bidsNow;
  const bidPct = takesBids && typeof place?.bid_pct === "number" && place.bid_pct > 0 ? bonusPctWords(Math.round(place.bid_pct)) : null;
  // BIDS ONLY (MESITA-7775): nothing of the vouchers is drawn where the place
  // sells none (not on sale, none sold out, no Special one) and takes bids.
  // Decided only once the Special read answered: while it is out, or failed,
  // a Special voucher may be on sale, so the vouchers and the pay bar stay.
  const bidsOnly = takesBids && !prepayOnSale(moneyBox) && !standardFull && specials.length === 0 && !special.pending && !special.failed;
  const keys = [...ALWAYS_SHOWN, ...sell.filter((k) => !ALWAYS_SHOWN.includes(k) && !RETIRED_VOUCHERS.includes(k))];
  // Sold-out packs go last (the web's `ordered`).
  const soldOut = (key: VoucherKey) => stockWord(moneyBox, key) !== null;
  const ordered = [...keys].sort((a, b) => Number(soldOut(a)) - Number(soldOut(b)));
  // ONE LIST OF CARDS: the Standard vouchers, then the Special ones the
  // server lists on sale (gold, with "N left"), then whatever is sold out.
  type Card = { key: RowKey; line: VoucherCatalogLine | undefined; out: boolean; can: boolean; lock: string; left: string | null };
  const standardCards: Card[] = ordered.map((key) => {
    const out = soldOut(key);
    const can = !failed && buyable(key);
    return { key, line: moneyBox?.catalog[key], out, can, lock: !failed && !can && !out ? (offerLockWord(moneyBox, key, locale) ?? "").replace(/\.$/, "") : "", left: null };
  });
  const specialCards: Card[] = specials.map((row) => {
    const can = specialBuyable(row);
    // On sale and not buyable is the guest's own limit here (max_qty 0).
    return { key: row.voucher, line: row, out: false, can, lock: can ? "" : pt("lockGuestFull"), left: specialLeftWords(row.left_count, locale) };
  });
  const cards: Card[] = bidsOnly ? [] : [...standardCards.filter((c) => !c.out), ...specialCards, ...standardCards.filter((c) => c.out)];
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
      {standardFull && !specialOnSale ? <Text role="strong">{pt("soldOutAll")}</Text> : null}
      {/* THE PLACE'S CREDIT, ONE THIN LINE (MESITA-5599, MESITA-6219 D5,
          the web's): "Taquería Orinoco has MX$14,664 left to sell". */}
      {creditLine && !bidsOnly && !(standardFull && specialOnSale) ? <Text style={styles.credit} testID="offers-place-credit">{creditLine}</Text> : null}
      {/* THE SYSTEM'S VOUCHERCARD (assets/design-system/build.py,
          MESITA-7520; first drawn MESITA-6429): each voucher a green card,
          the size in capitals, "Pay X" / "Get Y right now" / "Get Z in 3
          hours" at 17pt, the bonus percent in an ink square that says Bonus.
          Picked: a 2pt ink ring. Sold out fades the green to the wash and
          turns the square grey, never the words; a voucher shut here is grey
          with its reason and a lock. Small and Big only; sold out last. */}
      <View style={styles.list} testID="offers-list">
        {cards.map(({ key, line, out, can, lock, left }) => {
          const words = line ? prepayRowWords(line, currency, locale) : null;
          const fill = toneFill(VOUCHER_TONE[key]);
          const blocked = !failed && !can;
          const shut = blocked && !out;
          const on = pick?.key === key;
          const pay = words ? words.payAmount : UNREAD;
          const now = words ? words.now : pt("cardNow", { amount: UNREAD });
          const later = words ? words.later : pt("cardLater", { amount: UNREAD, wait: UNREAD });
          const pct = words?.pct ?? UNREAD;
          const note = shut ? lock : "";
          const label = [SHORT[key], pt("payOnly", { pay }), now, later, left, out ? pt("wordSoldOut") : shut ? lock : `${pct} ${pt("cardBonus")}`].filter(Boolean).join(", ");
          const ink = shut ? colors.muted : fill.ink;
          const bg = shut ? colors.inkTenth : out ? fill.faded : fill.bg;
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
                {/* "75 left" (MESITA-7727): a Special voucher's own count, the server's. */}
                {left ? <Text role="voucherNote" style={[styles.note, { color: ink }]} testID={`voucher-left-${key}`}>{left}</Text> : null}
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
                  <Text role="voucherBonus" tone="onInk" style={styles.center}>{pt("wordSoldOut")}</Text>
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
        {takesBids ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={[t("pay.label.bid"), t("bids.tileLine"), t("bids.firstGets"), bidPct ? `${bidPct} ${pt("cardBonus")}` : null].filter(Boolean).join(", ")}
            onPress={() => router.push({ pathname: "/pay/bid", params: { placeId: id } })}
            style={({ pressed }) => [styles.card, styles.bidCard, pressed && styles.cardPressed]}
            testID="offers-bid"
          >
            <View style={styles.cardBody}>
              <Text role="voucherSize" tone="onBid" style={styles.sizeWord}>{t("pay.label.bid")}</Text>
              <Text role="voucherLineBold" tone="onBid">{t("bids.tileLine")}</Text>
              <Text role="voucherLine" tone="onBid">{t("bids.firstGets")}</Text>
            </View>
            <View style={[styles.square, narrow && styles.squareNarrow, styles.bidSquare]}>
              {bidPct ? (
                <>
                  <Text role={narrow ? "voucherPctNarrow" : "voucherPct"} tone="onInk">{bidPct}</Text>
                  <Text role="voucherBonus" tone="onInk">{pt("cardBonus")}</Text>
                </>
              ) : (
                <Icon name="gavel" size={24} strokeWidth={2.25} color={colors.onInk} />
              )}
            </View>
          </Pressable>
        ) : null}
      </View>
      {moneyBox && !bidsOnly ? <HowItWorks offers={keys.map((key) => ({ key, short: SHORT[key] }))} catalog={moneyBox.catalog} currency={currency} /> : null}
      {failed ? fine : null}
      </ScrollView>
      {/* THE PAY BAR, ONE BUTTON (MESITA-5584, the web's): green with the
          pick's two amounts; solid grey "Select an offer" when nothing can
          be bought. No bar on a failed read: the fine print stays under the
          list. None where Bid is the only choice (MESITA-7775): there is no
          voucher to select, and Send a bid has its own button and terms. */}
      {failed || bidsOnly ? null : (
        <View style={[styles.footer, { paddingBottom: Math.max(space.md, insets.bottom) }]}>
          {/* HOW MANY (Pato, 2026-12-17, MESITA-7238): 1 to 5 of the pick in
              one payment, never more than the place's credit fits. */}
          {pick && anyBuyable && !isSpecialVoucher(pick.key) ? (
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
  // THE VOUCHERCARD (the system's, MESITA-7520): 12 between cards, 16
  // inside, 16 corners, a 2pt ink ring when picked (the border is always
  // there in the card's own colour, so the card never moves), a 16 gap to
  // the square.
  list: { gap: space.md },
  card: { flexDirection: "row", alignItems: "center", gap: space.lg, padding: space.lg, borderRadius: voucherRadius.card, borderWidth: 2, overflow: "hidden" },
  cardOff: { opacity: soldOutOpacity },
  // Bid's card: the system's bid blue, white words, the vouchers' ink square.
  bidCard: { backgroundColor: colors.bid, borderColor: colors.bid },
  bidSquare: { backgroundColor: colors.voucherSquare },
  cardPressed: { opacity: 0.9 },
  // Never cut: a long line wraps (Big at 375pt).
  cardBody: { flex: 1, minWidth: 0 },
  // The size: 13pt bold capitals, a hair of tracking (the system's .sz).
  sizeWord: { ...DS.type.footnote, fontWeight: "700", letterSpacing: 0.26, marginBottom: space.xs },
  note: { marginTop: space.xs },
  noteSoft: { opacity: 0.7 },
  square: { width: 88, height: 88, borderRadius: voucherRadius.square, alignItems: "center", justifyContent: "center", gap: 2, flexShrink: 0 },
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
