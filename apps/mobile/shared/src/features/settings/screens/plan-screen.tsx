import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState, type ReactNode } from "react";
import { Image } from "expo-image";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";

import { Button } from "@/components/button";
import { ErrorState } from "@/components/error-state";
import { Skeleton } from "@/components/skeleton";
import { Text } from "@/components/text";
import {
  cancelPlan,
  getPlan,
  PENDING_RECHECK_MS,
  PENDING_RECHECKS,
  planReturn,
  resetDay,
  startPlan,
  type GuestPlanView,
  MESITA_ONE_ON,
} from "@/features/reservations";
import { moneyLabel } from "@/generated/shared/lib/money";
import { useErrorCopy } from "@/lib/error-copy";
import i18n from "@/lib/i18n/config";
import { useLocale, useT } from "@/lib/i18n/useT";
import { openCheckout, webReturnUrl } from "@/lib/web-return";
import { colors, radius, space } from "@/theme";

import { listPremierSubscriptions, premierName, type PremierSubscriptionRow, setPremierRenewal } from "../premier-subscriptions";

// ME › PLAN (MESITA-6289, the web's PlanModal + ProOffer). Top to bottom:
// two photo boxes (MESITA-6959): Mesita Free with this month's usage and the reset day, then Mesita
// One card with the action the guest's plan calls for — Upgrade (Free),
// Renews · Cancel (paid), Keep (cancelled) or nothing (an operator's grant,
// or a payment still processing). The server decides it all
// (consumer-plan-get, -start, -cancel); the price is its `price_cents`.
// Upgrade opens Stripe Checkout in an auth sheet; it comes back to
// /me/plan?plan=<session>, which the read confirms. A pending payment is
// read again every 4 s, 15 times, then Check again.
// Under Mesita One, the Premier the guest pays for places (MESITA-6473,
// consumer-premier-subscriptions-list): "Premier Pro" / "Premier Max", the
// place, the renewal date and the renewal toggle, or "Managed by the owner"
// once the place is claimed. Drawn only when the list has a row.

const PLAN_PATH = "/me/plan";

// Each plan's reservations a month (the web's lib/plan-perks.ts, ported
// MESITA-6292): pinned to RESERVATION_CAP_BY_PLAN in
// supabase/functions/_shared/reservations/reservation-cap.ts — change them
// together. consumer-plan-get sends only the guest's own cap.
const FREE_RESERVATIONS_PER_MONTH = 10;
const PRO_RESERVATIONS_PER_MONTH = 10;

function usedLine(used: number, cap: number): string {
  return i18n.t(used > cap ? "me.plan.usedOver" : "me.plan.used", { used, cap });
}

/** "Renews Dec 14" / "Ends Dec 14, …", or the end of the month in words. */
function periodLine(locale: string, key: "renews" | "ends" | "wontRenew", iso: string | null): string {
  if (!iso) return i18n.t(`me.plan.${key}EndOfMonth`);
  const date = new Date(iso).toLocaleDateString(locale === "en" ? "en-US" : locale, { month: "short", day: "numeric" });
  return i18n.t(`me.plan.${key}`, { date });
}

export function PlanScreen({
  sessionId,
  onSession,
}: {
  /** Checkout's return id (`?plan=cs_…`), from the address or the sheet. */
  sessionId: string | null;
  /** Put a session in the address, or take it out (null). */
  onSession: (sessionId: string | null) => void;
}) {
  const t = useT();
  const locale = useLocale();
  const [busy, setBusy] = useState(false);
  // An action's own words (Cancel, Keep, a refusal), already in the
  // guest's language, win over the read's.
  const [said, setSaid] = useState<{ notice: string | null; error: string | null } | null>(null);
  const [recheckBase, setRecheckBase] = useState(0);
  const queryClient = useQueryClient();
  const query = useQuery({
    enabled: MESITA_ONE_ON,
    queryKey: ["plan", sessionId],
    queryFn: ({ signal }) => getPlan({ sessionId, signal }),
    refetchInterval: (q) =>
      q.state.data?.confirmed === "pending" && q.state.dataUpdateCount - recheckBase < PENDING_RECHECKS ? PENDING_RECHECK_MS : false,
  });
  const copy = useErrorCopy(query.error);
  // Mesita One off: the page is the guest's Premier subscriptions, nothing to sell.
  if (!MESITA_ONE_ON) {
    return (
      <ScrollView style={styles.white} contentContainerStyle={styles.page}>
        <PremierBox locale={locale} />
      </ScrollView>
    );
  }
  if (query.isPending) return <Skeleton style={styles.fill} />;
  if (query.isError) return <ErrorState title={t("me.plan.loadFailed")} message={t("bookings.calendar.tryAgainLine")} offline={copy.offline} requestId={copy.requestId} onRetry={() => void query.refetch()} />;
  const view = query.data;
  const read = planReturn(view, sessionId);
  const notice = said ? said.notice : read.notice && t(read.notice);
  const error = said ? said.error : read.error && t(read.error);
  const pending = view.confirmed === "pending";
  // How many reads this session has had: the rechecks since the last Check again.
  const reads = queryClient.getQueryState(["plan", sessionId])?.dataUpdateCount ?? 0;
  const stalled = pending && reads - recheckBase >= PENDING_RECHECKS;
  const paidPro = view.plan === "premium" && !view.granted;

  async function upgrade() {
    if (busy) return;
    setBusy(true);
    setSaid({ notice: null, error: null });
    const res = await startPlan(webReturnUrl(PLAN_PATH));
    if (res.kind === "checkout") {
      const end = await openCheckout(res.url, PLAN_PATH);
      setBusy(false);
      setSaid(null);
      const id = end.kind === "returned" ? end.params.plan : undefined;
      if (id) onSession(id);
      else void query.refetch();
      return;
    }
    if (res.kind === "resumed") setSaid({ notice: t("me.plan.willRenew"), error: null });
    else if (res.kind === "already_pro") setSaid({ notice: null, error: t("me.plan.alreadyPro") });
    else setSaid({ notice: null, error: t(res.key) });
    if (res.kind !== "error") void query.refetch();
    setBusy(false);
  }

  async function cancel() {
    if (busy) return;
    setBusy(true);
    setSaid({ notice: null, error: null });
    try {
      const res = await cancelPlan();
      setSaid({ notice: periodLine(locale, "wontRenew", res.paidUntil), error: null });
      void query.refetch();
    } catch {
      setSaid({ notice: null, error: t("me.plan.cancelFailed") });
    }
    setBusy(false);
  }

  function checkAgain() {
    setRecheckBase(reads);
    void query.refetch();
  }

  const action: ReactNode =
    // A payment still processing is never bought twice.
    view.plan === "free" && pending ? null : view.plan === "free" ? (
      <View style={styles.action}>
        <Button kind="secondary" label={t("me.plan.upgrade")} busy={busy} onPress={() => void upgrade()} testID="plan-upgrade" />
        <Text role="caption" tone="onPhotoSoft" style={styles.center}>{t("me.plan.billed")}</Text>
      </View>
    ) : paidPro && !view.cancel_at_period_end ? (
      <View style={styles.renews}>
        <Text role="caption" tone="onPhotoSoft">{`${periodLine(locale, "renews", view.paid_until)} · `}</Text>
        <Pressable accessibilityRole="button" disabled={busy} onPress={() => void cancel()} hitSlop={12} testID="plan-cancel">
          <Text role="label" tone="onPhoto" style={styles.underline}>{t("me.plan.cancelPro")}</Text>
        </Pressable>
      </View>
    ) : paidPro && view.cancel_at_period_end ? (
      <View style={styles.action}>
        <Button kind="secondary" label={t("me.plan.keepPro")} busy={busy} onPress={() => void upgrade()} testID="plan-keep" />
        <Text role="caption" tone="onPhotoSoft" style={styles.center}>{periodLine(locale, "ends", view.paid_until)}</Text>
      </View>
    ) : null;

  return (
    <ScrollView style={styles.white} contentContainerStyle={styles.page}>
      <FreeBox view={view} locale={locale} />
      <OneBox view={view}>{action}</OneBox>
      <PremierBox locale={locale} />
      <View accessibilityLiveRegion="polite" style={styles.notes}>
        {error ? (
          <View style={[styles.box, styles.errorBox]}>
            <Text role="small" tone="danger">{error}</Text>
          </View>
        ) : null}
        {notice ? (
          <View style={[styles.box, styles.infoBox]}>
            <Text role="small">{notice}</Text>
            {stalled ? (
              <Pressable accessibilityRole="button" onPress={checkAgain} hitSlop={8}>
                <Text role="label" style={styles.underline}>{t("me.plan.checkAgain")}</Text>
              </Pressable>
            ) : null}
          </View>
        ) : null}
      </View>
    </ScrollView>
  );
}

/** The Premier subscriptions the guest pays; nothing while there are none
 *  (or the flag is off). A failed read draws nothing: Mesita One stays. */
function PremierBox({ locale }: { locale: string }) {
  const t = useT();
  const query = useQuery({ queryKey: ["premier-subscriptions"], queryFn: ({ signal }) => listPremierSubscriptions(signal) });
  const rows = query.data ?? [];
  if (rows.length === 0) return null;
  return (
    <View style={styles.card}>
      <Text role="label">{t("me.plan.premier.title")}</Text>
      {rows.map((r, i) => (
        <PremierRow key={r.id} row={r} locale={locale} first={i === 0} />
      ))}
    </View>
  );
}

function PremierRow({ row, locale, first }: { row: PremierSubscriptionRow; locale: string; first: boolean }) {
  const t = useT();
  const queryClient = useQueryClient();
  const flip = useMutation({
    mutationFn: () => setPremierRenewal(row.place_id, !row.renews),
    onSettled: () => void queryClient.invalidateQueries({ queryKey: ["premier-subscriptions"] }),
  });
  const date = row.period_end
    ? new Date(row.period_end).toLocaleDateString(locale === "en" ? "en-US" : locale, { month: "short", day: "numeric", year: "numeric" })
    : null;
  return (
    <View style={[styles.premierRow, !first && styles.premierDivider]}>
      <View style={styles.row}>
        <Text role="strong">{premierName(row.tier)}</Text>
        <Text role="small" tone="muted" style={styles.words} numberOfLines={1}>
          {row.place_name ?? ""}
        </Text>
      </View>
      {date ? (
        <Text role="caption" tone="muted">
          {row.status === "scheduled"
            ? t("me.plan.premier.starts", { date })
            : t(row.renews ? "me.plan.premier.renews" : "me.plan.premier.ends", { date })}
        </Text>
      ) : null}
      {row.status === "past_due" ? (
        <Text role="caption" tone="danger">
          {t("me.plan.premier.pastDue")}
        </Text>
      ) : null}
      {row.managed_by_owner ? (
        <Text role="caption" tone="muted">
          {t("me.plan.premier.managed")}
        </Text>
      ) : null}
      {/* MESITA-6482: the payer can always turn renewal off, after a claim
          too; the server says which way the toggle works (can_toggle). */}
      {row.can_toggle ? (
        row.renews ? (
          <Pressable accessibilityRole="button" disabled={flip.isPending} onPress={() => flip.mutate()} hitSlop={12} testID="premier-renewal-off">
            <Text role="label" style={styles.underline}>{t("me.plan.premier.turnOff")}</Text>
          </Pressable>
        ) : (
          <Button label={t("me.plan.premier.turnOn")} busy={flip.isPending} onPress={() => flip.mutate()} testID="premier-renewal-on" />
        )
      ) : null}
      {flip.error ? (
        <Text role="caption" tone="danger">
          {flip.error instanceof Error ? flip.error.message : String(flip.error)}
        </Text>
      ) : null}
    </View>
  );
}

// TWO PHOTO BOXES (MESITA-6959, Pato 2026-12-14: "two boxes, one saying
// Mesita Free and other Mesita One… generate images and use them as
// background"; he picked option 1 of ten). One street at blue hour: in
// colour behind Mesita One, washed grey behind Mesita Free.
const FREE_PHOTO = require("../../../../assets/plan/free.jpg");
const ONE_PHOTO = require("../../../../assets/plan/one.jpg");

/** Mesita Free: the name, Current while it is the guest's plan, its
 *  reservations a month and price, then this month's usage: "{used} of
 *  {cap} reservations used", Limit reached, the bar, the reset day. */
function FreeBox({ view, locale }: { view: GuestPlanView; locale: string }) {
  const t = useT();
  const free = view.plan === "free";
  const full = view.used >= view.cap;
  const ratio = view.cap > 0 ? Math.min(view.used / view.cap, 1) : full ? 1 : 0;
  // A Free guest at the cap: how many more Mesita One gives this month.
  const proMore = free && full ? PRO_RESERVATIONS_PER_MONTH - view.used : 0;
  return (
    <View style={[styles.photoBox, styles.freeBox]} testID="plan-free">
      <Image source={FREE_PHOTO} style={StyleSheet.absoluteFill} contentFit="cover" />
      <View style={[StyleSheet.absoluteFill, styles.wash]} />
      <View style={styles.row}>
        <Text role="cover" accessibilityRole="header">Mesita Free</Text>
        {free ? (
          <View style={styles.currentPill}>
            <Text role="meta" tone="onInk">{t("me.plan.currentMark")}</Text>
          </View>
        ) : null}
      </View>
      <Text role="small" tone="muted">{`${t("me.plan.reservationsPerMonth", { count: FREE_RESERVATIONS_PER_MONTH })} · ${moneyLabel(0, "USD")}`}</Text>
      <View style={styles.usage}>
        <View style={styles.row}>
          <Text role="label">{usedLine(view.used, view.cap)}</Text>
          {full ? (
            <View style={styles.reached}>
              <Text role="meta" tone="danger">{t("me.plan.reachedLabel")}</Text>
            </View>
          ) : null}
        </View>
        <View style={styles.track} accessible accessibilityRole="progressbar" accessibilityLabel={t("me.plan.thisMonthLabel")} accessibilityValue={{ min: 0, max: view.cap, now: Math.min(view.used, view.cap) }}>
          <View style={[styles.fillBar, { width: `${ratio * 100}%` }, full && styles.fillFull]} />
        </View>
        <Text role="caption" tone="muted">
          {t("me.plan.resets", { date: resetDay(undefined, locale) })}
          {proMore > 0 ? (
            <>
              {" · "}
              <Text role="caption" tone="mesitaOne">{t("me.plan.proMore", { count: proMore })}</Text>
            </>
          ) : null}
        </Text>
      </View>
    </View>
  );
}

/** Mesita One on the colour photo: the name, Current, the server's price a
 *  month, one line per perk, then the action the plan calls for. */
function OneBox({ view, children }: { view: GuestPlanView; children?: ReactNode }) {
  const t = useT();
  const current = view.plan === "premium";
  const perks: [string, string, boolean][] = [
    [String(PRO_RESERVATIONS_PER_MONTH), t("me.plan.reservationsPerMonthRest", { count: PRO_RESERVATIONS_PER_MONTH }), false],
    [t("me.plan.soon.prepayBig"), t("me.plan.soon.prepayRest"), true],
    [t("me.plan.soon.mcpBig"), t("me.plan.soon.mcpRest"), true],
  ];
  return (
    <View style={[styles.photoBox, styles.oneBox]} testID="plan-one">
      <Image source={ONE_PHOTO} style={StyleSheet.absoluteFill} contentFit="cover" />
      <View style={[StyleSheet.absoluteFill, styles.shade]} />
      <View style={styles.shadeLow} />
      <View style={styles.row}>
        <View style={styles.titleRow}>
          <Text role="cover" tone="onPhoto" accessibilityRole="header">Mesita One</Text>
          {current ? (
            <View style={[styles.currentPill, styles.glassPill]}>
              <Text role="meta" tone="onPhoto">{t("me.plan.currentMark")}</Text>
            </View>
          ) : null}
        </View>
        {view.price_cents > 0 ? (
          <Text role="heading" tone="onPhoto">
            {`${moneyLabel(view.price_cents, view.currency || "USD")} `}
            <Text role="caption" tone="onPhotoSoft">{t("me.plan.aMonth")}</Text>
          </Text>
        ) : null}
      </View>
      <View>
        {perks.map(([big, rest, soon]) => (
          <View key={big} style={styles.perk}>
            <Text role="small" tone="onPhoto" style={styles.words}>
              <Text role="strong" tone="onPhoto">{big}</Text>
              {` ${rest}`}
            </Text>
            {soon ? (
              <View style={styles.glassPill}>
                <Text role="meta" tone="onPhoto">{t("me.plan.soon.mark")}</Text>
              </View>
            ) : null}
          </View>
        ))}
      </View>
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  // White, as every web Me page was (MESITA-4000).
  white: { flex: 1, backgroundColor: colors.paper },
  page: { padding: space.lg, gap: space.lg },
  photoBox: { padding: 18, borderRadius: 22, overflow: "hidden", gap: space.sm },
  freeBox: { borderWidth: 1, borderColor: colors.border },
  wash: { backgroundColor: colors.photoWash },
  usage: { gap: space.sm, marginTop: space.sm },
  oneBox: { minHeight: 320, justifyContent: "flex-end", gap: space.md },
  shade: { backgroundColor: colors.photoShade },
  shadeLow: { position: "absolute", left: 0, right: 0, bottom: 0, height: "75%", backgroundColor: colors.photoShadeLow },
  perk: { flexDirection: "row", alignItems: "center", gap: space.md, minHeight: 40, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.onPhotoBorder },
  glassPill: { paddingHorizontal: space.sm, paddingVertical: 2, borderRadius: radius.full, backgroundColor: colors.onPhotoTint },
  card: { padding: space.lg, borderWidth: 1, borderColor: colors.border, borderRadius: radius["2xl"], backgroundColor: colors.paper, gap: space.sm },
  row: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: space.md },
  words: { flex: 1 },
  track: { height: 8, borderRadius: 4, backgroundColor: colors.inkTenth, overflow: "hidden" },
  fillBar: { height: 8, borderRadius: 4, backgroundColor: colors.ink },
  fillFull: { backgroundColor: colors.danger },
  titleRow: { flexDirection: "row", alignItems: "center", gap: 6 },
  currentPill: { paddingHorizontal: 6, paddingVertical: 2, borderRadius: radius.full, backgroundColor: colors.ink },
  reached: { paddingHorizontal: space.sm, paddingVertical: 2, borderRadius: radius.full, backgroundColor: colors.dangerSoft },
  action: { gap: space.sm },
  renews: { flexDirection: "row", alignItems: "center", flexWrap: "wrap" },
  center: { textAlign: "center" },
  underline: { textDecorationLine: "underline" },
  notes: { gap: space.sm },
  premierRow: { gap: 4, paddingTop: space.sm },
  premierDivider: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border, marginTop: space.sm },
  box: { borderRadius: radius.xl, padding: space.md, gap: space.xs },
  errorBox: { backgroundColor: colors.dangerSoft },
  infoBox: { backgroundColor: colors.fill },
});
