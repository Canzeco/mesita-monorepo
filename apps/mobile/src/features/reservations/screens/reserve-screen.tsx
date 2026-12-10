import { Image } from "expo-image";
import { useNavigation } from "expo-router";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Alert, Pressable, ScrollView, StyleSheet, TextInput, type TextInputProps, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useQuery, useQueryClient } from "@tanstack/react-query";

import { Button } from "@/components/button";
import { StatusBox } from "@/components/status-box";
import { Text } from "@/components/text";
import { Icon } from "@/components/icon";
import { useGate, useMyProfile } from "@/features/auth";
import { getPlaceDetail, mergeMoney, usePlaceMoney } from "@/features/place";
import { pad, placeInstantIso, slotMinutes } from "@/generated/shared/lib/place-time";
import { EdgeError } from "@/lib/edge";
import { useLocale, useT } from "@/lib/i18n/useT";
import { trackEvent } from "@/lib/track";
import { openCheckout, webReturnUrl } from "@/lib/web-return";
import { colors, maxFontSizeMultiplier, pressedStyle, radius, space, type } from "@/theme";

import {
  ALREADY_RESERVED_CODE,
  ALREADY_RESERVED_MESSAGE,
  callbackNumber,
  createReservation,
  getPlan,
  RESERVATION_LIMIT_CODE,
  RESERVATION_LIMIT_MESSAGE,
  DAILY_LIMIT_LATER_MESSAGE,
  DAILY_LIMIT_MESSAGE,
  dailyLimitRefusal,
  type Reservation,
  type ReserveNotify,
  type ReserveWindow,
} from "../api";
import { MAX_PARTY } from "../party";
import { MesitaOneCard, UpgradeAction } from "../components/mesita-one-card";
import { reservationNote } from "../notes";
import { startPlan } from "../plan";
import { blocked, capApplies, left, offerPro, resetDay, returnOutcome } from "../reserve-plan";
import { buildDateOptions, openSlots, parseHoursTable, resolveSlot, WEEK_HEAD } from "../slots";
import { prepayNudge } from "../prepay-nudge";
import { usePlaceTables } from "../queries";
import { isLive, reservationStatus } from "../status";
import { whenLine } from "../when";
import type { GuestPlanView } from "../reserve-plan";

// THE STEP WIZARD (the web's ReservationForm/ReserveStepNav, reservation-pickers.tsx
// STEP_META): one step a screen — When (date, time, how flexible), People
// (party + note), Details (name, how we tell you, Reserve). MESITA-5383
// ports the web's other three pieces:
//   table  a live reservation already exists here (MESITA-3640): the only
//          step shown, with no way through it but Change it or Cancel it.
//   test   the server's test_call flag (MESITA-5000): an extra last step,
//          warning Mesita calls the guest's own number instead of the
//          place's.
//   pro    the web's hidden Mesita One step (MESITA-4393, MESITA-6289): a
//          Free guest with none left gets "Get more reservations", which
//          shows the Mesita One card in place of the step's body. Upgrade
//          opens Stripe Checkout in an auth sheet; the screen stays mounted
//          under it, so the half-made booking (route params and this
//          screen's state) is still here when it comes back with
//          ?plan=cs_…, read through returnOutcome: paid, pending, failed or
//          check failed (Try again).
const STEPS = ["when", "party", "you"] as const;
type Step = "table" | (typeof STEPS)[number] | "test";
// Plain names that match the boxes on screen (the web's MESITA-5311 D7), as
// catalog keys read in the guest's language and spoken in it (MESITA-5954).
const STEP_LABEL: Record<Step, string> = {
  table: "bookings.reserve.step.table",
  when: "bookings.reserve.step.when",
  party: "bookings.reserve.step.party",
  you: "bookings.reserve.step.you",
  test: "bookings.reserve.step.test",
};

type Draft = {
  placeId: string;
  requestId: string;
  date: string;
  time: string;
  party: string;
  notes: string;
  firstName: string;
  lastName: string;
};

/** THE HEADER (the web's ReserveStepNav, MESITA-4671 D1): Back, the place's
 *  round photo and name, then the step's thin progress bars and "When · 1
 *  of 3" — drawn by Mesita, never the system's header (MESITA-5102). */
function ReserveNav({
  steps,
  at,
  placeName,
  placePhoto,
  onBack,
  aside,
}: {
  steps: readonly Step[];
  at: number;
  placeName: string;
  placePhoto: string | null | undefined;
  onBack: () => void;
  /** The reservations-left pill (the web's ReserveStepNav aside). */
  aside?: ReactNode;
}) {
  const insets = useSafeAreaInsets();
  const t = useT();
  const step = steps[at];
  return (
    <View style={[styles.nav, { paddingTop: insets.top + space.sm }]}>
      <View style={styles.navTop}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={at > 0 ? t("bookings.reserve.backTo", { step: t(STEP_LABEL[steps[at - 1]]) }) : "Back"}
          onPress={onBack}
          style={({ pressed }) => [styles.navBack, pressed && pressedStyle]}
        >
          <Icon name="chevron-left" size={22} strokeWidth={2.25} />
        </Pressable>
        {placePhoto ? <Image source={placePhoto} style={styles.navPhoto} contentFit="cover" /> : <View style={styles.navPhoto} />}
        <Text role="heading" numberOfLines={1} style={styles.navTitle}>{placeName}</Text>
        {aside}
      </View>
      <View style={styles.navSteps}>
        <View style={styles.navBars} accessible accessibilityRole="progressbar" accessibilityLabel={t("pay.strip.stepOf", { n: at + 1, count: String(steps.length), name: t(STEP_LABEL[step]) })}>
          {steps.map((s, i) => (
            <View key={s} style={[styles.navBar, i <= at && styles.navBarOn]} />
          ))}
        </View>
        <Text role="body" numberOfLines={1}>
          <Text role="strong">{t(STEP_LABEL[step])}</Text>
          <Text role="body" tone="muted">{` · ${t("bookings.reserve.stepCount", { n: at + 1, count: String(steps.length) })}`}</Text>
        </Text>
      </View>
    </View>
  );
}

/** One modal. The draft lives in the route, so signing in does not wipe it. */
export function ReserveScreen({
  draft,
  onChange,
  onSignIn,
  onBooked,
  onReschedule,
  onOpenReservation,
  onSeePlan,
  onOpenOffers,
  planSession = null,
}: {
  draft: Draft;
  onChange: (next: Draft) => void;
  onSignIn: () => void;
  onBooked: (id: string) => void;
  /** The duplicate-table guard's "Change it" (MESITA-3640/5383): the
   *  existing reservation's own reschedule screen, not this form. */
  onReschedule: (id: string) => void;
  /** "Cancel it": the existing reservation's own page, where it is
   *  cancelled — this form never cancels directly. */
  onOpenReservation: (id: string) => void;
  /** "See your plan" when the server itself refuses the booking after
   *  this screen's own cap check already passed: the Plan screen, status
   *  only. */
  onSeePlan: () => void;
  /** The done screen's Prepay block (MESITA-6379): the place's Offers page. */
  onOpenOffers: () => void;
  /** Checkout's return id when the screen opens from the return link
   *  (`/reserve/<id>?plan=cs_…`); a sheet that comes back hands it over itself. */
  planSession?: string | null;
}) {
  const t = useT();
  const locale = useLocale();
  const member = useGate().member;
  const profile = useMyProfile().data;
  const navigation = useNavigation();
  const queryClient = useQueryClient();
  const [stepAt, setStepAt] = useState(0);
  const [busy, setBusy] = useState(false);
  // A catalog key (MESITA-5833), read on screen, so a language switch rereads it.
  const [error, setError] = useState<string | null>(null);
  // The daily limit's "book again from" (MESITA-6618), shown in `error`'s sentence.
  const [retryAt, setRetryAt] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  // THE DONE SCREEN (MESITA-5384, the web's ReservationForm `done` block):
  // the table the request made, for "View reservation"; `null` only while
  // `done` is false.
  const [doneId, setDoneId] = useState<string | null>(null);
  // What the done screen says is left: the count before this booking, less
  // the one it just used (the web's doneLeft). `null` when the cap does not
  // apply to this guest.
  const [doneLeft, setDoneLeft] = useState<{ left: number; cap: number } | null>(null);
  // The booked table's instant and when it was booked, for the Prepay
  // block's two sentences (MESITA-6379).
  const [doneAt, setDoneAt] = useState<{ table: number; booked: number } | null>(null);
  const insets = useSafeAreaInsets();
  const [onConfirm, setOnConfirm] = useState<ReserveNotify>("app");
  const [onReject, setOnReject] = useState<ReserveNotify>("app");
  const [windowMinutes, setWindowMinutes] = useState<ReserveWindow>(30);
  // CALL ME BACK AT (MESITA-5295, ported by MESITA-6292): the profile's
  // number, editable for this request only. Empty = no call to the guest;
  // both answers come in the app. Kept on this screen, never in the route.
  const [phone, setPhone] = useState("");
  const phoneSeeded = useRef(false);
  const [now] = useState(() => Date.now());
  const place = useQuery({
    queryKey: ["place-detail", draft.placeId],
    queryFn: ({ signal }) => getPlaceDetail(draft.placeId, signal),
    enabled: draft.placeId.length > 0,
  });
  // The same money read as the place screen's Offers tile (MESITA-6379).
  const moneyRead = usePlaceMoney(draft.placeId);
  // THE DUPLICATE-TABLE GUARD (MESITA-3640/5383): the guest's own live
  // tickets, the same list Bookings reads, so one table never races another
  // screen's own write of it.
  // "YOUR TABLES HERE" (the web's ReservePageBody): the guest's upcoming
  // tables at this place, read again every 10 s while one waits on the place.
  const tables = usePlaceTables(draft.placeId);
  const mine = tables.rows;
  // The guest's tables are still being read (the web's `checking`,
  // MESITA-6292): Next and Reserve wait with "Checking your reservations…".
  const checking = tables.loading;
  const existing = useMemo(() => mine.find((r) => isLive(r, now)) ?? null, [mine, now]);
  const awaitingChoice = existing !== null;
  // THE RESERVATION CAP (MESITA-4393/5383): fails open while the plan is
  // still loading, an old Edge Function left the flags out, or a live table
  // is already blocking this submit for another reason.
  // THE MESITA ONE STEP: `proOpen` is the web's ?pro=1 marker, `session`
  // Checkout's return id, read with the plan until it says paid or failed.
  const [proOpen, setProOpen] = useState(planSession !== null);
  const [session, setSession] = useState<string | null>(planSession);
  const [proBusy, setProBusy] = useState(false);
  const [proError, setProError] = useState<string | null>(null);
  const plan = useQuery({
    queryKey: ["guest-plan", session],
    queryFn: ({ signal }) => getPlan({ light: true, sessionId: session, signal }),
    enabled: member,
  });
  const planView = plan.data ?? null;
  const capApplied = capApplies({ view: planView, checking: checking || (member && plan.isPending), hasLiveTable: awaitingChoice });
  const isBlocked = capApplied && blocked(planView);
  const offer = capApplied && offerPro(planView);
  const outcome = plan.isPending
    ? { kind: "none" as const }
    : returnOutcome({ hasProMarker: proOpen, sessionId: session, view: planView, readFailed: plan.isError });
  const proPending = outcome.kind === "pending";
  const proCheckFailed = outcome.kind === "check_failed";
  const proPaid = outcome.kind === "paid";
  const showPro = proOpen && !awaitingChoice && (outcome.kind === "offer" || outcome.kind === "failed" || proPending || proCheckFailed);
  // THE TEST-CALL STEP (MESITA-5000/5383): only a brand-new booking, and
  // only while the server's testing switch points this guest's calls at
  // their own number instead of the place's.
  const testCall = !awaitingChoice && planView?.test_call === true;
  const hours = useMemo(() => parseHoursTable(place.data?.hours_table), [place.data]);
  const tz = place.data?.timezone;
  const options = useMemo(() => buildDateOptions(hours, tz), [hours, tz]);
  const party = Number(draft.party) || 2;
  // ONE GRID (MESITA-5378, the web's: "don't separate hours in lunch and
  // dinner"), in clock order.
  const times = openSlots(draft.date, hours, tz);
  // The date and time this screen filled in by itself (MESITA-5989): closing
  // an untouched wizard asks nothing, only a guest's own change does.
  const seeded = useRef<{ date: string; time: string } | null>(null);

  const steps: readonly Step[] = awaitingChoice ? (["table"] as const) : testCall ? (["when", "party", "you", "test"] as const) : STEPS;
  const at = awaitingChoice ? 0 : Math.min(stepAt, steps.length - 1);
  const step = steps[at];
  const last = at === steps.length - 1;

  useEffect(() => {
    if (profile && !draft.firstName && profile.firstName) onChange({ ...draft, firstName: profile.firstName, lastName: profile.lastName ?? "" });
  }, [profile, draft, onChange]);

  // The profile's number seeds the field once; a typed one wins.
  useEffect(() => {
    if (!profile || phoneSeeded.current) return;
    phoneSeeded.current = true;
    setPhone((typed) => typed || (profile.phone ?? "").trim());
  }, [profile]);

  // MESITA-6292: the web's reserve funnel events (consumer-event-track's
  // allowlist): Details seen, and the Mesita One step shown.
  useEffect(() => {
    if (showPro || step !== "you") return;
    trackEvent("reserve_you_view", { blocked: isBlocked });
  }, [showPro, isBlocked, step]);
  useEffect(() => {
    if (showPro) trackEvent("reserve_pro_shown");
  }, [showPro]);

  useEffect(() => {
    if (place.isPending) return;
    const date = options.some((day) => day.iso === draft.date && !day.disabled)
      ? draft.date
      : (options.find((day) => !day.disabled)?.iso ?? "");
    const time = resolveSlot(date, draft.time || null, hours, tz) ?? "";
    if (seeded.current === null) seeded.current = { date, time };
    if (date === draft.date && time === draft.time) return;
    onChange({ ...draft, date, time });
  }, [place.isPending, options, hours, tz, draft, onChange]);

  useEffect(() => {
    const sub = navigation.addListener("beforeRemove" as never, ((event: { preventDefault: () => void; data?: { action?: object } }) => {
      const seed = seeded.current;
      const dirty =
        draft.notes.length > 0 ||
        draft.party !== "2" ||
        draft.date !== (seed?.date ?? "") ||
        draft.time !== (seed?.time ?? "");
      if (!dirty || done || !event.data?.action) return;
      event.preventDefault();
      Alert.alert(t("bookings.reserve.discardTitle"), undefined, [
        { text: "Keep editing", style: "cancel" },
        { text: "Discard", style: "destructive", onPress: () => navigation.dispatch(event.data!.action as never) },
      ]);
    }) as never);
    return () => sub();
  }, [draft, done, navigation, t]);

  const set = (patch: Partial<Draft>) => onChange({ ...draft, ...patch });
  const send = async () => {
    if (!member) {
      onSignIn();
      return;
    }
    if (awaitingChoice || checking) return;
    const party = Number(draft.party);
    if (!draft.date || !draft.time || !Number.isInteger(party) || party < 1 || party > MAX_PARTY) {
      setError("bookings.reserve.needWhen");
      return;
    }
    if (!draft.firstName.trim() || !draft.lastName.trim()) {
      setError("bookings.reserve.needName");
      return;
    }
    const callbackPhone = callbackNumber(phone);
    if (callbackPhone === null) {
      setError("bookings.reserve.phoneFormat");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const reservedAt = placeInstantIso(draft.date, draft.time, tz);
      const id = await createReservation({
        placeId: draft.placeId,
        reservedAt,
        partySize: party,
        notes: draft.notes,
        firstName: draft.firstName,
        lastName: draft.lastName,
        requestId: draft.requestId,
        // No number, no call to the guest: both answers in the app.
        onConfirm: callbackPhone ? onConfirm : "app",
        onReject: callbackPhone ? onReject : "app",
        windowMinutes,
        callbackPhone,
      });
      setDoneId(id);
      setDoneAt({ table: Date.parse(reservedAt), booked: Date.now() });
      setDoneLeft(capApplied && planView ? { left: Math.max(left(planView) - 1, 0), cap: planView.cap } : null);
      setDone(true);
      setBusy(false);
      await queryClient.invalidateQueries({ queryKey: ["reservations"] });
    } catch (err) {
      setBusy(false);
      // The server's own last word (MESITA-3640/4393): this screen's own
      // checks above already try to catch both first, but the guest's
      // tables and plan can both move between a stale read and the submit.
      if (err instanceof EdgeError && err.code === ALREADY_RESERVED_CODE) {
        setError(ALREADY_RESERVED_MESSAGE);
        await queryClient.invalidateQueries({ queryKey: ["reservations"] });
        return;
      }
      // The daily limit shares the cap's code (MESITA-6618): it says today,
      // not this month, and no plan gets past it.
      const daily = err instanceof EdgeError ? dailyLimitRefusal(err.code, err.body) : null;
      if (daily) {
        setRetryAt(daily.retryAt);
        setError(daily.retryAt ? DAILY_LIMIT_MESSAGE : DAILY_LIMIT_LATER_MESSAGE);
        return;
      }
      if (err instanceof EdgeError && err.code === RESERVATION_LIMIT_CODE) {
        // A stale count: read again, and offer Mesita One when it would help.
        const fresh = await plan.refetch();
        if (offerPro(fresh.data ?? null)) {
          setProOpen(true);
          return;
        }
        setError(RESERVATION_LIMIT_MESSAGE);
        return;
      }
      setError("bookings.reserve.requestFailed");
    }
  };

  const day = options.find((option) => option.iso === draft.date);
  const dayLabel = day ? (day.weekday === "Today" ? "Today" : `${day.weekday} ${day.day}`) : "";
  // The party in the guest's language (MESITA-5954): "2 personas".
  const partyWords = t("bookings.reserve.party", { count: party });
  const whenLabel = `${dayLabel ? `${dayLabel} ` : ""}${draft.time || "—"} · ${partyWords}`;
  const nextBlocked = step === "when" && (checking || !draft.time);
  const next = () => {
    if (!nextBlocked) setStepAt(at + 1);
  };
  const back = () => {
    if (showPro) setProOpen(false);
    else if (at > 0) setStepAt(at - 1);
    else navigation.goBack();
  };
  // Upgrade: Checkout comes back to this screen, the sheet hands the id over.
  const upgrade = async () => {
    if (proBusy) return;
    setProBusy(true);
    setProError(null);
    const path = `/reserve/${draft.placeId}`;
    const res = await startPlan(webReturnUrl(path));
    if (res.kind === "checkout") {
      const end = await openCheckout(res.url, path);
      setProBusy(false);
      const id = end.kind === "returned" ? end.params.plan : undefined;
      if (id) setSession(id);
      else void plan.refetch();
      return;
    }
    setProBusy(false);
    if (res.kind === "error") {
      setProError(res.key);
      return;
    }
    // Resumed, or already on Mesita One: nothing to pay; read again, go back.
    await plan.refetch();
    setProOpen(false);
  };
  // "Next" is the button's word and stays English; what it carries reads in
  // the guest's language.
  const nextLabel = checking
    ? t("bookings.reserve.checkingReservations")
    : !draft.time
      ? t("bookings.reserve.noTimesLeft")
      : `Next · ${whenLabel}`;
  // The call is the product (the web's promisesACall, MESITA-4474/4671 D4):
  // said once, above the button that sends the request; not on the Mesita
  // One step, Your table, the test step, or in a month already full.
  const promisesACall = !showPro && last && step !== "table" && step !== "test" && !(!busy && (offer || isBlocked));
  // THE RESERVATIONS-LEFT PILL (the web's ReserveLeftPill, MESITA-4671 D3):
  // only once the count is read and the cap applies. At none, a tap opens
  // the Mesita One step when it would help; else it says when more come.
  const leftPill = capApplied && planView ? (
    <LeftPill
      left={left(planView)}
      cap={planView.cap}
      resetsOn={resetDay(undefined, locale)}
      onNoneLeft={offer && !showPro ? () => setProOpen(true) : undefined}
    />
  ) : null;

  // THE DONE SCREEN (MESITA-5384, the web's ReservationForm `done` block,
  // in the deleted web guest app, MESITA-6289): Place/When/People,
  // then the same "Mesita calls…" status line, before View reservation
  // (the table's own page, replacing this wizard so Back never returns to
  // the form) or Done (the web's onDone: back to wherever this flow opened
  // from).
  if (done) {
    const placeName = place.data?.name ?? "";
    // The place is closed (the web's parked note, MESITA-3626): the re-read
    // row waits until it opens, so the line says when Mesita calls.
    const doneRow = mine.find((r) => r.id === doneId);
    const parked = doneRow?.attemptsState === "scheduled" ? reservationNote(doneRow, tables.query.dataUpdatedAt) : null;
    const photo = place.data?.photos?.[0] ?? null;
    // PREPAY NOW (MESITA-6379): the bonus lands after the bonus wait, so a
    // table far enough away gets it on arrival; a sooner one on the next visit.
    const nudge = prepayNudge(mergeMoney(place.data?.money, moneyRead).money, doneAt?.table ?? null, doneAt?.booked ?? 0);
    const rows: { label: string; value: ReactNode }[] = [
      {
        label: t("bookings.reserve.donePlace"),
        value: (
          <View style={styles.doneRow}>
            {photo ? <Image source={photo} style={styles.donePhoto} contentFit="cover" /> : <View style={styles.donePhoto} />}
            <Text role="strong" numberOfLines={1} style={styles.doneRowValue}>{placeName}</Text>
          </View>
        ),
      },
      { label: t("bookings.reserve.doneWhen"), value: `${dayLabel ? `${dayLabel} ` : ""}${draft.time || "—"}` },
      { label: t("bookings.reserve.donePeople"), value: partyWords },
    ];
    return (
      <View style={styles.screen}>
        <ScrollView contentContainerStyle={[styles.page, { paddingTop: insets.top + space.xl }]} testID="reserve-done">
          <Text role="heading">{t("bookings.reserve.doneRequested")}</Text>
          <View style={styles.doneCard}>
            {rows.map((row, i) => (
              <View key={row.label} style={[styles.doneLine, i > 0 && styles.doneLineBorder]}>
                <Text role="body" tone="muted">{row.label}</Text>
                {typeof row.value === "string" ? <Text role="strong">{row.value}</Text> : row.value}
              </View>
            ))}
            <View style={[styles.doneLine, styles.doneLineBorder, styles.doneStatus]}>
              <View style={styles.doneDot} />
              <Text role="strong" style={styles.doneStatusText}>
                {parked
                  ? t(parked.key, parked.values ?? {})
                  : planView?.test_call === true
                    ? t("bookings.reserve.callsTest", { place: placeName })
                    : t("bookings.reserve.callsPlace", { place: placeName })}
              </Text>
            </View>
          </View>
          <Text role="body" tone="muted">
            {t("bookings.reserve.willUpdate")}
            {doneLeft ? ` ${t("bookings.reserve.leftThisMonth", { left: doneLeft.left, cap: doneLeft.cap })}` : ""}
          </Text>
          {nudge ? (
            <View style={styles.prepayCard} testID="reserve-done-prepay">
              <Text role="strong">
                {t(nudge.beforeTable ? "bookings.reserve.prepayBefore" : "bookings.reserve.prepayNextVisit", { pct: nudge.pct })}
              </Text>
              <Button label="Offers" kind="secondary" onPress={onOpenOffers} />
            </View>
          ) : null}
        </ScrollView>
        <View style={styles.footer}>
          {doneId ? <PressableButton label="View reservation" onPress={() => onBooked(doneId)} /> : null}
          <Button label="Done" kind="secondary" onPress={() => navigation.goBack()} />
        </View>
      </View>
    );
  }

  return (
    <View style={styles.screen}>
      <ReserveNav steps={steps} at={at} placeName={place.data?.name ?? ""} placePhoto={place.data?.photos?.[0] ?? null} onBack={back} aside={leftPill} />
      <ScrollView contentContainerStyle={styles.page} testID="reserve">
        {mine.length > 0 && !showPro ? <YoursHere rows={mine} now={now} onOpen={onOpenReservation} /> : null}
        {showPro && planView ? (
          <ProStep
            view={planView}
            locale={locale}
            busy={proBusy}
            pending={proPending}
            checkFailed={proCheckFailed}
            retrying={plan.isFetching}
            onUpgrade={() => {
              trackEvent("reserve_upgrade_tap");
              void upgrade();
            }}
            onRetry={() => void plan.refetch()}
            onNotNow={() => {
              setProOpen(false);
              setSession(null);
            }}
          />
        ) : step === "table" && existing ? (
          // THE DUPLICATE-TABLE GUARD'S ONLY STEP (MESITA-3640/5383, the
          // web's DuplicateBanner): one live table per place, so this form
          // never offers a second one — Change it or cancel it instead.
          <View style={styles.duplicate}>
            <View style={styles.duplicateIcon}>
              <Icon name="calendar-clock" size={24} color={colors.ink} />
            </View>
            <Text role="heading">{t("bookings.reserve.duplicateTitle")}</Text>
            <Text role="body" tone="muted">{t("bookings.reserve.duplicateLine")}</Text>
          </View>
        ) : (
          <>
            {step === "when" && proPaid ? (
              <View style={styles.oneBanner}>
                <Text role="strong" tone="statusGreenInk">{t("bookings.reserve.onMesitaOne")}</Text>
              </View>
            ) : null}
            {step === "when" && (
          <>
            {/* A MONTH CALENDAR (MESITA-5378, the web's: Pato, 2026-12-01, "A · Month"):
                every bookable day under a Monday to Sunday head line, each in its
                weekday's column. Today wears a dot; the first of the next month
                says its month. One week and a "More dates" button before. */}
            <View style={styles.heading}>
              <Text role="label">{t("bookings.reserve.date")}</Text>
              <Text role="body" tone="muted">{options[0]?.monthYear ?? ""}</Text>
            </View>
            <View style={styles.days} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
              {WEEK_HEAD.map((d) => (
                <View key={d} style={styles.cell}>
                  <Text role="body" tone="muted" style={styles.weekday}>{d}</Text>
                </View>
              ))}
            </View>
            <View style={styles.days}>
              {Array.from({ length: options[0]?.column ?? 0 }, (_, i) => <View key={`blank-${i}`} style={styles.cell} />)}
              {options.map((dayOpt, index) => {
                const on = draft.date === dayOpt.iso;
                const month = index > 0 && dayOpt.day === 1 ? dayOpt.month : null;
                return (
                  <View key={dayOpt.iso} style={styles.cell}>
                    <Pressable
                      accessibilityRole="radio"
                      accessibilityState={{ selected: on, disabled: dayOpt.disabled }}
                      accessibilityLabel={`${dayOpt.weekday} ${dayOpt.day} ${dayOpt.month}${dayOpt.disabled ? ", no times" : ""}`}
                      disabled={dayOpt.disabled}
                      onPress={() => set({ date: dayOpt.iso, time: resolveSlot(dayOpt.iso, draft.time || null, hours, tz) ?? "" })}
                      style={[styles.day, on && styles.dayOn, dayOpt.disabled && styles.dayDead]}
                    >
                      {month ? <Text role="caption" tone={on ? "onInk" : "muted"}>{month}</Text> : null}
                      <Text role="strong" tone={on ? "onInk" : "ink"}>{String(dayOpt.day)}</Text>
                      {index === 0 ? <View style={[styles.today, on && styles.todayOn]} /> : null}
                    </Pressable>
                  </View>
                );
              })}
            </View>
            <Text role="label">{t("bookings.reserve.time")}</Text>
            {times.length === 0 ? (
              <Text role="body" tone="muted">{t("bookings.reserve.noTimes")}</Text>
            ) : (
              <View style={styles.pills}>
                {times.map((slot) => {
                  const on = draft.time === slot.time;
                  return (
                    <Pressable
                      key={slot.time}
                      accessibilityRole="radio"
                      accessibilityState={{ selected: on }}
                      onPress={() => set({ time: slot.time })}
                      style={[styles.pill, on && styles.dayOn]}
                    >
                      <Text role="label" tone={on ? "onInk" : "ink"}>{slot.time}</Text>
                    </Pressable>
                  );
                })}
              </View>
            )}
            {times.length > 0 ? <WindowPicker time={draft.time} value={windowMinutes} onChange={setWindowMinutes} /> : null}
          </>
        )}

        {step === "party" && (
          <>
            <View style={styles.heading}>
              <Text role="label">{t("bookings.reserve.people")}</Text>
              <View style={styles.stepper}>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Fewer people"
                  disabled={party <= 1}
                  onPress={() => set({ party: String(Math.max(1, party - 1)) })}
                  style={styles.step}
                >
                  <Text role="strong">−</Text>
                </Pressable>
                <Text role="strong">{String(party)}</Text>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="More people"
                  disabled={party >= MAX_PARTY}
                  onPress={() => set({ party: String(Math.min(MAX_PARTY, party + 1)) })}
                  style={styles.step}
                >
                  <Text role="strong">+</Text>
                </Pressable>
              </View>
            </View>
            <Field label={t("bookings.reserve.note")} value={draft.notes} placeholder={t("bookings.reserve.notesPlaceholder")} onChangeText={(notes) => set({ notes })} />
          </>
        )}

        {step === "you" && (
          <>
            <Field label={t("bookings.reserve.firstName")} value={draft.firstName} placeholder={t("bookings.reserve.firstName")} onChangeText={(firstName) => set({ firstName })} />
            <Field label={t("bookings.reserve.lastName")} value={draft.lastName} placeholder={t("bookings.reserve.lastName")} onChangeText={(lastName) => set({ lastName })} />
            {/* CALL ME BACK AT (MESITA-5295): the profile's number, editable
                for this request. Empty sends it with no call to the guest. */}
            <Field
              label={t("bookings.reserve.callMeBack")}
              value={phone}
              placeholder="+52 81 1234 5678"
              onChangeText={setPhone}
              keyboardType="phone-pad"
              autoComplete="tel"
              textContentType="telephoneNumber"
              maxLength={24}
            />
            {!phone.trim() ? <Text role="body" tone="muted">{t("bookings.reserve.phoneHint")}</Text> : null}
            {/* How we tell you only with a number to call (the web's 716-723). */}
            {phone.trim() ? (
              <>
                <Text role="label">{t("bookings.reserve.howTell")}</Text>
                <NotifyRow label={t("bookings.reserve.tellConfirmed")} value={onConfirm} onChange={setOnConfirm} />
                <NotifyRow label={t("bookings.reserve.tellNotPossible")} value={onReject} onChange={setOnReject} />
              </>
            ) : null}
          </>
        )}

        {step === "test" && (
          // THE TEST-CALL STEP (MESITA-5000/5383, the web's amber panel):
          // only while the server's testing switch is on for this guest.
          <View style={styles.testPanel}>
            <Icon name="triangle-alert" size={20} color={colors.testBannerInk} strokeWidth={2} />
            <Text role="strong" tone="testBannerInk">{t("bookings.reserve.testTitle")}</Text>
            <Text role="body" tone="testBannerInk">
              {t("bookings.reserve.testLine", { place: place.data?.name ?? t("bookings.reserve.thePlace") })}
            </Text>
            <Text role="body" tone="testBannerInk">{t("bookings.reserve.testWaiter")}</Text>
          </View>
        )}
          </>
        )}
      </ScrollView>

      {/* The step's one button, pinned (the web's Pay-style footer). */}
      {showPro ? (
        (proError || outcome.kind === "failed" || proCheckFailed) ? (
          <View style={styles.footer}>
            <Text role="small" tone="danger" style={styles.footerError}>
              {t(proError ?? (outcome.kind === "failed" ? "bookings.reserve.paymentFailed" : "bookings.reserve.paymentCheckFailed"))}
            </Text>
          </View>
        ) : null
      ) : step === "table" && existing ? (
        <View style={styles.footer}>
          <Button label="Change it" onPress={() => onReschedule(existing.id)} />
          <Button label="Cancel it" kind="secondary" onPress={() => onOpenReservation(existing.id)} />
        </View>
      ) : (
        <View style={styles.footer}>
          {proPaid && last ? <Text role="strong" tone="good" style={styles.footerError}>{t("bookings.reserve.onMesitaOne")}</Text> : null}
          {error && last ? (
            <Text role="small" tone="danger" style={styles.footerError}>
              {error === DAILY_LIMIT_MESSAGE && retryAt ? t(error, { time: retryLabel(retryAt, locale) }) : t(error)}
            </Text>
          ) : null}
          {promisesACall ? <Text role="body" tone="muted" style={styles.footerError}>{t("bookings.reserve.agentCalls")}</Text> : null}
          {error === RESERVATION_LIMIT_MESSAGE && last ? (
            <Pressable accessibilityRole="button" onPress={onSeePlan} style={styles.seePlan}>
              <Text role="label" tone="ink" style={styles.seePlanLink}>See your plan</Text>
            </Pressable>
          ) : null}
          {last && isBlocked && !busy && planView ? (
            <Text role="small" tone="muted" style={styles.footerError}>
              {`${t("bookings.reserve.usedCap", { cap: planView.cap })} ${t("bookings.reserve.moreOn", { date: resetDay(undefined, locale) })}`}
            </Text>
          ) : null}
          {last && offer && !busy ? (
            <PressableButton label={t("bookings.reserve.getMore")} onPress={() => setProOpen(true)} />
          ) : last && isBlocked && !busy ? (
            <PressableButton label={t("bookings.reserve.noneLeftMonth")} disabled onPress={() => undefined} />
          ) : last ? (
            <PressableButton
              label={checking ? t("bookings.reserve.checkingReservations") : submitLabel(busy, member, draft, partyWords, dayLabel, t)}
              busy={busy}
              disabled={member && (checking || !draft.time)}
              onPress={() => void send()}
            />
          ) : (
            <PressableButton label={nextLabel} disabled={nextBlocked} onPress={next} />
          )}
        </View>
      )}
    </View>
  );
}

/** THE MESITA ONE STEP (the web's ReserveProStep): what is used and when
 *  more come, the card with Upgrade, and Not now. While a payment is being
 *  checked, Try again is the only action, so a second Checkout is never
 *  offered. */
function ProStep({
  view,
  locale,
  busy,
  pending,
  checkFailed,
  retrying,
  onUpgrade,
  onRetry,
  onNotNow,
}: {
  view: GuestPlanView;
  locale: string;
  busy: boolean;
  pending: boolean;
  checkFailed: boolean;
  retrying: boolean;
  onUpgrade: () => void;
  onRetry: () => void;
  onNotNow: () => void;
}) {
  const t = useT();
  const checking = pending || checkFailed;
  return (
    <View style={styles.pro} testID="reserve-pro">
      <View>
        <Text role="strong">{t("bookings.reserve.usedCap", { cap: view.cap })}</Text>
        <Text role="body" tone="muted">{t("bookings.reserve.moreOn", { date: resetDay(undefined, locale) })}</Text>
      </View>
      <MesitaOneCard view={view}>
        {checking ? (
          <View accessibilityLiveRegion="polite" style={styles.proChecking}>
            <Text role="body" tone="muted">{t(pending ? "bookings.reserve.paymentProcessing" : "bookings.reserve.paymentNotChecked")}</Text>
            <Button label={retrying ? t("bookings.reserve.checking") : t("bookings.reserve.tryAgain")} kind="secondary" busy={retrying} onPress={onRetry} />
          </View>
        ) : (
          <UpgradeAction busy={busy} onUpgrade={onUpgrade} />
        )}
      </MesitaOneCard>
      {checking ? null : (
        <Pressable accessibilityRole="button" onPress={onNotNow} style={styles.seePlan}>
          <Text role="label" tone="muted">{t("bookings.reserve.notNow")}</Text>
        </Pressable>
      )}
    </View>
  );
}

/** "Your reservations here" (the web's ReservePageBody panel): each upcoming
 *  table at this place, its when and size, the name, reference and note, its
 *  one status box; a tap opens it. */
function YoursHere({ rows, now, onOpen }: { rows: Reservation[]; now: number; onOpen: (id: string) => void }) {
  const t = useT();
  return (
    <View style={styles.mine}>
      <Text role="strong" style={styles.mineTitle}>{t("bookings.reserve.yoursHere")}</Text>
      {rows.map((row) => {
        const status = reservationStatus(row, now);
        const notes = row.notes?.trim();
        const detail = [row.guestName, row.reference ? t("bookings.reserve.ref", { code: row.reference }) : "", notes ? `"${notes}"` : ""]
          .filter(Boolean)
          .join(" · ");
        const head = [whenLine(row.when, row.timezone), row.party != null ? t("bookings.list.people", { count: row.party }) : ""].filter(Boolean).join(" · ");
        return (
          <Pressable
            key={row.id}
            accessibilityRole="button"
            accessibilityLabel={`${head}, ${status.label}`}
            onPress={() => onOpen(row.id)}
            style={({ pressed }) => [styles.mineRow, pressed && pressedStyle]}
          >
            <View style={styles.mineWords}>
              <Text role="strong">{head}</Text>
              {detail ? <Text role="body" tone="muted" numberOfLines={1}>{detail}</Text> : null}
            </View>
            <StatusBox status={status} />
            <Icon name="chevron-right" size={16} color={colors.muted} />
          </Pressable>
        );
      })}
    </View>
  );
}

/** The pinned footer's one filled button (the web's h-14 rounded-full
 *  reserve button). Local, not the shared Button, so busy keeps this
 *  screen's own submitLabel text instead of a spinner replacing it. */
function PressableButton({ label, onPress, busy = false, disabled = false }: { label: string; onPress: () => void; busy?: boolean; disabled?: boolean }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: disabled || busy }}
      disabled={disabled || busy}
      onPress={onPress}
      style={({ pressed }) => [styles.submit, (disabled || busy) && styles.submitOff, pressed && !disabled && !busy && pressedStyle]}
    >
      <Text role="strong" tone="onInk" numberOfLines={1}>{label}</Text>
    </Pressable>
  );
}

function shiftHhmm(time: string, minutes: number): string {
  const total = ((slotMinutes(time) + minutes) % 1440 + 1440) % 1440;
  return `${pad(Math.floor(total / 60))}:${pad(total % 60)}`;
}

function WindowPicker({
  time,
  value,
  onChange,
}: {
  time: string;
  value: ReserveWindow;
  onChange: (next: ReserveWindow) => void;
}) {
  const options: { value: ReserveWindow; label: string }[] = [
    { value: 0, label: "Exact" },
    { value: 30, label: "± 30 min" },
    { value: 60, label: "± 1 hour" },
  ];
  const t = useT();
  const range = !time ? null : value === 0 ? time : `${shiftHhmm(time, -value)}–${shiftHhmm(time, value)}`;
  return (
    <View style={styles.window}>
      <Text role="body">{t("bookings.reserve.howFlexible")}</Text>
      <View style={styles.notify}>
        {options.map((option) => {
          const on = value === option.value;
          return (
            <Pressable
              key={option.value}
              accessibilityRole="radio"
              accessibilityState={{ selected: on }}
              onPress={() => onChange(option.value)}
              style={[styles.notifyChoice, on && styles.dayOn]}
            >
              <Text role="label" tone={on ? "onInk" : "ink"}>{option.label}</Text>
            </Pressable>
          );
        })}
      </View>
      {range ? (
        <Text role="body" tone="muted">
          {value === 0 ? t("bookings.reserve.windowOnly", { range }) : t("bookings.reserve.windowTry", { time, range })}
        </Text>
      ) : null}
    </View>
  );
}

/** The submit button: its sentences read in the guest's language
 *  (MESITA-5954); "Reserve", the button's own word, stays English. */
/** When a daily slot frees, in the guest's clock and language: "Thu 6:30 PM". */
function retryLabel(iso: string, locale: string): string {
  return new Date(iso).toLocaleString(locale === "en" ? "en-US" : locale, { weekday: "short", hour: "numeric", minute: "2-digit" });
}

function submitLabel(busy: boolean, member: boolean, draft: Draft, partyWords: string, dayLabel: string, t: (key: string) => string): string {
  if (busy) return t("bookings.reserve.requesting");
  if (!member) return t("bookings.reserve.signInToReserve");
  if (!draft.time) return t("bookings.reserve.noTimesLeft");
  if (!draft.firstName.trim() || !draft.lastName.trim()) return t("bookings.reserve.addName");
  return `Reserve · ${dayLabel} ${draft.time} · ${partyWords}`;
}

function NotifyRow({
  label,
  value,
  onChange,
}: {
  label: string;
  value: ReserveNotify;
  onChange: (next: ReserveNotify) => void;
}) {
  return (
    <View>
      <Text role="body">{label}</Text>
      <View style={styles.notify}>
        {(["app", "call"] as const).map((option) => {
          const on = value === option;
          return (
            <Pressable
              key={option}
              accessibilityRole="radio"
              accessibilityState={{ selected: on }}
              onPress={() => onChange(option)}
              style={[styles.notifyChoice, on && styles.dayOn]}
            >
              <Text role="label" tone={on ? "onInk" : "ink"}>{option === "app" ? "App" : "App + call"}</Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

/** The header's "N of M left" (the web's ReserveLeftPill): grey with some
 *  left; at none, a red "None left" that opens the Mesita One step when it
 *  would help, else "None left · Jan 1". */
function LeftPill({ left: count, cap, resetsOn, onNoneLeft }: { left: number; cap: number; resetsOn: string; onNoneLeft?: () => void }) {
  const t = useT();
  if (count > 0) {
    return (
      <View style={styles.leftPill} accessibilityLiveRegion="polite">
        <Icon name="calendar-days" size={16} color={colors.muted} />
        <Text role="label" numberOfLines={1}>{t("bookings.reserve.leftPill", { left: count, cap })}</Text>
      </View>
    );
  }
  if (onNoneLeft) {
    return (
      <Pressable accessibilityRole="button" accessibilityLabel={t("bookings.reserve.getMore")} onPress={onNoneLeft} style={({ pressed }) => [styles.leftPill, styles.leftPillNone, pressed && pressedStyle]}>
        <Text role="label" tone="reserve" numberOfLines={1}>{t("bookings.reserve.noneLeft")}</Text>
      </Pressable>
    );
  }
  return (
    <View style={[styles.leftPill, styles.leftPillNone]} accessibilityLiveRegion="polite">
      <Text role="label" tone="reserve" numberOfLines={1}>{t("bookings.reserve.noneLeftOn", { date: resetsOn })}</Text>
    </View>
  );
}

function Field({ label, ...props }: { label: string; value: string; placeholder: string; onChangeText: (value: string) => void } & Pick<TextInputProps, "keyboardType" | "autoComplete" | "textContentType" | "maxLength">) {
  return (
    <>
      <Text role="label">{label}</Text>
      <TextInput {...props} placeholderTextColor={colors.muted} maxFontSizeMultiplier={maxFontSizeMultiplier} style={styles.field} />
    </>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.page },
  mine: { backgroundColor: colors.paper, borderRadius: radius["2xl"], paddingTop: space.md, gap: space.sm, overflow: "hidden" },
  mineTitle: { paddingHorizontal: space.md },
  mineRow: { flexDirection: "row", alignItems: "center", gap: space.sm, paddingHorizontal: space.md, paddingVertical: space.sm, borderTopWidth: 1, borderTopColor: colors.border },
  mineWords: { flex: 1, minWidth: 0, gap: 2 },
  nav: { backgroundColor: colors.paper, paddingHorizontal: space.md, paddingBottom: space.sm, borderBottomWidth: 1, borderBottomColor: colors.border, gap: space.sm },
  navTop: { flexDirection: "row", alignItems: "center", gap: space.sm },
  navBack: { width: 40, height: 40, alignItems: "center", justifyContent: "center", borderRadius: radius.full },
  navPhoto: { width: 32, height: 32, borderRadius: radius.full, backgroundColor: colors.fill },
  navTitle: { flex: 1, minWidth: 0 },
  navSteps: { flexDirection: "row", alignItems: "center", gap: space.sm },
  navBars: { flex: 1, flexDirection: "row", gap: 6 },
  navBar: { flex: 1, height: 4, borderRadius: radius.full, backgroundColor: colors.border },
  navBarOn: { backgroundColor: colors.reserve },
  page: { padding: space.lg, gap: space.sm },
  footer: { backgroundColor: colors.page, borderTopWidth: 1, borderTopColor: colors.border, padding: space.lg, gap: space.sm },
  footerError: { textAlign: "center" },
  // THE DONE SCREEN (the web's Panel/dl of rows, MESITA-5384).
  doneCard: { borderRadius: radius["2xl"], borderWidth: 1, borderColor: colors.border, backgroundColor: colors.paper, overflow: "hidden" },
  doneLine: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: space.lg, paddingHorizontal: space.lg, paddingVertical: space.md },
  doneLineBorder: { borderTopWidth: 1, borderTopColor: colors.border },
  doneRow: { flexDirection: "row", alignItems: "center", gap: space.sm, minWidth: 0, flexShrink: 1 },
  donePhoto: { width: 28, height: 28, borderRadius: radius.full, backgroundColor: colors.fill },
  doneRowValue: { flexShrink: 1 },
  doneStatus: { justifyContent: "flex-start" },
  doneDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: colors.reserve },
  doneStatusText: { flex: 1 },
  prepayCard: { gap: space.md, padding: space.lg, borderRadius: radius["2xl"], borderWidth: 1, borderColor: colors.border, backgroundColor: colors.paper },
  submit: { height: 56, borderRadius: radius.full, backgroundColor: colors.reserve, alignItems: "center", justifyContent: "center" },
  submitOff: { opacity: 0.5 },
  heading: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  // Seven equal columns (MESITA-5378): each cell is a seventh of the row and
  // pads its chip, so a day always sits under its weekday.
  days: { flexDirection: "row", flexWrap: "wrap", marginHorizontal: -3 },
  cell: { width: "14.2857%", padding: 3 },
  weekday: { textAlign: "center" },
  day: { minHeight: 44, alignItems: "center", justifyContent: "center", borderRadius: 8, backgroundColor: colors.paper },
  today: { width: 4, height: 4, borderRadius: 2, marginTop: 2, backgroundColor: colors.ink },
  todayOn: { backgroundColor: colors.onInk },
  dayOn: { backgroundColor: colors.ink },
  dayDead: { opacity: 0.4 },
  pills: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  pill: {
    width: "22%",
    minHeight: 44,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 22,
    backgroundColor: colors.paper,
  },
  stepper: { flexDirection: "row", alignItems: "center", gap: 12 },
  step: {
    width: 44,
    height: 44,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 22,
    backgroundColor: colors.paper,
  },
  window: { gap: 6, marginTop: space.sm, paddingTop: space.sm, borderTopWidth: 1, borderColor: colors.border },
  notify: { flexDirection: "row", gap: 6, padding: 4, borderWidth: 1, borderColor: colors.border, borderRadius: 12 },
  notifyChoice: { flex: 1, minHeight: 44, alignItems: "center", justifyContent: "center", borderRadius: 8 },
  field: { letterSpacing: 0,
    height: 44,
    paddingHorizontal: space.md,
    borderRadius: 12,
    backgroundColor: colors.paper,
    color: colors.ink,
    ...type.body,
  },
  // THE DUPLICATE-TABLE GUARD (the web's DuplicateBanner).
  duplicate: { alignItems: "center", gap: space.sm, paddingTop: space.xl },
  duplicateIcon: {
    width: 56,
    height: 56,
    borderRadius: radius.full,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.fill,
    marginBottom: space.xs,
  },
  // THE TEST-CALL STEP (the web's amber Panel).
  testPanel: { gap: space.xs, borderRadius: radius.lg, padding: space.lg, backgroundColor: colors.testBanner },
  seePlan: { alignSelf: "center", minHeight: 44, alignItems: "center", justifyContent: "center", paddingHorizontal: space.md },
  seePlanLink: { textDecorationLine: "underline" },
  pro: { gap: space.md },
  leftPill: { height: 40, flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: space.md, borderRadius: radius.full, backgroundColor: colors.fill, flexShrink: 0 },
  leftPillNone: { backgroundColor: colors.dangerSoft },
  // "You're on Mesita One." atop When (the web's emerald note).
  oneBanner: { borderRadius: radius.lg, paddingHorizontal: space.md, paddingVertical: space.sm, backgroundColor: colors.statusGreen },
  proChecking: { gap: space.sm },
});
