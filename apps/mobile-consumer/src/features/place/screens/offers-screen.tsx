import { Image } from "expo-image";
import { useQuery } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { moneyLabel } from "@/generated/shared/lib/money";
import { Button } from "@/components/button";
import { ErrorState } from "@/components/error-state";
import { Icon } from "@/components/icon";
import { Skeleton } from "@/components/skeleton";
import { Text } from "@/components/text";
import { CREDITS_FOOTER, IN_PERSON } from "@/generated/shared/lib/credits-help";
import { ALWAYS_SHOWN, offerLockWord, OFFERS_PAGE_TONE, prepayRowWords, prepaySplitWords } from "@/generated/shared/lib/offers";
import type { PlaceDetail, PlaceMoney, VoucherCatalogLine, VoucherKey } from "@/generated/shared/place-detail";
import { useRequireAccount } from "@/features/auth";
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

/** What this place sells. Buy opens the native checkout with the guest's saved
 *  card (MESITA-5430; it was the web in the in-app browser, MESITA-5113). */
export function OffersScreen({ id, offerKey = "" }: { id: string; offerKey?: string }) {
  const router = useRouter();
  const requireAccount = useRequireAccount();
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
          <Button
            label="Buy Credits"
            onPress={() => {
              const path = `/wallet/place/${id}/buy?voucher=${asked}&name=${encodeURIComponent(NAME[asked])}`;
              if (requireAccount(path)) router.push({ pathname: "/wallet/place/[id]/buy", params: { id, voucher: asked, name: NAME[asked] } });
            }}
          />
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
      {(
        // TILES (MESITA-5360, the web's: Pato, 2026-12-01, "i do prefer d"):
        // two columns of white cards in the server's order. The offer's
        // colour is the tile's top, with the name and "+N%" big; under it
        // "Get $150", "Pay $100", then the rule or the stock word.
        // THE FOUR, ALWAYS (Pato, 2026-12-02, MESITA-5439, the web's): Welcome,
        // Small, Medium, Big on every page; one the guest can't buy is a grey,
        // locked tile with its reason. VIP shows only where it sells.
        <View style={styles.grid} testID="offers-list">
          {[...ALWAYS_SHOWN, ...sell.filter((k) => !ALWAYS_SHOWN.includes(k))].map((key) => {
            const line = moneyBox?.catalog[key];
            const currency = moneyBox?.currency ?? "mxn";
            const words = line ? prepayRowWords(line, currency) : null;
            const fill = toneFill(OFFERS_PAGE_TONE[key]);
            const stock = stockWord(moneyBox, key);
            const lock = offerLockWord(moneyBox, key);
            const blocked = lock !== null;
            const top = blocked ? { bg: colors.bone, ink: colors.muted } : fill;
            return (
              <Pressable
                key={key}
                accessibilityRole="button"
                accessibilityLabel={blocked ? `${SHORT[key]}, ${lock}` : SHORT[key]}
                accessibilityState={{ disabled: blocked }}
                disabled={blocked}
                onPress={() => router.setParams({ key })}
                style={({ pressed }) => [styles.tile, pressed && pressedStyle]}
                testID={`voucher-${key}`}
              >
                <View style={[styles.tileTop, { backgroundColor: top.bg }]}>
                  <Text style={[styles.name, { color: top.ink }]}>{SHORT[key]}</Text>
                  <Text style={[styles.bonusWords, { color: top.ink }]}>{line ? bonusTag(line) : UNREAD}</Text>
                </View>
                <View style={styles.body}>
                  {/* The whole credit, always (MESITA-5333). */}
                  <Text style={styles.deal} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}>
                    {words ? words.get : UNREAD}
                  </Text>
                  <Text style={styles.foot}>{words ? words.pay : UNREAD}</Text>
                  {blocked ? (
                    lock === "Sold out" ? <Text style={styles.foot}>{lock}</Text> : (
                      <View style={styles.lockRow}>
                        <Icon name="lock" size={14} strokeWidth={2.5} color={colors.ink} />
                        <Text style={[styles.foot, styles.few]}>{lock}</Text>
                      </View>
                    )
                  ) : (
                    <>
                      {RULE[key] ? <Text style={styles.foot}>{RULE[key]}</Text> : null}
                      {stock ? <Text style={[styles.foot, stock.tone === "wait" && styles.few]}>{stock.text}</Text> : null}
                    </>
                  )}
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
  // A tile per offer, two to a row (MESITA-5360): half the row less half the gap.
  grid: { flexDirection: "row", flexWrap: "wrap", gap: space.md },
  tile: { flexBasis: "47%", flexGrow: 1, minWidth: 0, backgroundColor: colors.paper, borderRadius: radius["2xl"], overflow: "hidden" },
  tileTop: { gap: 2, paddingHorizontal: 14, paddingVertical: space.md },
  name: { ...text.sm, fontWeight: weight.bold },
  bonusWords: { ...text["3xl"], lineHeight: text["3xl"].fontSize, fontWeight: weight.bold, letterSpacing: text["3xl"].fontSize * tracking.tight, fontVariant: ["tabular-nums"] },
  body: { flex: 1, gap: 2, paddingHorizontal: 14, paddingTop: space.md, paddingBottom: 14 },
  deal: { ...text.xl, lineHeight: text.xl.fontSize * leading.tight, fontWeight: weight.bold, letterSpacing: text.xl.fontSize * tracking.tight, color: colors.ink, fontVariant: ["tabular-nums"] },
  foot: { ...text.sm, color: colors.muted, fontVariant: ["tabular-nums"] },
  few: { fontWeight: weight.bold, color: colors.ink },
  lockRow: { flexDirection: "row", alignItems: "center", gap: space.xs },
  inPerson: { gap: space.xs, padding: space.md, backgroundColor: colors.paper, borderRadius: radius["2xl"] },
});
