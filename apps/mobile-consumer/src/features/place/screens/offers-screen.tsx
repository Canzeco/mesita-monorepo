import { useQuery } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { Linking, Pressable, ScrollView, StyleSheet, View } from "react-native";

import { moneyLabel } from "@/generated/shared/lib/money";
import { Button } from "@/components/button";
import { ErrorState } from "@/components/error-state";
import { Skeleton } from "@/components/skeleton";
import { Text } from "@/components/text";
import { CREDITS_FOOTER, IN_PERSON } from "@/generated/shared/lib/credits-help";
import { OFFERS_PAGE_TONE, prepayRowWords, prepaySplitWords } from "@/generated/shared/lib/offers";
import type { PlaceMoney, VoucherCatalogLine, VoucherKey } from "@/generated/shared/place-detail";
import { useErrorCopy } from "@/lib/error-copy";
import { colors, leading, pressedStyle, radius, space, text, toneFill, tracking, weight } from "@/theme";

import { getPlaceDetail } from "../api";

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
 *  their stock (MESITA-5300, the web's: Plenty left · Few left · Sold out). */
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
  if (s === "plenty") return { text: "Plenty left", tone: "muted" };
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

function balanceLine(box: PlaceMoney): string | null {
  const balance = box.balance;
  if (!balance) return null;
  const currency = box.currency ?? "mxn";
  const ready = moneyLabel(balance.spendable_cents, currency);
  if (balance.pending_cents <= 0) return `Balance ${ready}`;
  const at = balance.next_ready_at ? new Date(balance.next_ready_at) : null;
  const when = at && !Number.isNaN(at.getTime()) ? at.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" }) : "";
  const pending = `+${moneyLabel(balance.pending_cents, currency)} ${when ? `lands at ${when}` : "lands soon"}`;
  return `Balance ${ready}. ${pending}`;
}

/** What this place sells. Paying for one stays on the web. */
export function OffersScreen({ id, offerKey = "" }: { id: string; offerKey?: string }) {
  const router = useRouter();
  const query = useQuery({ queryKey: ["place-detail", id], queryFn: ({ signal }) => getPlaceDetail(id, signal) });
  const copy = useErrorCopy(query.error);
  if (query.isPending) return <Skeleton style={styles.fill} />;
  if (query.isError) return <ErrorState message={copy.message} offline={copy.offline} requestId={copy.requestId} onRetry={() => void query.refetch()} />;
  const place = query.data;
  const moneyBox = place?.money;
  const sell = moneyBox?.sell ?? [];
  const asked = isVoucherKey(offerKey) ? offerKey : null;
  if (offerKey && asked && moneyBox && sell.includes(asked)) {
    const line = moneyBox.catalog[asked];
    const currency = moneyBox.currency ?? "mxn";
    return (
      <ScrollView style={styles.fill} contentContainerStyle={styles.page}>
        {moneyBox.test_mode ? <Text role="small">Test mode. No real money is moving, and the offers are fake.</Text> : null}
        {balanceLine(moneyBox) ? <Text role="strong">{balanceLine(moneyBox)}</Text> : null}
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
        <Button label="Prepay on the web" onPress={() => void Linking.openURL(`https://mesita.ai/place/${id}/offers/${asked}`)} />
        <Button kind="secondary" label="All offers" onPress={() => router.setParams({ key: "" })} />
      </ScrollView>
    );
  }
  if (offerKey) {
    return (
      <ScrollView style={styles.fill} contentContainerStyle={styles.page}>
        <Text role="body">{"This offer isn't here."}</Text>
        <Button kind="secondary" label="All offers" onPress={() => router.setParams({ key: "" })} />
      </ScrollView>
    );
  }
  return (
    <ScrollView style={styles.fill} contentContainerStyle={styles.page}>
      {moneyBox?.test_mode ? <Text role="small">Test mode. No real money is moving, and the offers are fake.</Text> : null}
      {moneyBox && balanceLine(moneyBox) ? <Text role="strong">{balanceLine(moneyBox)}</Text> : null}
      {moneyBox?.vouchers_on_sale === false && moneyBox?.vouchers_paused === "limit" ? <Text role="strong">This place has sold all its credit for now.</Text> : null}
      {sell.length === 0 ? <Text role="body">This place has no offers right now.</Text> : (
        // ONE PLAIN LIST (Pato, 2026-11-29, MESITA-5177), in the server's
        // order; A CARD PER OFFER on the grey ground (MESITA-5254, the web's:
        // "don't just divide by lines"). THE ROW EXPLAINS ITSELF (MESITA-5206,
        // the web's PrepaySection): "+N%" over "Bonus" in the box; "Pay $X ·
        // Get $Y"; "$X to use now"; "+$Z bonus in 3 hours"; the name and its
        // rule small and grey.
        <View style={styles.card} testID="offers-list">
          {sell.map((key) => {
            const line = moneyBox?.catalog[key];
            const currency = moneyBox?.currency ?? "mxn";
            const words = line ? prepayRowWords(line, currency) : null;
            return (
              <Pressable
                key={key}
                accessibilityRole="button"
                accessibilityLabel={SHORT[key]}
                onPress={() => router.setParams({ key })}
                style={({ pressed }) => [styles.item, { backgroundColor: toneFill(OFFERS_PAGE_TONE[key]).bg }, pressed && pressedStyle]}
                testID={`voucher-${key}`}
              >
                {/* A TICKET (MESITA-5358, the web's): the whole card in the
                    offer's colour; the name, "Get $150" big, "Pay $100" and
                    its rule; a stub behind a dashed perforation, notched in
                    the page's grey, holds the bonus. */}
                <View style={styles.copy}>
                  <Text style={[styles.name, { color: toneFill(OFFERS_PAGE_TONE[key]).ink }]}>{SHORT[key]}</Text>
                  {/* The whole credit, always (MESITA-5333). */}
                  <Text style={[styles.deal, { color: toneFill(OFFERS_PAGE_TONE[key]).ink }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.85}>
                    {words ? words.get : UNREAD}
                  </Text>
                  <Text style={[styles.foot, { color: toneFill(OFFERS_PAGE_TONE[key]).ink }]}>
                    {words ? words.pay : UNREAD}
                    {RULE[key] ? ` · ${RULE[key]}` : ""}
                    {stockWord(moneyBox, key) ? (
                      <Text style={stockWord(moneyBox, key)!.tone === "wait" ? styles.few : undefined}>{` · ${stockWord(moneyBox, key)!.text}`}</Text>
                    ) : null}
                  </Text>
                </View>
                <View style={[styles.perforation, { borderColor: toneFill(OFFERS_PAGE_TONE[key]).ink }]} />
                <View style={styles.stub}>
                  <Text style={[styles.bonusWords, { color: toneFill(OFFERS_PAGE_TONE[key]).ink }]}>{line ? bonusTag(line) : UNREAD}</Text>
                </View>
                <View style={[styles.notch, styles.notchTop]} />
                <View style={[styles.notch, styles.notchBottom]} />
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
  );
}

/** The ticket's stub and its notches (MESITA-5358). */
const STUB = 88;
const NOTCH = 16;

const styles = StyleSheet.create({
  fill: { flex: 1, backgroundColor: colors.fill },
  page: { padding: space.lg, gap: space.md },
  facts: { gap: space.xs },
  // A ticket per offer, the whole card in its colour (MESITA-5358).
  card: { gap: space.md },
  item: { flexDirection: "row", minHeight: 108, borderRadius: radius["2xl"] },
  copy: { flex: 1, minWidth: 0, justifyContent: "center", gap: 2, paddingLeft: space.lg, paddingRight: space.md, paddingVertical: space.md },
  name: { ...text.sm, fontWeight: weight.bold },
  deal: { ...text["2xl"], lineHeight: text["2xl"].fontSize * leading.tight, fontWeight: weight.bold, letterSpacing: text["2xl"].fontSize * tracking.tight, fontVariant: ["tabular-nums"] },
  foot: { ...text.sm, fontVariant: ["tabular-nums"] },
  few: { fontWeight: weight.bold },
  // The dashed line: a zero-width box with a dashed edge all round.
  perforation: { width: 0, borderWidth: 1, borderStyle: "dashed", opacity: 0.4 },
  stub: { width: STUB, alignItems: "center", justifyContent: "center" },
  bonusWords: { ...text.xl, lineHeight: text.xl.fontSize, fontWeight: weight.bold, letterSpacing: text.xl.fontSize * tracking.tight, fontVariant: ["tabular-nums"] },
  notch: { position: "absolute", right: STUB - NOTCH / 2 + 1, width: NOTCH, height: NOTCH, borderRadius: radius.full, backgroundColor: colors.fill },
  notchTop: { top: -NOTCH / 2 },
  notchBottom: { bottom: -NOTCH / 2 },
  inPerson: { gap: space.xs, padding: space.md, backgroundColor: colors.paper, borderRadius: radius["2xl"] },
});
