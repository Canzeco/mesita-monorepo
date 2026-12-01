import { Image } from "expo-image";
import { useNavigation } from "expo-router";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { Alert, Pressable, ScrollView, StyleSheet, TextInput, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useQuery, useQueryClient } from "@tanstack/react-query";

import { Button } from "@/components/button";
import { Text } from "@/components/text";
import { Icon } from "@/components/icon";
import { useMyProfile, useSession } from "@/features/auth";
import { getPlaceDetail } from "@/features/place";
import { pad, placeInstantIso, slotMinutes } from "@/generated/shared/lib/place-time";
import { EdgeError } from "@/lib/edge";
import { openWebFlow } from "@/lib/open-web-flow";
import { colors, maxFontSizeMultiplier, pressedStyle, radius, space, type } from "@/theme";

import {
  ALREADY_RESERVED_CODE,
  ALREADY_RESERVED_MESSAGE,
  createReservation,
  getPlan,
  listReservations,
  RESERVATION_LIMIT_CODE,
  RESERVATION_LIMIT_MESSAGE,
  startPlan,
  webReserveProUrl,
  type ReserveNotify,
  type ReserveWindow,
} from "../api";
import { blocked, capApplies, left, offerPro, resetDay } from "../reserve-plan";
import { buildDateOptions, openSlots, parseHoursTable, resolveSlot, WEEK_HEAD } from "../slots";
import { isLive } from "../status";

const MAX_PARTY = 10;

// THE STEP WIZARD (the web's ReservationForm/ReserveStepNav, reservation-pickers.tsx
// STEP_META): one step a screen — When (date, time, how flexible), People
// (party + note), Details (name, how we tell you, Reserve). MESITA-5383
// ports the web's other three pieces:
//   table  a live reservation already exists here (MESITA-3640): the only
//          step shown, with no way through it but Change it or Cancel it.
//   test   the server's test_call flag (MESITA-5000): an extra last step,
//          warning Mesita calls the guest's own number instead of the
//          place's.
//   pro    the hidden step (MESITA-4393): drawn in place of whichever step's
//          body, not counted in the bar, while the reservation cap blocks
//          this guest and Mesita One would unblock them. Not a route: the
//          Stripe Checkout itself has no native screen here, so Upgrade
//          opens it in the in-app browser sheet (lib/open-web-flow.ts) and
//          the screen re-reads the plan once that sheet closes.
const STEPS = ["when", "party", "you"] as const;
type Step = "table" | (typeof STEPS)[number] | "test";
// Plain names that match the boxes on screen (the web's MESITA-5311 D7).
const STEP_LABEL: Record<Step, string> = {
  table: "Your table",
  when: "When",
  party: "People",
  you: "Details",
  test: "Test",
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
}: {
  steps: readonly Step[];
  at: number;
  placeName: string;
  placePhoto: string | null | undefined;
  onBack: () => void;
}) {
  const insets = useSafeAreaInsets();
  const step = steps[at];
  return (
    <View style={[styles.nav, { paddingTop: insets.top + space.sm }]}>
      <View style={styles.navTop}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={at > 0 ? `Back to ${STEP_LABEL[steps[at - 1]]}` : "Back"}
          onPress={onBack}
          style={({ pressed }) => [styles.navBack, pressed && pressedStyle]}
        >
          <Icon name="chevron-left" size={22} strokeWidth={2.25} />
        </Pressable>
        {placePhoto ? <Image source={placePhoto} style={styles.navPhoto} contentFit="cover" /> : <View style={styles.navPhoto} />}
        <Text role="heading" numberOfLines={1} style={styles.navTitle}>{placeName}</Text>
      </View>
      <View style={styles.navSteps}>
        <View style={styles.navBars} accessibilityLabel={`Step ${at + 1} of ${steps.length}: ${STEP_LABEL[step]}`}>
          {steps.map((s, i) => (
            <View key={s} style={[styles.navBar, i <= at && styles.navBarOn]} />
          ))}
        </View>
        <Text role="body" numberOfLines={1}>
          <Text role="strong">{STEP_LABEL[step]}</Text>
          <Text role="body" tone="muted">{` · ${at + 1} of ${steps.length}`}</Text>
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
  /** The Pro step's "See Mesita One" when the server itself refuses the
   *  booking after this screen's own cap check already passed. */
  onSeePlan: () => void;
}) {
  const member = useSession().guestId !== null;
  const profile = useMyProfile().data;
  const navigation = useNavigation();
  const queryClient = useQueryClient();
  const [stepAt, setStepAt] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  // THE DONE SCREEN (MESITA-5384, the web's ReservationForm `done` block):
  // the table the request made, for "View reservation"; `null` only while
  // `done` is false.
  const [doneId, setDoneId] = useState<string | null>(null);
  // What the done screen says is left: the count before this booking, less
  // the one it just used (the web's doneLeft). `null` when the cap does not
  // apply to this guest.
  const [doneLeft, setDoneLeft] = useState<{ left: number; cap: number } | null>(null);
  const insets = useSafeAreaInsets();
  const [onConfirm, setOnConfirm] = useState<ReserveNotify>("app");
  const [onReject, setOnReject] = useState<ReserveNotify>("app");
  const [windowMinutes, setWindowMinutes] = useState<ReserveWindow>(30);
  // THE HIDDEN PRO STEP (MESITA-4393/5383): not in `steps`, drawn in place
  // of whichever step's body while open.
  const [pro, setPro] = useState(false);
  const [proBusy, setProBusy] = useState(false);
  const [proError, setProError] = useState<string | null>(null);
  const [now] = useState(() => Date.now());
  const place = useQuery({
    queryKey: ["place-detail", draft.placeId],
    queryFn: ({ signal }) => getPlaceDetail(draft.placeId, signal),
    enabled: draft.placeId.length > 0,
  });
  // THE DUPLICATE-TABLE GUARD (MESITA-3640/5383): the guest's own live
  // tickets, the same list Bookings reads, so one table never races another
  // screen's own write of it.
  const reservations = useQuery({ queryKey: ["reservations"], queryFn: ({ signal }) => listReservations(signal) });
  const existing = useMemo(
    () => reservations.data?.find((r) => r.placeId === draft.placeId && isLive(r, now)) ?? null,
    [reservations.data, draft.placeId, now],
  );
  const awaitingChoice = existing !== null;
  // THE RESERVATION CAP (MESITA-4393/5383): fails open while the plan is
  // still loading, an old Edge Function left the flags out, or a live table
  // is already blocking this submit for another reason.
  const plan = useQuery({
    queryKey: ["guest-plan"],
    queryFn: ({ signal }) => getPlan({ light: true, signal }),
    enabled: member,
  });
  const planView = plan.data ?? null;
  const capApplied = capApplies({ view: planView, checking: member && plan.isPending, hasLiveTable: awaitingChoice });
  const isBlocked = capApplied && blocked(planView);
  const canOfferPro = capApplied && offerPro(planView);
  // THE TEST-CALL STEP (MESITA-5000/5383): only a brand-new booking, and
  // only while the server's testing switch points this guest's calls at
  // their own number instead of the place's.
  const testCall = !awaitingChoice && planView?.test_call === true;
  const hours = useMemo(() => parseHoursTable(place.data?.hours_table), [place.data]);
  const tz = place.data?.timezone;
  const options = useMemo(() => buildDateOptions(hours, tz), [hours, tz]);
  const party = Number(draft.party) || 2;
  const slots = openSlots(draft.date, hours, tz);
  // ONE GRID (MESITA-5378, the web's: "don't separate hours in lunch and
  // dinner"); after-midnight times last.
  const times = [...slots.filter((slot) => !slot.afterMidnight), ...slots.filter((slot) => slot.afterMidnight)];
  const dirty = draft.notes.length > 0 || draft.party !== "2" || draft.date.length > 0 || draft.time.length > 0;

  const steps: readonly Step[] = awaitingChoice ? (["table"] as const) : testCall ? (["when", "party", "you", "test"] as const) : STEPS;
  const at = awaitingChoice ? 0 : Math.min(stepAt, steps.length - 1);
  const step = steps[at];
  const last = at === steps.length - 1;

  useEffect(() => {
    if (profile && !draft.firstName && profile.firstName) onChange({ ...draft, firstName: profile.firstName, lastName: profile.lastName ?? "" });
  }, [profile, draft, onChange]);

  useEffect(() => {
    if (place.isPending) return;
    const date = options.some((day) => day.iso === draft.date && !day.disabled)
      ? draft.date
      : (options.find((day) => !day.disabled)?.iso ?? "");
    const time = resolveSlot(date, draft.time || null, hours, tz) ?? "";
    if (date === draft.date && time === draft.time) return;
    onChange({ ...draft, date, time });
  }, [place.isPending, options, hours, tz, draft, onChange]);

  useEffect(() => {
    const sub = navigation.addListener("beforeRemove" as never, ((event: { preventDefault: () => void; data?: { action?: object } }) => {
      if (!dirty || done || !event.data?.action) return;
      event.preventDefault();
      Alert.alert("Discard this reservation?", undefined, [
        { text: "Keep editing", style: "cancel" },
        { text: "Discard", style: "destructive", onPress: () => navigation.dispatch(event.data!.action as never) },
      ]);
    }) as never);
    return () => sub();
  }, [dirty, done, navigation]);

  const set = (patch: Partial<Draft>) => onChange({ ...draft, ...patch });
  const send = async () => {
    if (!member) {
      onSignIn();
      return;
    }
    if (awaitingChoice) return;
    const party = Number(draft.party);
    if (!draft.date || !draft.time || !Number.isInteger(party) || party < 1 || party > 10) {
      setError("Add a date, a time, and a party of 1 to 10.");
      return;
    }
    if (!draft.firstName.trim() || !draft.lastName.trim()) {
      setError("Add the first and last name the table is under.");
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
        onConfirm,
        onReject,
        windowMinutes,
      });
      setDoneId(id);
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
      if (err instanceof EdgeError && err.code === RESERVATION_LIMIT_CODE) {
        const fresh = await plan.refetch();
        if (fresh.data && offerPro(fresh.data)) {
          setPro(true);
        } else {
          setError(RESERVATION_LIMIT_MESSAGE);
        }
        return;
      }
      setError("Couldn't request the reservation.");
    }
  };

  /** Upgrade: Stripe Checkout has no native screen here, so it opens in the
   *  in-app browser sheet and this re-reads the plan once that sheet
   *  closes (MESITA-5383; lib/open-web-flow.ts, the pattern MESITA-5112/
   *  5113 already use for every other Stripe-touching action on mobile). */
  const upgrade = async () => {
    if (proBusy) return;
    setProBusy(true);
    setProError(null);
    try {
      const res = await startPlan(webReserveProUrl(draft.placeId));
      if (res.url) {
        await openWebFlow(res.url, () => plan.refetch());
      }
      const fresh = await plan.refetch();
      if (fresh.data && !offerPro(fresh.data)) {
        setPro(false);
      } else {
        setProError("We couldn't confirm your upgrade yet. Try again in a minute.");
      }
    } catch {
      setProError("Couldn't open checkout. Try again.");
    } finally {
      setProBusy(false);
    }
  };

  const day = options.find((option) => option.iso === draft.date);
  const dayLabel = day ? (day.weekday === "Today" ? "Today" : `${day.weekday} ${day.day}`) : "";
  const whenLabel = `${dayLabel ? `${dayLabel} ` : ""}${draft.time || "—"} · ${party} ${party === 1 ? "person" : "people"}`;
  const nextBlocked = step === "when" && !draft.time;
  const next = () => {
    if (!nextBlocked) setStepAt(at + 1);
  };
  const back = () => {
    if (pro) {
      setPro(false);
      return;
    }
    if (at > 0) setStepAt(at - 1);
    else navigation.goBack();
  };
  const nextLabel = !draft.time ? "No times left" : step === "when" ? `Next · ${whenLabel}` : `Next · ${whenLabel}`;

  // THE DONE SCREEN (MESITA-5384, the web's ReservationForm `done` block,
  // apps/web-consumer/.../ReservationForm.tsx:434-507): Place/When/People,
  // then the same "Mesita calls…" status line, before View reservation
  // (the table's own page, replacing this wizard so Back never returns to
  // the form) or Done (the web's onDone: back to wherever this flow opened
  // from).
  if (done) {
    const placeName = place.data?.name ?? "";
    const photo = place.data?.photos?.[0] ?? null;
    const rows: { label: string; value: ReactNode }[] = [
      {
        label: "Place",
        value: (
          <View style={styles.doneRow}>
            {photo ? <Image source={photo} style={styles.donePhoto} contentFit="cover" /> : <View style={styles.donePhoto} />}
            <Text role="strong" numberOfLines={1} style={styles.doneRowValue}>{placeName}</Text>
          </View>
        ),
      },
      { label: "When", value: `${dayLabel ? `${dayLabel} ` : ""}${draft.time || "—"}` },
      { label: "People", value: `${party} ${party === 1 ? "person" : "people"}` },
    ];
    return (
      <View style={styles.screen}>
        <ScrollView contentContainerStyle={[styles.page, { paddingTop: insets.top + space.xl }]} testID="reserve-done">
          <Text role="heading">Reservation requested</Text>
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
                {testCall
                  ? `Mesita calls your number, not ${placeName}. Answer as the waiter.`
                  : `Mesita calls ${placeName} as soon as it is open`}
              </Text>
            </View>
          </View>
          <Text role="body" tone="muted">
            {"We'll update this reservation once the place answers."}
            {doneLeft ? ` ${doneLeft.left} of ${doneLeft.cap} reservations left this month.` : ""}
          </Text>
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
      <ReserveNav steps={steps} at={at} placeName={place.data?.name ?? ""} placePhoto={place.data?.photos?.[0] ?? null} onBack={back} />
      <ScrollView contentContainerStyle={styles.page} testID="reserve">
        {step === "table" && existing ? (
          // THE DUPLICATE-TABLE GUARD'S ONLY STEP (MESITA-3640/5383, the
          // web's DuplicateBanner): one live table per place, so this form
          // never offers a second one — Change it or cancel it instead.
          <View style={styles.duplicate}>
            <View style={styles.duplicateIcon}>
              <Icon name="calendar-clock" size={24} color={colors.ink} />
            </View>
            <Text role="heading">You already have a table here</Text>
            <Text role="body" tone="muted">One table per place. Change it, or cancel it to book another.</Text>
          </View>
        ) : pro ? (
          // THE HIDDEN PRO STEP (MESITA-4393/5383, the web's
          // ReserveProStep): drawn in place of the current step's body.
          <View style={styles.proStep}>
            <View>
              <Text role="heading">
                {planView ? `You've used your ${planView.cap} reservations this month.` : "You've used this month's reservations."}
              </Text>
              <Text role="body" tone="muted" style={styles.proResetDay}>{`More on ${resetDay()}.`}</Text>
            </View>
            <View style={styles.proCard}>
              <View style={styles.proCardHead}>
                <Icon name="crown" size={20} color={colors.onPro} />
                <Text role="strong" tone="onPro">Mesita One</Text>
              </View>
              <Text role="body" tone="onPro">
                {planView ? `${planView.cap >= 0 ? `Up to ${Math.max(planView.cap, 10)}` : "More"} reservations a month.` : "More reservations a month."}
              </Text>
              {proError ? (
                <Text role="small" tone="onPro" style={styles.proError}>{proError}</Text>
              ) : null}
              <Button label="Upgrade to Pro" busy={proBusy} onPress={() => void upgrade()} />
              <Text role="caption" tone="onPro" style={styles.proCaption}>Billed monthly in USD · Cancel anytime</Text>
            </View>
            <Pressable
              accessibilityRole="button"
              onPress={() => {
                setPro(false);
                setProError(null);
              }}
              style={styles.proNotNow}
            >
              <Text role="label" tone="muted">Not now</Text>
            </Pressable>
          </View>
        ) : (
          <>
            {step === "when" && (
          <>
            {/* A MONTH CALENDAR (MESITA-5378, the web's: Pato, 2026-12-01, "A · Month"):
                every bookable day under a Monday to Sunday head line, each in its
                weekday's column. Today wears a dot; the first of the next month
                says its month. One week and a "More dates" button before. */}
            <View style={styles.heading}>
              <Text role="label">Date</Text>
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
            <Text role="label">Time</Text>
            {times.length === 0 ? (
              <Text role="body" tone="muted">No times left on this day. Pick another date.</Text>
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
              <Text role="label">People</Text>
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
            <Field label="Note" value={draft.notes} placeholder="Birthday, high chair, window table…" onChangeText={(notes) => set({ notes })} />
          </>
        )}

        {step === "you" && (
          <>
            <Field label="First name" value={draft.firstName} placeholder="First name" onChangeText={(firstName) => set({ firstName })} />
            <Field label="Last name" value={draft.lastName} placeholder="Last name" onChangeText={(lastName) => set({ lastName })} />
            <Text role="label">How should we tell you?</Text>
            <NotifyRow label="Reservation confirmed" value={onConfirm} onChange={setOnConfirm} />
            <NotifyRow label="Reservation not possible" value={onReject} onChange={setOnReject} />
          </>
        )}

        {step === "test" && (
          // THE TEST-CALL STEP (MESITA-5000/5383, the web's amber panel):
          // only while the server's testing switch is on for this guest.
          <View style={styles.testPanel}>
            <Icon name="triangle-alert" size={20} color={colors.testBannerInk} strokeWidth={2} />
            <Text role="strong" tone="testBannerInk">Test mode</Text>
            <Text role="body" tone="testBannerInk">
              {`This is a test. Mesita will call your number instead of ${place.data?.name ?? "the place"}, so you can see how that call works.`}
            </Text>
            <Text role="body" tone="testBannerInk">When your phone rings, pretend you are the waiter.</Text>
          </View>
        )}
          </>
        )}
      </ScrollView>

      {/* The step's one button, pinned (the web's Pay-style footer). */}
      {step === "table" && existing ? (
        <View style={styles.footer}>
          <Button label="Change it" onPress={() => onReschedule(existing.id)} />
          <Button label="Cancel it" kind="secondary" onPress={() => onOpenReservation(existing.id)} />
        </View>
      ) : pro ? null : (
        <View style={styles.footer}>
          {error && last ? <Text role="small" tone="danger" style={styles.footerError}>{error}</Text> : null}
          {error === RESERVATION_LIMIT_MESSAGE && last ? (
            <Pressable accessibilityRole="button" onPress={onSeePlan} style={styles.seePlan}>
              <Text role="label" tone="ink" style={styles.seePlanLink}>See Mesita One</Text>
            </Pressable>
          ) : null}
          {last && canOfferPro && !busy ? (
            <PressableButton label="Get more reservations" onPress={() => setPro(true)} />
          ) : last && isBlocked && !busy ? (
            <PressableButton label="No reservations left this month" disabled onPress={() => undefined} />
          ) : last ? (
            <PressableButton
              label={submitLabel(busy, member, draft, party, dayLabel)}
              busy={busy}
              disabled={member && !draft.time}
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
  const range = !time ? null : value === 0 ? time : `${shiftHhmm(time, -value)}–${shiftHhmm(time, value)}`;
  return (
    <View style={styles.window}>
      <Text role="body">How flexible?</Text>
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
          {value === 0 ? `We ask for ${range} only.` : `We try for ${time} first. If it's taken, we book ${range} without asking.`}
        </Text>
      ) : null}
    </View>
  );
}

function submitLabel(busy: boolean, member: boolean, draft: Draft, party: number, dayLabel: string): string {
  if (busy) return "Requesting…";
  if (!member) return "Sign in to reserve";
  if (!draft.time) return "No times left";
  if (!draft.firstName.trim() || !draft.lastName.trim()) return "Add the name the table is under";
  const noun = party === 1 ? "person" : "people";
  return `Reserve · ${dayLabel} ${draft.time} · ${party} ${noun}`;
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

function Field({ label, ...props }: { label: string; value: string; placeholder: string; onChangeText: (value: string) => void }) {
  return (
    <>
      <Text role="label">{label}</Text>
      <TextInput {...props} placeholderTextColor={colors.muted} maxFontSizeMultiplier={maxFontSizeMultiplier} style={styles.field} />
    </>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.page },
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
  field: {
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
  // THE HIDDEN PRO STEP (the web's ReserveProStep/ProOffer, flattened).
  proStep: { gap: space.lg },
  proResetDay: { marginTop: 2 },
  proCard: { gap: space.sm, borderRadius: radius["2xl"], padding: space.lg, backgroundColor: colors.pro },
  proCardHead: { flexDirection: "row", alignItems: "center", gap: space.xs },
  proError: { marginBottom: space.xs },
  proCaption: { textAlign: "center" },
  proNotNow: { alignSelf: "center", minHeight: 44, alignItems: "center", justifyContent: "center", paddingHorizontal: space.md },
  // THE TEST-CALL STEP (the web's amber Panel).
  testPanel: { gap: space.xs, borderRadius: radius.lg, padding: space.lg, backgroundColor: colors.testBanner },
  seePlan: { alignSelf: "center", minHeight: 44, alignItems: "center", justifyContent: "center", paddingHorizontal: space.md },
  seePlanLink: { textDecorationLine: "underline" },
});
