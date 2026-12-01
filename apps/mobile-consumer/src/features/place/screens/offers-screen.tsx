import { Image } from "expo-image";
import { useQuery } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";

import { moneyLabel } from "@/generated/shared/lib/money";
import { Button } from "@/components/button";
import { ErrorState } from "@/components/error-state";
import { Icon } from "@/components/icon";
import { Skeleton } from "@/components/skeleton";
import { Text } from "@/components/text";
import { CREDITS_FOOTER, IN_PERSON } from "@/generated/shared/lib/credits-help";
import { OFFERS_PAGE_TONE, prepayRowWords, prepaySplitWords } from "@/generated/shared/lib/offers";
import type { PlaceDetail, PlaceMoney, VoucherCatalogLine, VoucherKey } from "@/generated/shared/place-detail";
import { useSession } from "@/features/auth";
import { useErrorCopy } from "@/lib/error-copy";
import { openWebFlow } from "@/lib/open-web-flow";
import { colors, pressedStyle, radius, space, text, toneFill, weight } from "@/theme";

import { getPlaceDetail, webOffersUrl } from "../api";

const NAME: Record<VoucherKey, string> = {
  voucher_welcome: "Welcome Bonus",
  voucher_vip: "VIP",
  voucher_200: "Small Bonus",
  voucher_1000: "Medium Bonus",
  voucher_5000: "Big Bonus",
};

/** The row's name: the size alone (the web's Product.short). */
const SHORT: Record<VoucherKey, string> = {
  voucher_welcome: "Welcome",
  voucher_vip: "VIP",
  voucher_200: "Small",
  voucher_1000: "Medium",
  voucher_5000: "Big",
};

/** The row's rule (the web's Product.brief): Welcome's alone; the others say
 *  their stock (MESITA-5300, the web's: Few left · Sold out; plenty says
 *  nothing, MESITA-5362). */
const RULE: Partial<Record<VoucherKey, string>> = {
  voucher_welcome: "Only one per guest",
};

/** The stock word, the server's; none when the room is unknown. */
function stockWord(box: PlaceMoney | undefined, key: VoucherKey): { text: string; tone: "muted" | "wait" } | null {
  const soldOutAll = box?.vouchers_on_sale === false && box?.vouchers_paused === "limit";
  const s = soldOutAll ? "sold_out" : box?.stock?.[key]?.state;
  if (s === "sold_out") return { text: "Sold out", tone: "muted" };
  if (key === "voucher_welcome") return null;
  if (s === "few") return { text: "Few left", tone: "wait" };
  return null;
}

/** How it works, said once: the web's four steps and its closing line (MESITA-5254). */
const HOW_IT_WORKS =
  "1. Pay. 2. Get what you paid as credits, right away. 3. Wait 3 hours. 4. Get your bonus. Welcome is only one per place, your first time here. Small, Medium and Big you can buy again, while the place has credit left to sell. To spend your credit, open Pay and show your QR to your waiter: it pays any bill at this place, never the tip, and never expires. You can also send it to a friend as a gift.";

/** "Not read yet": a number before its catalog line arrives. */
const UNREAD = "…";

/** The badge, "+15%": the server's catalog line only. */
function bonusTag(line: VoucherCatalogLine): string {
  return line.price_cents > 0 ? `+${Math.round((line.bonus_cents * 100) / line.price_cents)}%` : UNREAD;
}

const LIMIT: Record<VoucherKey, string> = {
  voucher_welcome: "Only one.",
  voucher_vip: "One per visit.",
  voucher_200: "Buy again while the place has credit left.",
  voucher_1000: "Buy again while the place has credit left.",
  voucher_5000: "Buy again while the place has credit left.",
};

/** PAID NOW, BONUS IN 3 HOURS (MESITA-5145): before the guest pays, both
 *  parts: "$1,000.00MX to use now · +$150.00MX bonus in 3 hours". */
function offerFacts(key: VoucherKey, line: VoucherCatalogLine, currency: string) {
  const bonus = line.price_cents > 0 ? `${Math.round((line.bonus_cents / line.price_cents) * 100)}% bonus` : null;
  return {
    pay: `${prepaySplitWords(line, currency)}.`,
    limit: LIMIT[key],
    bonus,
  };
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
  const when = at && !Number.isNaN(at.getTime()) ? at.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" }) : "";
  return { ready, pending: `+${moneyLabel(balance.pending_cents, currency)} ${when ? `lands at ${when}` : "lands soon"}` };
}

/** ONE BLACK HEADER (the web's OffersPageBody, MESITA-5113): drawn, never the
 *  system's (MESITA-5102). Back, the place's photo, its name over the
 *  guest's credits here, and an "Offers" pill at the right. */
function Header({ onBack, place, moneyBox }: { onBack: () => void; place?: PlaceDetail | null; moneyBox?: PlaceMoney }) {
  const credit = creditParts(moneyBox);
  return (
    <View style={styles.top}>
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

/** What this place sells. Paying for one stays on the web: the button opens
 *  it in the in-app browser sheet, pre-picked to the chosen bonus
 *  (MESITA-5113), and refetches here on return. */
export function OffersScreen({ id, offerKey = "" }: { id: string; offerKey?: string }) {
  const router = useRouter();
  const session = useSession();
  const back = () => router.back();
  const query = useQuery({ queryKey: ["place-detail", id], queryFn: ({ signal }) => getPlaceDetail(id, signal) });
  const copy = useErrorCopy(query.error);
  if (query.isPending) {
    return (
      <View style={styles.screen}>
        <Header onBack={back} />
        <Skeleton style={styles.fill} />
      </View>
    );
  }
  if (query.isError) {
    return (
      <View style={styles.screen}>
        <Header onBack={back} />
        <ErrorState message={copy.message} offline={copy.offline} requestId={copy.requestId} onRetry={() => void query.refetch()} />
      </View>
    );
  }
  const place = query.data;
  const moneyBox = place?.money;
  const sell = moneyBox?.sell ?? [];
  const asked = isVoucherKey(offerKey) ? offerKey : null;
  if (offerKey && asked && moneyBox && sell.includes(asked)) {
    const line = moneyBox.catalog[asked];
    const currency = moneyBox.currency ?? "mxn";
    return (
      <View style={styles.screen}>
        <Header onBack={back} place={place} moneyBox={moneyBox} />
        <ScrollView style={styles.fill} contentContainerStyle={styles.page}>
          {moneyBox.test_mode ? <Text role="small">Test mode. No real money is moving, and the offers are fake.</Text> : null}
          <Text role="title">{NAME[asked]}</Text>
          {line ? (
            <View style={styles.facts}>
              <Text role="body">{offerFacts(asked, line, currency).pay}</Text>
              <Text role="small" tone="muted">{LIMIT[asked]}</Text>
              {line.bonus_cents > 0 ? <Text role="caption" tone="muted">{offerFacts(asked, line, currency).bonus}</Text> : null}
            </View>
          ) : (
            <Text role="body">{"This offer isn't priced yet."}</Text>
          )}
          <Button label="Prepay on mesita.ai" onPress={() => void openWebFlow(webOffersUrl(id, asked, session.guestId), () => query.refetch())} />
          <Button kind="secondary" label="All offers" onPress={() => router.setParams({ key: "" })} />
        </ScrollView>
      </View>
    );
  }
  if (offerKey) {
    return (
      <View style={styles.screen}>
        <Header onBack={back} place={place} moneyBox={moneyBox} />
        <ScrollView style={styles.fill} contentContainerStyle={styles.page}>
          <Text role="body">{"This offer isn't here."}</Text>
          <Button kind="secondary" label="All offers" onPress={() => router.setParams({ key: "" })} />
        </ScrollView>
      </View>
    );
  }
  return (
    <View style={styles.screen}>
      <Header onBack={back} place={place} moneyBox={moneyBox} />
      <ScrollView style={styles.fill} contentContainerStyle={styles.page}>
      {moneyBox?.test_mode ? <Text role="small">Test mode. No real money is moving, and the offers are fake.</Text> : null}
      {moneyBox?.vouchers_on_sale === false && moneyBox?.vouchers_paused === "limit" ? <Text role="strong">This place has sold all its credit for now.</Text> : null}
      {sell.length === 0 ? <Text role="body">This place has no offers right now.</Text> : (
        // A TABLE (MESITA-5374, the web's: Pato, 2026-12-01, "A · Table"): one
        // white card in the server's order. A head line, Offer · Pay · Get,
        // then a row per offer: its name, what is paid, what is got in bold;
        // under them "+N%" as a pill in the offer's colour, with the rule or
        // the stock word beside it. Two columns of tiles before (MESITA-5360).
        <View style={styles.table} testID="offers-list">
          <View style={styles.line} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
            <Text style={[styles.head, styles.offer]}>Offer</Text>
            <Text style={[styles.head, styles.pay]}>Pay</Text>
            <Text style={[styles.head, styles.get]}>Get</Text>
          </View>
          {sell.map((key) => {
            const line = moneyBox?.catalog[key];
            const currency = moneyBox?.currency ?? "mxn";
            const words = line ? prepayRowWords(line, currency) : null;
            const fill = toneFill(OFFERS_PAGE_TONE[key]);
            const stock = stockWord(moneyBox, key);
            return (
              <Pressable
                key={key}
                accessibilityRole="button"
                accessibilityLabel={words ? `${SHORT[key]}. ${words.pay}. ${words.get}` : SHORT[key]}
                onPress={() => router.setParams({ key })}
                style={({ pressed }) => [styles.row, pressed && pressedStyle]}
                testID={`voucher-${key}`}
              >
                <View style={styles.line}>
                  <Text style={[styles.name, styles.offer]} numberOfLines={1}>{SHORT[key]}</Text>
                  <Text style={[styles.amount, styles.pay]}>{words ? words.pay.replace(/^Pay /, "") : UNREAD}</Text>
                  {/* The whole credit, always (MESITA-5333). */}
                  <Text style={[styles.amount, styles.get, styles.deal]}>{words ? words.get.replace(/^Get /, "") : UNREAD}</Text>
                </View>
                <View style={styles.under}>
                  <View style={[styles.pill, { backgroundColor: fill.bg }]}>
                    <Text style={[styles.pillWords, { color: fill.ink }]}>{line ? bonusTag(line) : UNREAD}</Text>
                  </View>
                  {RULE[key] ? <Text style={styles.foot}>{RULE[key]}</Text> : null}
                  {stock ? <Text style={[styles.foot, stock.tone === "wait" && styles.few]}>{stock.text}</Text> : null}
                </View>
              </Pressable>
            );
          })}
        </View>
      )}
      {/* IN PERSON ONLY, ITS OWN BOX (MESITA-5302), above the steps. */}
      <View style={styles.inPerson} testID="offers-in-person">
        <Text role="strong">{IN_PERSON.title}</Text>
        <Text role="small">{IN_PERSON.text}</Text>
      </View>
      <Text role="caption" tone="muted">{HOW_IT_WORKS}</Text>
      <Text role="caption" tone="muted">{CREDITS_FOOTER}</Text>
      <Text role="caption" tone="muted">Prepay happens on the web.</Text>
      </ScrollView>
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
  // One white card, a table (MESITA-5374): the head line and every row share
  // the Pay and Get column widths, so the amounts line up.
  table: { backgroundColor: colors.paper, borderRadius: radius["2xl"], paddingHorizontal: 14, overflow: "hidden" },
  line: { flexDirection: "row", alignItems: "center", gap: space.sm, minHeight: 36 },
  head: { ...text.sm, color: colors.muted },
  offer: { flex: 1, minWidth: 0 },
  pay: { width: 76, textAlign: "right" },
  get: { width: 84, textAlign: "right" },
  row: { gap: space.xs, paddingVertical: space.md, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
  name: { ...text.base, fontWeight: weight.semibold, color: colors.ink },
  amount: { ...text.sm, color: colors.ink, fontVariant: ["tabular-nums"] },
  deal: { fontWeight: weight.bold },
  under: { flexDirection: "row", alignItems: "center", flexWrap: "wrap", gap: space.sm },
  pill: { borderRadius: radius.full, paddingHorizontal: space.sm, paddingVertical: 2 },
  pillWords: { ...text.sm, fontWeight: weight.bold, fontVariant: ["tabular-nums"] },
  foot: { ...text.sm, color: colors.muted, fontVariant: ["tabular-nums"] },
  few: { fontWeight: weight.bold, color: colors.ink },
  inPerson: { gap: space.xs, padding: space.md, backgroundColor: colors.paper, borderRadius: radius["2xl"] },
});
