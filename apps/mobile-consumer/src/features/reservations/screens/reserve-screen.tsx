import { Image } from "expo-image";
import { useNavigation } from "expo-router";
import { useEffect, useMemo, useState } from "react";
import { Alert, Pressable, ScrollView, StyleSheet, TextInput, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useQuery, useQueryClient } from "@tanstack/react-query";

import { Text } from "@/components/text";
import { Icon } from "@/components/icon";
import { useMyProfile, useSession } from "@/features/auth";
import { getPlaceDetail } from "@/features/place";
import { pad, placeInstantIso, slotMinutes } from "@/generated/shared/lib/place-time";
import { colors, maxFontSizeMultiplier, pressedStyle, radius, space, type } from "@/theme";

import { createReservation, type ReserveNotify, type ReserveWindow } from "../api";
import { buildDateOptions, openSlots, parseHoursTable, resolveSlot, WEEK_HEAD } from "../slots";

const MAX_PARTY = 10;

// THE STEP WIZARD (the web's ReservationForm/ReserveStepNav, reservation-pickers.tsx
// STEP_META): one step a screen — When (date, time, how flexible), People
// (party + note), Details (name, how we tell you, Reserve). The web also
// shows a "Your table" first step (an existing live table here) and a
// hidden Pro / Test step (the reservation cap, MESITA-4393/5000) — this app
// has neither the duplicate-table guard nor the Pro/cap plan yet, so those
// stay a plain three-step flow until that plan ships on mobile too.
const STEPS = ["when", "party", "you"] as const;
type Step = (typeof STEPS)[number];
// Plain names that match the boxes on screen (the web's MESITA-5311 D7).
const STEP_LABEL: Record<Step, string> = { when: "When", party: "People", you: "Details" };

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
  at,
  placeName,
  placePhoto,
  onBack,
}: {
  at: number;
  placeName: string;
  placePhoto: string | null | undefined;
  onBack: () => void;
}) {
  const insets = useSafeAreaInsets();
  const step = STEPS[at];
  return (
    <View style={[styles.nav, { paddingTop: insets.top + space.sm }]}>
      <View style={styles.navTop}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={at > 0 ? `Back to ${STEP_LABEL[STEPS[at - 1]]}` : "Back"}
          onPress={onBack}
          style={({ pressed }) => [styles.navBack, pressed && pressedStyle]}
        >
          <Icon name="chevron-left" size={22} strokeWidth={2.25} />
        </Pressable>
        {placePhoto ? <Image source={placePhoto} style={styles.navPhoto} contentFit="cover" /> : <View style={styles.navPhoto} />}
        <Text role="heading" numberOfLines={1} style={styles.navTitle}>{placeName}</Text>
      </View>
      <View style={styles.navSteps}>
        <View style={styles.navBars} accessibilityLabel={`Step ${at + 1} of ${STEPS.length}: ${STEP_LABEL[step]}`}>
          {STEPS.map((s, i) => (
            <View key={s} style={[styles.navBar, i <= at && styles.navBarOn]} />
          ))}
        </View>
        <Text role="body" numberOfLines={1}>
          <Text role="strong">{STEP_LABEL[step]}</Text>
          <Text role="body" tone="muted">{` · ${at + 1} of ${STEPS.length}`}</Text>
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
}: {
  draft: Draft;
  onChange: (next: Draft) => void;
  onSignIn: () => void;
  onBooked: (id: string) => void;
}) {
  const member = useSession().guestId !== null;
  const profile = useMyProfile().data;
  const navigation = useNavigation();
  const queryClient = useQueryClient();
  const [stepAt, setStepAt] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const [onConfirm, setOnConfirm] = useState<ReserveNotify>("app");
  const [onReject, setOnReject] = useState<ReserveNotify>("app");
  const [windowMinutes, setWindowMinutes] = useState<ReserveWindow>(30);
  const place = useQuery({
    queryKey: ["place-detail", draft.placeId],
    queryFn: ({ signal }) => getPlaceDetail(draft.placeId, signal),
    enabled: draft.placeId.length > 0,
  });
  const hours = useMemo(() => parseHoursTable(place.data?.hours_table), [place.data]);
  const tz = place.data?.timezone;
  const options = useMemo(() => buildDateOptions(hours, tz), [hours, tz]);
  const party = Number(draft.party) || 2;
  const slots = openSlots(draft.date, hours, tz);
  // ONE GRID (MESITA-5378, the web's: "don't separate hours in lunch and
  // dinner"); after-midnight times last.
  const times = [...slots.filter((slot) => !slot.afterMidnight), ...slots.filter((slot) => slot.afterMidnight)];
  const dirty = draft.notes.length > 0 || draft.party !== "2" || draft.date.length > 0 || draft.time.length > 0;

  const at = Math.min(stepAt, STEPS.length - 1);
  const step = STEPS[at];
  const last = at === STEPS.length - 1;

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
      setDone(true);
      await queryClient.invalidateQueries({ queryKey: ["reservations"] });
      onBooked(id);
    } catch {
      setError("Couldn't request the reservation.");
      setBusy(false);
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
    if (at > 0) setStepAt(at - 1);
    else navigation.goBack();
  };
  const nextLabel = !draft.time ? "No times left" : step === "when" ? `Next · ${whenLabel}` : `Next · ${whenLabel}`;

  return (
    <View style={styles.screen}>
      <ReserveNav at={at} placeName={place.data?.name ?? ""} placePhoto={place.data?.photos?.[0] ?? null} onBack={back} />
      <ScrollView contentContainerStyle={styles.page} testID="reserve">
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
      </ScrollView>

      {/* The step's one button, pinned (the web's Pay-style footer). */}
      <View style={styles.footer}>
        {error && last ? <Text role="small" tone="danger" style={styles.footerError}>{error}</Text> : null}
        {last ? (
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
});
