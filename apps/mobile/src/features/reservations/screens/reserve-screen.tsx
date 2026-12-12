import { useFocusEffect, useNavigation } from "expo-router";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Alert, BackHandler, Pressable, StyleSheet, View } from "react-native";
import { useQuery, useQueryClient } from "@tanstack/react-query";

import { Icon } from "@/components/icon";
import { Screen } from "@/components/screen";
import { TaskFoot, type FootButton } from "@/components/task-foot";
import { TaskHeader } from "@/components/task-header";
import { Text } from "@/components/text";
import { useGate, useMyProfile } from "@/features/auth";
import { getPlaceDetail, mergeMoney, usePlaceMoney } from "@/features/place";
import { placeInstantIso } from "@/generated/shared/lib/place-time";
import { slotClock } from "@/lib/clock";
import { EdgeError } from "@/lib/edge";
import { useLocale, useT } from "@/lib/i18n/useT";
import { stepsOf } from "@/lib/steps";
import { trackEvent } from "@/lib/track";
import { openCheckout, webReturnUrl } from "@/lib/web-return";
import { colors, radius, space } from "@/theme";

import {
  ALREADY_RESERVED_CODE,
  ALREADY_RESERVED_MESSAGE,
  callbackNumber,
  createReservation,
  DAILY_LIMIT_LATER_MESSAGE,
  DAILY_LIMIT_MESSAGE,
  dailyLimitRefusal,
  getPlan,
  RESERVATION_LIMIT_CODE,
  RESERVATION_LIMIT_MESSAGE,
  type ReserveNotify,
  type ReserveWindow,
} from "../api";
import { Box } from "../components/box";
import { PeoplePicker } from "../components/people-picker";
import { ReserveDetails } from "../components/reserve-details";
import { ReserveOne } from "../components/reserve-one";
import { ReserveSent, type Booked } from "../components/reserve-sent";
import { YoursHere, YourTable } from "../components/reserve-table";
import { WhenPicker } from "../components/when-picker";
import { WindowPicker } from "../components/window-picker";
import { MAX_PARTY } from "../party";
import { startPlan } from "../plan";
import { usePlaceTables } from "../queries";
import { blocked, capApplies, left, offerPro, resetDay, returnOutcome } from "../reserve-plan";
import { buildDateOptions, parseHoursTable, resolveSlot } from "../slots";
import { isLive } from "../status";

// RESERVE (the Pay canvas, MESITA-6796): one question a screen, When, People
// and Details, then Sent. Three other screens can stand in its place:
//   table  a live table already exists here (MESITA-3640): change or cancel it.
//   test   the server's test_call flag (MESITA-5000): one more step, saying
//          Mesita calls the guest's own number instead of the place's.
//   one    a Free guest with none left (MESITA-4393, MESITA-6289): the Mesita
//          One card. Upgrade opens Stripe Checkout in an auth sheet; this
//          screen stays mounted under it, so the half-made table is still here
//          when it comes back with ?plan=cs_…, read through returnOutcome.
type Step = "when" | "party" | "you" | "test";
// The words are catalog keys, read and spoken in the guest's language.
const STEP_LABEL: Record<Step, string> = {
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
  /** "Change it" (MESITA-3640): the existing table's own Move screen. */
  onReschedule: (id: string) => void;
  /** "Cancel it": the existing table's own page, where it is cancelled. */
  onOpenReservation: (id: string) => void;
  /** "See your plan", when the server refuses after this screen's own cap
   *  check already passed. */
  onSeePlan: () => void;
  /** Sent's Prepay block (MESITA-6379): the place's Offers page. */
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
  const [booked, setBooked] = useState<Booked | null>(null);
  const [onConfirm, setOnConfirm] = useState<ReserveNotify>("app");
  const [onReject, setOnReject] = useState<ReserveNotify>("app");
  const [windowMinutes, setWindowMinutes] = useState<ReserveWindow>(30);
  // CALL ME BACK AT (MESITA-5295): kept on this screen, never in the route.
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
  // The guest's upcoming tables at this place, the same list Tickets reads.
  // Until they are read (MESITA-6292), Next and Reserve wait.
  const tables = usePlaceTables(draft.placeId);
  const checking = tables.loading;
  const existing = useMemo(() => tables.rows.find((r) => isLive(r, now)) ?? null, [tables.rows, now]);
  const others = tables.rows.filter((r) => r.id !== existing?.id);
  // THE RESERVATION CAP (MESITA-4393/5383): fails open while the plan is
  // still loading, an old Edge Function left the flags out, or a live table
  // is already blocking this submit for another reason.
  // `proOpen` is the web's ?pro=1 marker, `session` Checkout's return id,
  // read with the plan until it says paid or failed.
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
  const capApplied = capApplies({ view: planView, checking: checking || (member && plan.isPending), hasLiveTable: existing !== null });
  const isBlocked = capApplied && blocked(planView);
  const offer = capApplied && offerPro(planView);
  const outcome = plan.isPending
    ? { kind: "none" as const }
    : returnOutcome({ hasProMarker: proOpen, sessionId: session, view: planView, readFailed: plan.isError });
  const proPending = outcome.kind === "pending";
  const proCheckFailed = outcome.kind === "check_failed";
  const proPaid = outcome.kind === "paid";
  const showPro = proOpen && !existing && (outcome.kind === "offer" || outcome.kind === "failed" || proPending || proCheckFailed);
  const testCall = planView?.test_call === true;
  const hours = useMemo(() => parseHoursTable(place.data?.hours_table), [place.data]);
  const tz = place.data?.timezone;
  const options = useMemo(() => buildDateOptions(hours, tz), [hours, tz]);
  const party = Number(draft.party) || 2;
  // The date and time this screen filled in by itself (MESITA-5989): closing
  // an untouched wizard asks nothing, only a guest's own change does.
  const seeded = useRef<{ date: string; time: string } | null>(null);

  const steps: readonly Step[] = testCall ? ["when", "party", "you", "test"] : ["when", "party", "you"];
  const at = Math.min(stepAt, steps.length - 1);
  const step = steps[at];
  const last = at === steps.length - 1;
  // The wizard is on screen, not one of the screens that stand in its place.
  const asking = !existing && !showPro && !booked;

  useEffect(() => {
    if (profile && !draft.firstName && profile.firstName) onChange({ ...draft, firstName: profile.firstName, lastName: profile.lastName ?? "" });
  }, [profile, draft, onChange]);

  // The profile's number seeds the field once; a typed one wins.
  useEffect(() => {
    if (!profile || phoneSeeded.current) return;
    phoneSeeded.current = true;
    setPhone((typed) => typed || (profile.phone ?? "").trim());
  }, [profile]);

  // MESITA-6292: the reserve funnel's events (consumer-event-track's
  // allowlist): Details seen, and the Mesita One step shown.
  const seesDetails = !existing && !showPro && step === "you";
  useEffect(() => {
    if (seesDetails) trackEvent("reserve_you_view", { blocked: isBlocked });
  }, [seesDetails, isBlocked]);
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

  const sent = booked !== null;
  useEffect(() => {
    const sub = navigation.addListener("beforeRemove" as never, ((event: { preventDefault: () => void; data?: { action?: object } }) => {
      const seed = seeded.current;
      const dirty =
        draft.notes.length > 0 ||
        draft.party !== "2" ||
        draft.date !== (seed?.date ?? "") ||
        draft.time !== (seed?.time ?? "");
      if (!dirty || sent || !event.data?.action) return;
      event.preventDefault();
      Alert.alert(t("bookings.reserve.discardTitle"), undefined, [
        { text: "Keep editing", style: "cancel" },
        { text: "Discard", style: "destructive", onPress: () => navigation.dispatch(event.data!.action as never) },
      ]);
    }) as never);
    return () => sub();
  }, [draft, sent, navigation, t]);

  // The foot's arrow and Android's Back: one step back. On the first step, or
  // on a screen with no step behind it, Back leaves, as Cancel does.
  const back = useMemo(() => (showPro ? () => setProOpen(false) : asking && at > 0 ? () => setStepAt(at - 1) : null), [showPro, asking, at]);
  useFocusEffect(
    useCallback(() => {
      const sub = BackHandler.addEventListener("hardwareBackPress", () => {
        if (!back) return false;
        back();
        return true;
      });
      return () => sub.remove();
    }, [back]),
  );
  const leave = () => navigation.goBack();

  const set = (patch: Partial<Draft>) => onChange({ ...draft, ...patch });
  const send = async () => {
    if (!member) {
      onSignIn();
      return;
    }
    if (existing || checking) return;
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
      setBooked({
        id,
        reservedAt,
        party,
        name: `${draft.firstName.trim()} ${draft.lastName.trim()}`,
        testCall,
        // What is left: the count before this table, less the one it used.
        left: capApplied && planView ? { left: Math.max(left(planView) - 1, 0), cap: planView.cap } : null,
      });
      setBusy(false);
      await queryClient.invalidateQueries({ queryKey: ["reservations"] });
    } catch (err) {
      setBusy(false);
      // The server's own last word (MESITA-3640/4393): the guest's tables and
      // plan can both move between a stale read and the submit.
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

  // Upgrade: Checkout comes back to this screen, the sheet hands the id over.
  const upgrade = async () => {
    if (proBusy) return;
    trackEvent("reserve_upgrade_tap");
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

  const placeName = place.data?.name ?? "";
  if (booked) {
    return (
      <ReserveSent
        booked={booked}
        placeName={placeName}
        tz={tz ?? null}
        money={mergeMoney(place.data?.money, moneyRead).money}
        onOpen={() => onBooked(booked.id)}
        onOffers={onOpenOffers}
        onDone={leave}
      />
    );
  }

  const header = (bar: boolean) => (
    <TaskHeader title="Reserve" line={placeName} leave={{ label: "Cancel", onPress: leave }} steps={bar ? stepsOf(steps.map((s) => t(STEP_LABEL[s])), at + 1) : null} />
  );
  const day = options.find((option) => option.iso === draft.date);
  const dayLabel = day ? (day.weekday === "Today" ? "Today" : `${day.weekday} ${day.day}`) : "";
  const asked = `${[dayLabel, draft.time && slotClock(draft.time)].filter(Boolean).join(", ")} · ${t("bookings.reserve.party", { count: party })}`;

  if (existing) {
    // ONE LIVE TABLE PER PLACE (MESITA-3640/5383): never a second one.
    return (
      <Screen
        header={header(false)}
        foot={
          <TaskFoot
            buttons={[
              { label: "Change it", kind: "reserve", onPress: () => onReschedule(existing.id) },
              { label: "Cancel it", kind: "line", onPress: () => onOpenReservation(existing.id) },
            ]}
          />
        }
      >
        <YourTable row={existing} now={now} />
        {others.length > 0 ? <YoursHere rows={others} now={now} onOpen={onOpenReservation} /> : null}
      </Screen>
    );
  }

  if (showPro) {
    const reading = proPending || proCheckFailed;
    const wrong = proError ?? (outcome.kind === "failed" ? "bookings.reserve.paymentFailed" : proCheckFailed ? "bookings.reserve.paymentCheckFailed" : null);
    return (
      <Screen
        key="one"
        header={header(false)}
        foot={
          <TaskFoot
            wrong={wrong ? t(wrong) : null}
            why={reading ? null : t("me.plan.billed")}
            buttons={
              reading
                ? [{ label: plan.isFetching ? t("bookings.reserve.checking") : t("bookings.reserve.tryAgain"), busy: plan.isFetching, onPress: () => void plan.refetch() }]
                : [
                    { label: t("me.plan.upgrade"), busy: proBusy, onPress: () => void upgrade() },
                    {
                      label: t("bookings.reserve.notNow"),
                      kind: "line",
                      onPress: () => {
                        setProOpen(false);
                        setSession(null);
                      },
                    },
                  ]
            }
          />
        }
      >
        <ReserveOne view={planView} saved={asked} checking={proPending ? "bookings.reserve.paymentProcessing" : proCheckFailed ? "bookings.reserve.paymentNotChecked" : null} />
      </Screen>
    );
  }

  const used = isBlocked && planView
    ? `${t("bookings.reserve.usedCap", { cap: planView.cap })} ${t("bookings.reserve.moreOn", { date: resetDay(undefined, locale) })}`
    : null;
  const wrong = last && error ? (error === DAILY_LIMIT_MESSAGE && retryAt ? t(error, { time: retryLabel(retryAt, locale) }) : t(error)) : null;
  // "Next" and "Reserve" are the buttons' words and stay English; what they
  // carry reads in the guest's language.
  const button = (): FootButton => {
    const kind = "reserve" as const;
    if (!last) {
      const label = checking ? t("bookings.reserve.checkingReservations") : !draft.time ? t("bookings.reserve.noTimesLeft") : `Next · ${asked}`;
      return { kind, label, disabled: step === "when" && (checking || !draft.time), onPress: () => setStepAt(at + 1) };
    }
    if (busy) return { kind, label: t("bookings.reserve.requesting"), busy, onPress: () => undefined };
    if (offer) return { kind, label: t("bookings.reserve.getMore"), onPress: () => setProOpen(true) };
    if (isBlocked) return { kind, label: t("bookings.reserve.noneLeftMonth"), disabled: true, onPress: () => undefined };
    const label = checking
      ? t("bookings.reserve.checkingReservations")
      : !member
        ? t("bookings.reserve.signInToReserve")
        : !draft.time
          ? t("bookings.reserve.noTimesLeft")
          : !draft.firstName.trim() || !draft.lastName.trim()
            ? t("bookings.reserve.addName")
            : `Reserve · ${asked}`;
    return { kind, label, disabled: member && (checking || !draft.time), onPress: () => void send() };
  };
  // "N of M left" once the count is read and the cap applies; at none, the
  // way to more when Mesita One would help.
  const count = capApplied && planView && !used ? (
    <Text role="small" tone="muted" style={styles.center}>{t("bookings.reserve.leftThisMonth", { left: left(planView), cap: planView.cap })}</Text>
  ) : used && !last ? (
    <View>
      <Text role="small" tone="muted" style={styles.center}>{used}</Text>
      {offer ? (
        <Pressable accessibilityRole="button" onPress={() => setProOpen(true)} style={styles.link}>
          <Text role="label" style={styles.center}>{t("bookings.reserve.getMore")}</Text>
        </Pressable>
      ) : null}
    </View>
  ) : null;

  return (
    <Screen
      key={step}
      header={header(true)}
      foot={
        <TaskFoot
          back={back ? { spoken: t("bookings.reserve.backTo", { step: t(STEP_LABEL[steps[at - 1]]) }), onPress: back } : null}
          wrong={wrong}
          why={last && !busy ? used : null}
          buttons={[button(), ...(wrong && error === RESERVATION_LIMIT_MESSAGE ? [{ label: "See your plan", kind: "line" as const, onPress: onSeePlan }] : [])]}
        />
      }
    >
      {proPaid && (step === "when" || last) ? (
        <View style={styles.paid}>
          <Text role="strong" tone="statusGreenInk">{t("bookings.reserve.onMesitaOne")}</Text>
        </View>
      ) : null}
      {step === "when" ? (
        <>
          {others.length > 0 ? <YoursHere rows={others} now={now} onOpen={onOpenReservation} /> : null}
          <WhenPicker options={options} hours={hours} tz={tz} date={draft.date} time={draft.time} onPick={set} />
          {draft.time ? <WindowPicker time={draft.time} value={windowMinutes} onChange={setWindowMinutes} /> : null}
          {count}
        </>
      ) : step === "party" ? (
        <PeoplePicker party={party} notes={draft.notes} onParty={(n) => set({ party: String(n) })} onNotes={(notes) => set({ notes })} />
      ) : step === "you" ? (
        <>
          <ReserveDetails
            firstName={draft.firstName}
            lastName={draft.lastName}
            phone={phone}
            onConfirm={onConfirm}
            onReject={onReject}
            onName={set}
            onPhone={setPhone}
            onTell={({ confirm, reject }) => {
              if (confirm) setOnConfirm(confirm);
              if (reject) setOnReject(reject);
            }}
          />
          {/* The call is the product (MESITA-4474): said once, by the button
              that sends it; not before a test, or in a month already full. */}
          {last && !isBlocked ? <Box title={t("bookings.reserve.weCall")} line={t("bookings.reserve.agentCalls")} /> : null}
          {last ? count : null}
        </>
      ) : (
        <View style={styles.test}>
          <Icon name="triangle-alert" size={20} color={colors.testBannerInk} strokeWidth={2} />
          <Text role="strong" tone="testBannerInk">{t("bookings.reserve.testTitle")}</Text>
          <Text role="body" tone="testBannerInk">{t("bookings.reserve.testLine", { place: placeName || t("bookings.reserve.thePlace") })}</Text>
          <Text role="body" tone="testBannerInk">{t("bookings.reserve.testWaiter")}</Text>
        </View>
      )}
    </Screen>
  );
}

/** When a daily slot frees, on the guest's own clock: "Thu 6:30 PM". */
function retryLabel(iso: string, locale: string): string {
  return new Date(iso).toLocaleString(locale === "en" ? "en-US" : locale, { weekday: "short", hour: "numeric", minute: "2-digit" });
}

const styles = StyleSheet.create({
  center: { textAlign: "center" },
  link: { minHeight: 44, justifyContent: "center" },
  paid: { alignItems: "center", paddingHorizontal: space.lg, paddingVertical: space.md, borderRadius: radius.xl, backgroundColor: colors.statusGreen },
  test: { gap: space.sm, padding: space.lg, borderRadius: radius.xl, backgroundColor: colors.testBanner },
});
