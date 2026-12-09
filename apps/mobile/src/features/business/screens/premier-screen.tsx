import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { RefreshControl, ScrollView, StyleSheet, View } from "react-native";

import { Button } from "@/components/button";
import { ErrorState } from "@/components/error-state";
import { Icon } from "@/components/icon";
import { Skeleton } from "@/components/skeleton";
import { Text } from "@/components/text";
import { useSession } from "@/features/auth";
import { moneyLabel } from "@/generated/shared/lib/money";
import { useErrorCopy } from "@/lib/error-copy";
import { useLocale } from "@/lib/i18n/useT";
import { colors, radius, space } from "@/theme";

import { TAB_META } from "../access/menu";
import { useBusinessIdentity } from "../access/queries";
import { useBusinessT, type BusinessT } from "../access/words";
import { PageHead } from "../components/page-head";
import { day } from "../monitor/model";
import { getPremier, type PlacePremier, type PremierPack, type PremierSubscription, turnOffPremierRenewal } from "../premier/api";

/** The level's name, index = Premier level. A product name: English always. */
const LEVEL_NAME = ["No Premier", "Pro", "Max"] as const;
const levelOf = (n: number): 0 | 1 | 2 => (n === 1 || n === 2 ? n : 0);
const ORIGINS = new Set(["mesita", "guest", "owner"]);

/** The refusals the owner reads in words (premier.refused.<code>). */
const REFUSED = new Set(["archived", "unlisted", "paid_higher", "cap_reached", "upgrade_needed", "no_pro", "in_progress", "stripe_unavailable", "not_available", "owner_only", "below_minimum"]);

/** What each plan gives, as checklist rows: [key, included]. */
const FEATURES: Record<"free" | "pro" | "max", [string, boolean][]> = {
  free: [
    ["premier.feat.free.1", true],
    ["premier.feat.free.2", true],
    ["premier.featNo.1", false],
    ["premier.featNo.2", false],
  ],
  pro: [1, 2, 3, 4].map((n) => [`premier.feat.pro.${n}`, true]),
  max: [1, 2, 3].map((n) => [`premier.feat.max.${n}`, true]),
};

/** A plan's period and end, from the server's kind. */
function packPeriod(t: BusinessT, p: PremierPack, lng: string): { period: string; until: string | null } {
  const until = p.ends_at ? day(p.ends_at, "UTC", lng) : null;
  if (p.kind === "upgrade") return { period: t("premier.periodUpgrade"), until };
  if (p.kind === "renew") return { period: t("premier.periodRenew"), until };
  return { period: p.days >= 365 && p.days <= 366 ? t("premier.perYear") : t("premier.forDays", { count: p.days }), until };
}

/** MANAGE › PREMIER (web PremierPanel): the plan running now and the ad
 *  counts, Free · Pro · Max stacked, then the Upgrade days. The phone never
 *  sells Premier nor points to where it is sold (Docs › mobile-app-business-
 *  side, Decisions): where the web has Buy, Upgrade or Renew, the phone says
 *  the web's own "not available here" line, and the Referral code, which
 *  only changes a purchase, is not drawn.
 *
 *  With premier_subscriptions on (MESITA-6473) the running subscription
 *  shows in its own card as on the web (tier, renewal date, the yearly
 *  price, who pays), with Turn off renewal for the owner; the web's
 *  renewal-on, Upgrade to Max and Manage card and invoices are not drawn
 *  (each buys or points to a payment), and the plan cards' Subscribe
 *  buttons read the same "not available here" line. */
export function PremierScreen({ placeId }: { placeId: string }) {
  const { guestId } = useSession();
  const languageOn = useBusinessIdentity().data?.flags.business_language === true;
  const t = useBusinessT(languageOn);
  const locale = useLocale();
  const lng = languageOn ? locale : "en";
  const read = useQuery({ queryKey: ["business", "premier", guestId, placeId], queryFn: ({ signal }) => getPremier(placeId, signal) });
  const said = useErrorCopy(read.error);
  const meta = TAB_META.premier;
  return (
    <ScrollView style={styles.page} contentContainerStyle={styles.body} refreshControl={<RefreshControl refreshing={read.isRefetching} onRefresh={() => void read.refetch()} />}>
      <PageHead title={meta.label} sub={t(`tabs.${meta.line}`)} />
      {read.isPending ? (
        <>
          <Skeleton style={styles.boneTop} />
          <Skeleton style={styles.bone} />
          <Skeleton style={styles.bone} />
        </>
      ) : !read.data ? (
        <ErrorState title={t("premier.loadError")} message={said.message} offline={said.offline} requestId={said.requestId} onRetry={() => void read.refetch()} />
      ) : (
        <Panel data={read.data} t={t} lng={lng} placeId={placeId} />
      )}
    </ScrollView>
  );
}

function Panel({ data, t, lng, placeId }: { data: PlacePremier; t: BusinessT; lng: string; placeId: string }) {
  const level = data.level;
  // With subscriptions on the packs are not sold (MESITA-6473).
  const shop = data.subscriptions ? null : data.shop;
  const sells = shop != null || data.subscriptions;
  const planName = level > 0 ? LEVEL_NAME[level] : t("premier.free");
  const shown = data.ads.impressions;
  const opened = data.ads.taps;
  const origin = (o: string) => t(`premier.origin.${ORIGINS.has(o) ? o : "mesita"}`);
  return (
    <>
      <View style={styles.card}>
        <View style={styles.titleRow}>
          <Text role="heading">{t("premier.yourPlan", { plan: planName })}</Text>
          {level > 0 ? <Seal /> : null}
        </View>
        <Text role="small" tone="muted">
          {shop?.plan ? (
            <Text role="small" style={styles.bold}>
              {t("premier.planUntil", { plan: `Premier ${LEVEL_NAME[shop.plan.tier]}`, date: day(shop.plan.ends_at, "UTC", lng) })}{" "}
            </Text>
          ) : null}
          {sells ? t("premier.aboutPlans") : t("premier.aboutGuests")}
        </Text>
        {level > 0 || shown > 0 || opened > 0 ? (
          <View style={styles.counts}>
            <Count label={t("premier.shown")} value={shown} />
            <Count label={t("premier.opened")} value={opened} />
          </View>
        ) : null}
      </View>

      {data.subscription ? <SubscriptionCard placeId={placeId} sub={data.subscription} t={t} lng={lng} /> : null}

      <Tiers data={{ ...data, shop }} t={t} lng={lng} />

      <View style={styles.table}>
        {data.upgrades.length > 0 ? (
          data.upgrades.map((u, i) => (
            <View key={`${u.starts_at}-${u.ends_at}-${u.tier}`} style={[styles.upgrade, i > 0 && styles.divider]}>
              <View style={styles.between}>
                <Text role="label">{LEVEL_NAME[levelOf(u.tier)]}</Text>
                <Text role="small" tone="muted" style={styles.right}>
                  {origin(u.origin)}
                </Text>
              </View>
              <Text role="small" tone="muted" style={styles.num}>
                {day(u.starts_at, "UTC", lng)} – {day(u.ends_at, "UTC", lng)}
              </Text>
            </View>
          ))
        ) : (
          <Text role="small" tone="muted" style={styles.upgrade}>
            {sells ? t("premier.noUpgradeShop") : t("premier.noUpgrade")}
          </Text>
        )}
      </View>
    </>
  );
}

function Count({ label, value }: { label: string; value: number }) {
  return (
    <View style={styles.count}>
      <Text role="caption" tone="muted">
        {label}
      </Text>
      <Text role="strong" style={styles.num}>
        {value.toLocaleString("en-US")}
      </Text>
    </View>
  );
}

/** The Premier tag as guests see it: gold, a black border and the rosette. */
function Seal() {
  return (
    <View style={styles.seal}>
      <Icon name="premier" size={16} />
      <Text role="small" tone="premierInk" style={styles.bold}>
        Premier
      </Text>
    </View>
  );
}

function Tiers({ data, t, lng }: { data: PlacePremier; t: BusinessT; lng: string }) {
  const { level, shop, catalog } = data;
  const packs = shop?.packs ?? [];
  const ownerOnly = Boolean(shop) && (data.role === "editor" || (packs.length > 0 && packs.every((p) => p.code === "owner_only")));
  const offered = packs.filter((p) => p.available);
  const noRefund = shop?.noRefund ? (lng === "es-MX" && shop.noRefund.es ? shop.noRefund.es : shop.noRefund.en) : "";
  const currency = packs[0]?.currency ?? catalog[0]?.currency ?? "USD";

  /** Where the web puts Buy, Upgrade or Renew: the plan is on sale on the
   *  web, so the phone says buying here isn't available. */
  const action = (tier: 1 | 2, current: boolean, dark: boolean): ReactNode => {
    const line = (words: string, lock = false) => (
      <View style={styles.line}>
        {lock ? <Icon name="lock" size={16} color={dark ? colors.onInkSoft : colors.muted} /> : null}
        <Text role="small" style={[styles.flex, { color: dark ? colors.onInkSoft : colors.muted }]}>
          {words}
        </Text>
      </View>
    );
    if (data.subscriptions) {
      if (current) return <CurrentMark dark={dark} t={t} />;
      if (data.subscription) return null;
      return data.role === "owner" ? line(t("premier.refused.not_available")) : line(t("premier.ownerOnly"), true);
    }
    const pack = offered.find((p) => p.tier === tier) ?? packs.find((p) => p.tier === tier && p.code && REFUSED.has(p.code) && p.code !== "owner_only" && p.code !== "downgrade");
    if (pack?.available && !ownerOnly) return current ? <CurrentMark dark={dark} t={t} /> : line(t("premier.refused.not_available"));
    if (current) return <CurrentMark dark={dark} t={t} />;
    if (ownerOnly) return line(t("premier.ownerOnly"), true);
    if (pack?.code) return line(t(`premier.refused.${pack.code}`));
    return line(t("premier.catalogNote"));
  };

  const price = (tier: 1 | 2): { cents: number; period: string; until: string | null } | null => {
    const pack = offered.find((p) => p.tier === tier) ?? packs.find((p) => p.tier === tier);
    if (pack) return { cents: pack.price_cents, ...packPeriod(t, pack, lng) };
    const c = catalog.find((x) => x.tier === tier);
    if (!c) return null;
    return { cents: c.price_cents, period: c.days >= 365 && c.days <= 366 ? t("premier.perYear") : t("premier.forDays", { count: c.days }), until: null };
  };

  return (
    <>
      <Tier
        name={t("premier.free")}
        blurb={t("premier.visibility0")}
        amount={moneyLabel(0, currency)}
        period={t("premier.always")}
        note={t("premier.freeNote")}
        features={FEATURES.free}
        cta={level === 0 ? <CurrentMark t={t} /> : null}
        t={t}
      />
      {([1, 2] as const).map((tier) => {
        const p = price(tier);
        const dark = tier === 2;
        return (
          <Tier
            key={tier}
            name={LEVEL_NAME[tier]}
            flag={level === tier ? t("premier.currentPlan") : tier === 1 && level === 0 ? t("premier.recommended") : null}
            blurb={t(`premier.visibility${tier}`)}
            amount={p ? moneyLabel(p.cents, currency) : "—"}
            period={p?.period ?? ""}
            note={data.subscriptions ? t("premier.sub.renewsYearly") : p?.until ? t("premier.until", { date: p.until }) : t("premier.oneYear")}
            features={FEATURES[tier === 1 ? "pro" : "max"]}
            tone={tier === 1 ? "pro" : "max"}
            cta={action(tier, level === tier, dark)}
            t={t}
          />
        );
      })}
      {noRefund ? (
        <Text role="caption" tone="muted">
          {noRefund}
        </Text>
      ) : null}
    </>
  );
}

/** The running subscription (web SubscriptionCard): tier, renewal date, the
 *  yearly price and who pays; Turn off renewal for the owner. */
function SubscriptionCard({ placeId, sub, t, lng }: { placeId: string; sub: PremierSubscription; t: BusinessT; lng: string }) {
  const queryClient = useQueryClient();
  const off = useMutation({
    mutationFn: () => turnOffPremierRenewal(placeId),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ["business", "premier"] }),
  });
  const date = sub.period_end ? day(sub.period_end, "UTC", lng) : null;
  return (
    <View style={styles.card}>
      <Text role="heading">{t("premier.sub.title", { plan: `Premier ${LEVEL_NAME[sub.tier]}` })}</Text>
      {date ? (
        <Text role="small" style={styles.bold}>
          {t(sub.renews ? "premier.sub.renewsOn" : "premier.sub.endsOn", { date })}
        </Text>
      ) : null}
      {sub.status === "past_due" ? (
        <Text role="small" tone="danger">
          {t("premier.sub.pastDue")}
        </Text>
      ) : null}
      <View style={styles.counts}>
        <View style={styles.count}>
          <Text role="caption" tone="muted">
            {t("premier.sub.priceLabel")}
          </Text>
          <Text role="strong" style={styles.num}>
            {t("premier.sub.price", { amount: moneyLabel(sub.price_cents, sub.currency) })}
          </Text>
        </View>
        <View style={styles.count}>
          <Text role="caption" tone="muted">
            {t("premier.sub.payerLabel")}
          </Text>
          <Text role="strong">{t(sub.payer === "you" ? "premier.sub.payerYou" : "premier.sub.payerGuest")}</Text>
        </View>
      </View>
      {!sub.can_toggle ? (
        <View style={styles.line}>
          <Icon name="lock" size={16} color={colors.muted} />
          <Text role="small" tone="muted" style={styles.flex}>
            {t("premier.ownerOnly")}
          </Text>
        </View>
      ) : sub.renews ? (
        <Button label="Turn off renewal" kind="grey" pill busy={off.isPending} onPress={() => off.mutate()} />
      ) : null}
      {off.error ? (
        <Text role="small" tone="danger">
          {off.error instanceof Error ? off.error.message : String(off.error)}
        </Text>
      ) : null}
    </View>
  );
}

function CurrentMark({ dark = false, t }: { dark?: boolean; t: BusinessT }) {
  return (
    <View style={[styles.current, dark && styles.currentDark]}>
      <Text role="small" style={[styles.bold, { color: dark ? colors.onInkSoft : colors.muted }]}>
        {t("premier.currentPlan")}
      </Text>
    </View>
  );
}

/** One plan's card: name and multiplier, the price large, what it gives. */
function Tier({
  name,
  badge,
  flag,
  blurb,
  amount,
  period,
  note,
  features,
  tone,
  cta,
  t,
}: {
  name: string;
  badge?: string;
  flag?: string | null;
  blurb: string;
  amount: string;
  period: string;
  note: string;
  features: [string, boolean][];
  tone?: "pro" | "max";
  cta: ReactNode;
  t: BusinessT;
}) {
  const dark = tone === "max";
  const ink = dark ? colors.onInk : colors.ink;
  const soft = dark ? colors.onInkSoft : colors.muted;
  return (
    <View style={[styles.tier, dark && styles.tierDark, tone === "pro" && styles.tierPro, flag ? styles.flagged : null]}>
      {flag ? (
        <View style={styles.flag}>
          <Text role="caption" tone="premierInk" style={styles.bold}>
            {flag}
          </Text>
        </View>
      ) : null}
      <View>
        <View style={styles.titleRow}>
          <Text role="heading" style={{ color: ink }}>
            {name}
          </Text>
          {badge ? (
            <View style={[styles.badge, { backgroundColor: dark ? colors.premier : colors.premierGold }]}>
              <Text role="caption" style={[styles.heavy, { color: dark ? colors.onInk : colors.premierInk }]}>
                {badge}
              </Text>
            </View>
          ) : null}
        </View>
        <Text role="small" style={{ color: soft }}>
          {blurb}
        </Text>
      </View>
      <View>
        <View style={styles.priceRow}>
          <Text role="hero" style={[styles.num, { color: ink }]}>
            {amount}
          </Text>
          <Text role="small" style={{ color: soft }}>
            {period}
          </Text>
        </View>
        <Text role="small" style={{ color: soft }}>
          {note}
        </Text>
      </View>
      <View style={styles.cta}>{cta}</View>
      <View style={[styles.features, { borderTopColor: dark ? colors.onInkLine : colors.border }]}>
        {features.map(([key, on]) => (
          <View key={key} style={styles.line}>
            <View style={[styles.tick, { backgroundColor: !on ? colors.fill : dark ? colors.onInkLine : colors.statusGreen }]}>
              <Text role="caption" style={[styles.heavy, { color: !on ? colors.muted : dark ? colors.premierGold : colors.statusGreenInk }]}>
                {on ? "✓" : "–"}
              </Text>
            </View>
            <Text role="small" style={[styles.flex, { color: on ? ink : soft }]}>
              {t(key)}
            </Text>
          </View>
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.page },
  body: { padding: space.lg, paddingTop: space.xl, paddingBottom: space.xxl, gap: space.lg },
  boneTop: { height: 140, borderRadius: radius["2xl"] },
  bone: { height: 360, borderRadius: radius["2xl"] },
  card: { gap: space.sm, padding: space.lg, borderRadius: radius["2xl"], borderWidth: 1, borderColor: colors.border, backgroundColor: colors.paper },
  titleRow: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: space.sm },
  bold: { fontWeight: "600" },
  heavy: { fontWeight: "800" },
  num: { fontVariant: ["tabular-nums"] },
  flex: { flex: 1, minWidth: 0 },
  right: { flexShrink: 1, textAlign: "right" },
  counts: { flexDirection: "row", gap: space.md, marginTop: space.sm },
  count: { flex: 1, paddingHorizontal: 14, paddingVertical: 10, borderRadius: radius.xl, backgroundColor: colors.fillSoft },
  seal: { flexDirection: "row", alignItems: "center", gap: 6, height: 28, paddingHorizontal: 10, borderRadius: radius.full, borderWidth: 1, borderColor: colors.offerBox, backgroundColor: colors.premierGold },
  table: { borderRadius: radius["2xl"], borderWidth: 1, borderColor: colors.border, backgroundColor: colors.paper, overflow: "hidden" },
  upgrade: { paddingHorizontal: space.lg, paddingVertical: space.md, gap: 2 },
  divider: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
  between: { flexDirection: "row", alignItems: "baseline", justifyContent: "space-between", gap: space.md },
  tier: { gap: space.lg, padding: space.xl, borderRadius: radius["3xl"], borderWidth: 1, borderColor: colors.border, backgroundColor: colors.paper },
  tierPro: { borderWidth: 2, borderColor: colors.ink },
  tierDark: { borderColor: colors.offerBox, backgroundColor: colors.offerBox },
  flagged: { marginTop: space.sm },
  flag: { position: "absolute", top: -12, left: space.xl, paddingHorizontal: space.md, paddingVertical: 4, borderRadius: radius.full, borderWidth: 1, borderColor: colors.offerBox, backgroundColor: colors.premierGold },
  badge: { paddingHorizontal: space.sm, paddingVertical: 4, borderRadius: radius.lg },
  priceRow: { flexDirection: "row", flexWrap: "wrap", alignItems: "baseline", columnGap: space.sm },
  cta: { minHeight: 44, justifyContent: "center" },
  current: { height: 44, alignItems: "center", justifyContent: "center", borderRadius: radius.full, backgroundColor: colors.fill },
  currentDark: { backgroundColor: colors.onInkLine },
  line: { flexDirection: "row", alignItems: "flex-start", gap: space.sm },
  features: { gap: 10, paddingTop: space.lg, borderTopWidth: 1 },
  tick: { width: 20, height: 20, borderRadius: 10, alignItems: "center", justifyContent: "center" },
});
