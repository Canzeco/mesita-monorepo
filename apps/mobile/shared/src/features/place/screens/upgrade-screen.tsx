import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";

import { FormScroll } from "@/components/form-scroll";
import { PageLoading } from "@/components/page-loading";
import { Icon } from "@/components/icon";
import { Spinner } from "@/components/spinner";
import { Text } from "@/components/text";
import { EdgeError } from "@/lib/edge";
import { toast } from "@/lib/toast";
import { useLocale, useT } from "@/lib/i18n/useT";
import { openCheckout, webReturnUrl } from "@/lib/web-return";
import { colors, pressedStyle, radius, space } from "@/theme";

import { openBusinessClaim } from "../business-url";
import { placeDetailKey, placeDetailQuery } from "../queries";
import {
  currentPlan,
  getBoost,
  isAlreadyUpgraded,
  packPrice,
  placeNoRefund,
  planDate,
  planOffer,
  refillOutcome,
  refusedKey,
  REFILL_POLL_MS,
  runningEnd,
  samePack,
  startRefill,
  suitePlanName,
  upgradeStart,
  type PlaceBoost,
} from "../premier";

// THE UPGRADE PAGE (MESITA-6289;
// docs/premier/upgrade-page.md). A year of Premier for the place, one Stripe Checkout payment, nothing renews. Every amount,
// date and refusal is the server's. On a press the plans are read again and
// Checkout opens only when the pack still has the amount on its button.
// Checkout comes back with ?refill=<session> (through the bounce page,
// @/lib/web-return): the page reads it every 2.5 s for up to 20 s and says
// only the server's line, then drops the session so it is never settled twice.

const boostKey = (placeId: string) => ["premier", placeId] as const;

export function UpgradeScreen({
  placeId,
  refill,
  flowId = null,
  onSettled,
}: {
  placeId: string;
  /** Checkout's return session (?refill=), from the address or the sheet. */
  refill: string | null;
  /** The upgrade flow a verified claim came back with (?flow=, MESITA-6467). */
  flowId?: string | null;
  /** The session was settled: the route drops it from its address. */
  onSettled: () => void;
}) {
  const t = useT();
  const locale = useLocale();
  const queryClient = useQueryClient();
  const place = useQuery(placeDetailQuery(placeId));
  const boost = useQuery({ queryKey: boostKey(placeId), queryFn: ({ signal }) => getBoost(placeId, null, signal) });
  const [session, setSession] = useState<string | null>(refill);
  const [shownRefill, setShownRefill] = useState(refill);
  if (shownRefill !== refill) {
    setShownRefill(refill);
    if (refill) setSession(refill);
  }
  // The session whose read failed: it stays for Try again, but is not
  // being confirmed any more.
  const [failedSession, setFailedSession] = useState<string | null>(null);
  const confirming = session !== null && failedSession !== session;
  const [starting, setStarting] = useState(false);
  const [startError, setStartError] = useState<string | null>(null);
  /** "Buy one more year" on the already-upgraded state: the plans again. */
  const [more, setMore] = useState(false);
  const settledRef = useRef(onSettled);
  useEffect(() => {
    settledRef.current = onSettled;
  }, [onSettled]);
  const tRef = useRef(t);
  useEffect(() => {
    tRef.current = t;
  }, [t]);

  // SETTLE CHECKOUT'S RETURN: read with the session until the purchase is
  // no longer open or 20 s have passed; a failed read keeps the session for
  // Try again.
  useEffect(() => {
    if (!session) return;
    let live = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const started = Date.now();
    toast(tRef.current("pay.confirmingPayment"));
    const read = () => {
      getBoost(placeId, session).then(
        (data) => {
          if (!live) return;
          const outcome = refillOutcome(data.purchase, Date.now() - started);
          if (outcome.kind === "wait") {
            timer = setTimeout(read, REFILL_POLL_MS);
            return;
          }
          queryClient.setQueryData(boostKey(placeId), data);
          void queryClient.invalidateQueries({ queryKey: placeDetailKey(placeId) });
          setSession(null);
          settledRef.current();
          if (outcome.kind === "granted" || outcome.kind === "said") toast(outcome.line);
          else if (outcome.kind === "confirming") toast(tRef.current("upgrade.stillConfirming"));
        },
        () => {
          if (!live) return;
          setFailedSession(session);
          setStartError(tRef.current("upgrade.loadFailed"));
        },
      );
    };
    read();
    return () => {
      live = false;
      if (timer) clearTimeout(timer);
    };
  }, [session, placeId, queryClient]);

  const data = boost.data ?? null;
  const canUpgrade = place.data?.can_upgrade !== false;
  const plans = data?.plans === true;

  if (place.isPending || (boost.isPending && !boost.isError)) return <PageLoading />;

  // Anyone may buy for any place, claimed or not (MESITA-6931): the server
  // answers can_upgrade true for every viewer. False only from an older
  // server: say so plainly, never that the owner manages it.
  if (!canUpgrade) {
    return <Notice title={t("upgrade.unknownTitle")} line={t("upgrade.unknownLine")} action={t("upgrade.tryAgain")} onAction={() => void Promise.all([place.refetch(), boost.refetch()])} />;
  }

  // ALREADY UPGRADED (Pato, MESITA-7144): a claimed place with Premier running
  // says so, short. One more year, where the server sells it, stays a link
  // away. A payment being confirmed, or its error, keeps the full page.
  if (data && isAlreadyUpgraded(data) && !more && !confirming && !startError) {
    const ends = currentPlan(data)?.ends_at;
    const until = ends ? `${t("upgrade.statusUntil", { plan: suitePlanName(data.level), date: planDate(ends, locale) })} ` : "";
    const sells = data.signed_in && data.packs[0]?.available === true;
    return (
      <Notice
        title={t("upgrade.alreadyTitle")}
        line={`${until}${t("upgrade.alreadyLine")}`}
        action={sells ? t("upgrade.oneMoreYear") : undefined}
        onAction={() => setMore(true)}
      />
    );
  }

  const start = async () => {
    if (starting || !data) return;
    setStarting(true);
    setStartError(null);
    try {
      const shown = data.packs[0];
      const fresh = await getBoost(placeId);
      const next = fresh.packs[0];
      if (!samePack(shown, next)) {
        queryClient.setQueryData(boostKey(placeId), fresh);
        setStartError(
          next?.available
            ? t("upgrade.priceChanged", { price: packPrice(next) })
            : t(refusedKey(next?.code)),
        );
        return;
      }
      // MESITA-6467: an Upgrade goes through the place's claim. A press with
      // no flow asks the server what comes next; nobody owns the place → the
      // claim first, carrying the flow, and back here once it is verified.
      let flow = flowId;
      if (!flow) {
        const up = await upgradeStart(placeId);
        if (up.next === "claim") {
          openBusinessClaim(placeId, up.flowId);
          return;
        }
        flow = up.flowId;
      }
      const appPath = `/place/${encodeURIComponent(placeId)}/upgrade`;
      const res = await startRefill({
        placeId,
        returnUrl: webReturnUrl(appPath),
        flowId: flow,
      });
      const end = await openCheckout(res.url, appPath);
      if (end.kind === "returned" && end.params.refill) setSession(end.params.refill);
      else void boost.refetch();
    } catch (err) {
      setStartError(err instanceof EdgeError && refusedKey(err.code) !== "upgrade.refused.other" ? t(refusedKey(err.code)) : t("upgrade.startFailed"));
    } finally {
      setStarting(false);
    }
  };

  const messages = data && !plans ? statusLines(data, t, locale) : [];
  if (data && !data.signed_in) messages.push(t("upgrade.signIn"));
  const busy = confirming || starting;

  return (
    <FormScroll contentContainerStyle={styles.page} testID="upgrade">
      <Text role="small" tone="muted">{`${t("upgrade.lead")} ${t("upgrade.anyone")}`}</Text>
      {confirming ? (
        <View style={styles.info}>
          <Spinner />
          <Text role="small">{t("pay.confirmingPayment")}</Text>
        </View>
      ) : null}
      {boost.isError ? (
        <Pressable accessibilityRole="button" onPress={() => void boost.refetch()} style={styles.error}>
          <Text role="small" tone="danger">{`${t("upgrade.loadFailed")} ${t("upgrade.tryAgain")}`}</Text>
        </Pressable>
      ) : null}
      {startError ? (
        <View style={styles.error}>
          <Text role="small" tone="danger">{startError}</Text>
        </View>
      ) : null}
      {messages.map((line) => (
        <View key={line} style={[styles.info, styles.premierInfo]}>
          <Text role="small">{line}</Text>
        </View>
      ))}
      {data ? (
        plans ? (
          <PlanRow boost={data} busy={busy} starting={starting} onStart={() => void start()} />
        ) : (
          <OldRow boost={data} busy={busy} starting={starting} onStart={() => void start()} />
        )
      ) : null}
      {data ? <OwnerBox placeId={placeId} owner={data.owner} /> : null}
    </FormScroll>
  );
}

type T = ReturnType<typeof useT>;

const perk = (t: T, rank: 0 | 1) => t(`upgrade.perk.${rank}`);

/** What lifts the place now (plans off). */
function statusLines(boost: PlaceBoost, t: T, locale: string): string[] {
  if (boost.level === 0) return [];
  const ends = runningEnd(boost.refill);
  if (!ends) return [];
  const sources = [...new Set(boost.refill.map((r) => t(`upgrade.origin.${r.source === "admin" ? "admin" : "purchase"}`)))];
  return [`${t("upgrade.statusUntil", { plan: suitePlanName(1), date: planDate(ends, locale) })} ${sources.join(". ")}.`];
}

/** A plan's face: a grey rocket for Free, the Premier gold for a plan. */
function Face({ rank }: { rank: number }) {
  return (
    <View style={[styles.face, rank > 0 && styles.facePremier]}>
      <Icon name={rank === 0 ? "rocket" : "badge-check"} size={24} strokeWidth={2} color={rank === 0 ? colors.muted : colors.ink} />
    </View>
  );
}

function BuyButton({ label, spoken, onPress, disabled, busy }: { label: string; spoken: string; onPress: () => void; disabled: boolean; busy: boolean }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={spoken}
      accessibilityState={{ disabled, busy }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [styles.buy, disabled && styles.buyOff, pressed && pressedStyle]}
    >
      {busy ? <Spinner /> : <Text role="label">{label}</Text>}
    </Pressable>
  );
}

/** The current plan, then only what the server sells next (MESITA-5747). */
function PlanRow({ boost, busy, starting, onStart }: { boost: PlaceBoost; busy: boolean; starting: boolean; onStart: () => void }) {
  const t = useT();
  const locale = useLocale();
  const current = currentPlan(boost);
  const level = boost.level;
  const offer = planOffer(boost);
  return (
    <>
      <View style={styles.card}>
        <View style={styles.row}>
          <Face rank={level} />
          <View style={styles.words}>
            <Text role="strong">{suitePlanName(level)}</Text>
            <Text role="small" tone="muted">{level === 0 ? perk(t, 0) : `${t("upgrade.yourPlan")} · ${perk(t, level)}`}</Text>
            {current ? <Text role="label">{t("upgrade.until", { date: planDate(current.ends_at, locale) })}</Text> : level === 0 ? <Text role="label">{packPrice({ price_cents: 0, currency: "usd" })}</Text> : null}
          </View>
          <View style={styles.now}>
            <Text role="label" tone="muted">{t("upgrade.now")}</Text>
          </View>
        </View>
        {offer ? <OfferRow offer={offer} signedIn={boost.signed_in} busy={busy} starting={starting} onStart={onStart} /> : null}
      </View>
      <Text role="caption" tone="muted">{`${placeNoRefund(boost.no_refund, locale)} ${t("upgrade.terms")}`}</Text>
    </>
  );
}

/** What the server sells next: Premier, or another year of it. */
function OfferRow({ offer, signedIn, busy, starting, onStart }: { offer: NonNullable<ReturnType<typeof planOffer>>; signedIn: boolean; busy: boolean; starting: boolean; onStart: () => void }) {
  const t = useT();
  const locale = useLocale();
  const { kind, pack, buyable } = offer;
  const name = suitePlanName(1);
  const price = packPrice(pack);
  const ends = pack.ends_at ? planDate(pack.ends_at, locale) : null;
  const title = kind === "renew" ? t("upgrade.anotherYear", { plan: name }) : name;
  const detail = kind === "renew" ? t("upgrade.anotherYearAfter") : `${perk(t, 1)}, ${t("upgrade.yellowTag")}`;
  const amount = !buyable ? null : kind === "new" ? t("upgrade.forOneYear", { price }) : ends ? t("upgrade.priceEnds", { price, date: ends }) : price;
  return (
    <View style={[styles.row, styles.rowRule]}>
      <Face rank={1} />
      <View style={styles.words}>
        <Text role="strong">{title}</Text>
        <Text role="small" tone="muted">{detail}</Text>
        {amount ? <Text role="label">{amount}</Text> : null}
        {buyable ? null : <Text role="small">{t(refusedKey(pack.code))}</Text>}
      </View>
      {buyable ? (
        <BuyButton label={t("upgrade.buy")} spoken={`${title}, ${amount ?? price}`} onPress={onStart} disabled={busy || !signedIn} busy={starting} />
      ) : null}
    </View>
  );
}

/** The two rows from before the plans (genesis_premier_plans off). */
function OldRow({ boost, busy, starting, onStart }: { boost: PlaceBoost; busy: boolean; starting: boolean; onStart: () => void }) {
  const t = useT();
  const pack = boost.packs[0];
  const reason = !pack ? null : !pack.available ? t(refusedKey(pack.code)) : pack.notice ? `${pack.notice}.` : null;
  return (
    <>
      <View style={styles.card}>
        <View style={styles.row}>
          <Face rank={0} />
          <View style={styles.words}>
            <Text role="strong">{suitePlanName(0)}</Text>
            <Text role="small" tone="muted">{perk(t, 0)}</Text>
            <Text role="label">{packPrice({ price_cents: 0, currency: "usd" })}</Text>
          </View>
          {boost.level === 0 ? (
            <View style={styles.now}>
              <Text role="label" tone="muted">{t("upgrade.now")}</Text>
            </View>
          ) : null}
        </View>
        <View style={[styles.row, styles.rowRule]}>
          <Face rank={1} />
          <View style={styles.words}>
            <Text role="strong">{suitePlanName(1)}</Text>
            <Text role="small" tone="muted">{`${perk(t, 1)}, ${t("upgrade.yellowTag")}`}</Text>
            {pack ? <Text role="label">{t("upgrade.forOneYear", { price: packPrice(pack) })}</Text> : null}
            {reason ? <Text role="small">{reason}</Text> : null}
          </View>
          <BuyButton
            label={t("upgrade.buy")}
            spoken={pack ? t("upgrade.buyLabel", { plan: suitePlanName(1), perk: perk(t, 1), price: packPrice(pack) }) : t("upgrade.buy")}
            onPress={onStart}
            disabled={busy || !pack?.available || !boost.signed_in}
            busy={starting}
          />
        </View>
      </View>
      <Text role="caption" tone="muted">{t("upgrade.yearTerms")}</Text>
    </>
  );
}

/** Who runs the place, small, under the terms: the claim door, where a wrong owner is reported too (MESITA-7221). */
function OwnerBox({ placeId, owner }: { placeId: string; owner: PlaceBoost["owner"] }) {
  const t = useT();
  const other = owner === "other";
  const title = other ? t("upgrade.ownerBox.otherTitle") : owner === "you" ? t("upgrade.ownerBox.youTitle") : t("upgrade.ownerBox.noneTitle");
  const line = other ? t("upgrade.ownerBox.otherLine") : owner === "you" ? t("upgrade.ownerBox.youLine") : t("upgrade.ownerBox.noneLine");
  const body = (
    <>
      <View style={styles.words}>
        <Text role="caption">{title}</Text>
        <Text role="caption" tone="muted">{line}</Text>
      </View>
      <Icon name="chevron-right" size={16} color={colors.muted} />
    </>
  );
  return (
    <Pressable
      accessibilityRole="link"
      onPress={() => openBusinessClaim(placeId)}
      style={({ pressed }) => [styles.card, styles.owner, pressed && pressedStyle]}
    >
      {body}
    </Pressable>
  );
}

function Notice({ title, line, action, onAction }: { title: string; line: string; action?: string; onAction?: () => void }) {
  return (
    <View style={styles.notice}>
      <View style={styles.face}>
        <Icon name="badge-check" size={28} strokeWidth={2} />
      </View>
      <Text role="heading" style={styles.center}>{title}</Text>
      <Text role="small" tone="muted" style={styles.center}>{line}</Text>
      {action && onAction ? (
        <Pressable accessibilityRole="button" onPress={onAction} style={styles.link}>
          <Text role="label" style={styles.underline}>{action}</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  page: { padding: space.lg, gap: space.md, backgroundColor: colors.paper, flexGrow: 1 },
  card: { borderWidth: 1, borderColor: colors.border, borderRadius: radius.xl, backgroundColor: colors.paper, overflow: "hidden" },
  row: { flexDirection: "row", alignItems: "center", gap: space.md, padding: space.md },
  rowRule: { borderTopWidth: 1, borderTopColor: colors.border },
  words: { flex: 1, minWidth: 0, gap: 2 },
  face: { width: 56, height: 56, borderRadius: radius.lg, alignItems: "center", justifyContent: "center", backgroundColor: colors.fill },
  facePremier: { backgroundColor: colors.premierGold },
  now: { width: 76, height: 44, borderRadius: radius.lg, alignItems: "center", justifyContent: "center", backgroundColor: colors.fill },
  buy: { width: 76, height: 44, borderRadius: radius.lg, alignItems: "center", justifyContent: "center", backgroundColor: colors.premierGold },
  buyOff: { backgroundColor: colors.fill },
  info: { flexDirection: "row", alignItems: "center", gap: space.sm, padding: space.md, borderRadius: radius.lg, backgroundColor: colors.fill },
  premierInfo: { backgroundColor: colors.premierGold },
  error: { padding: space.md, borderRadius: radius.lg, backgroundColor: colors.dangerSoft },
  owner: { flexDirection: "row", alignItems: "center", gap: space.md, paddingHorizontal: space.md, paddingVertical: space.md },
  notice: { flex: 1, alignItems: "center", justifyContent: "center", gap: space.sm, padding: space.xl, backgroundColor: colors.paper },
  center: { textAlign: "center" },
  link: { minHeight: 44, justifyContent: "center" },
  underline: { textDecorationLine: "underline" },
});
