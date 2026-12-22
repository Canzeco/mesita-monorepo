import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { AppState, Linking, StyleSheet, View } from "react-native";

import { StatusBox } from "@/components/status-box";
import { Switch } from "@/components/switch";
import { Text } from "@/components/text";
import { useSession } from "@/features/auth";
import { askForPush, pushPermission, usePhoneLanguages, type PushPermission } from "@/features/notifications";

import type { Capabilities } from "../access/menu";
import { useCapabilities } from "../access/queries";
import type { BusinessT } from "../access/words";
import { Pill } from "../components/pill";
import { ErrorLine, PlainCard, SettingsRow } from "../components/settings-card";
import { attempt } from "../payments/rules";
import { getNotifications, NOTIFICATION_EVENTS, saveNotifications, type NotificationEvent, type Notifications } from "../general/api";

// NOTIFICATIONS (MESITA-6552; on Account since MESITA-7660, Pato 2026-12-22:
// they are the person's, like language; they sat under each place's team
// before): "On this phone", one switch per event: New bid · Voucher sold ·
// Table request · Payout, each with the line of what it tells you. One set for
// every place you are on. The server still keeps them a seat (place_members.
// notify, read by business-place-get, written by business-notifications-set):
// a switch reads on only when it is on at every one of your places, and a
// flip writes the same value to each. Each saves the moment it flips. Then
// Phone settings: Allowed or Blocked, read from the phone (again whenever the
// app comes back to the front), with Open, which opens the phone's own
// settings for Mesita; a phone never asked gets the system's prompt instead.
// The box still reads Blocked (Pato's Allowed/Blocked), without the blocked
// line. The web has no switches: push can't reach it. With no seat (no place
// yet, or Mesita staff, MESITA-6589) there is no card, and the phone's
// permission is not read.

const LABEL: Record<NotificationEvent, string> = {
  new_bid: "New bid",
  voucher_sold: "Voucher sold",
  table_request: "Table request",
  payout: "Payout",
};

/** The capability an event belongs to (MESITA-7700): off, its switch is not drawn. */
const NEEDS: Record<NotificationEvent, keyof Capabilities> = {
  new_bid: "payments",
  voucher_sold: "payments",
  table_request: "reservations",
  payout: "payments",
};

/** Your switches at each place where you hold a seat. */
type Seats = { placeId: string; switches: Notifications }[];

/** One person's switches over their seats: on only when on at every place. */
function merged(seats: Seats): Notifications {
  const out = {} as Notifications;
  for (const e of NOTIFICATION_EVENTS) out[e] = seats.every((s) => s.switches[e]);
  return out;
}

type Props = { placeIds: string[]; t: BusinessT };

/** Your own switches, one set for all your places; nothing while they load,
 *  fail, or with no seat anywhere (the server sends none). */
export function NotificationsCard({ placeIds, t }: Props) {
  const { guestId } = useSession();
  const queryKey = ["business", "notifications", guestId, ...placeIds];
  const read = useQuery({
    queryKey,
    enabled: placeIds.length > 0,
    queryFn: async ({ signal }): Promise<Seats> => {
      const all = await Promise.all(placeIds.map(async (placeId) => ({ placeId, switches: await getNotifications(placeId, signal) })));
      return all.filter((s): s is Seats[number] => s.switches !== null);
    },
  });
  if (!read.data || read.data.length === 0) return null;
  return <SwitchesCard queryKey={queryKey} t={t} seats={read.data} />;
}

function SwitchesCard({ queryKey, t, seats }: { queryKey: unknown[]; t: BusinessT; seats: Seats }) {
  const client = useQueryClient();
  const languages = usePhoneLanguages();
  const [pending, setPending] = useState<NotificationEvent | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [permission, setPermission] = useState<PushPermission | null>(null);
  const switches = merged(seats);
  const capabilities = useCapabilities();
  const events = NOTIFICATION_EVENTS.filter((e) => capabilities[NEEDS[e]]);

  useEffect(() => {
    let live = true;
    const read = () =>
      void pushPermission().then((p) => {
        if (live) setPermission(p);
      });
    read();
    const sub = AppState.addEventListener("change", (state) => {
      if (state === "active") read();
    });
    return () => {
      live = false;
      sub.remove();
    };
  }, []);

  /** The same value to every seat; a seat that refused keeps what it had. */
  async function flip(event: NotificationEvent) {
    if (pending !== null) return;
    setPending(event);
    setError(null);
    const next = !switches[event];
    const saved = await Promise.all(seats.map(async (s) => ({ seat: s, r: await attempt(saveNotifications(s.placeId, { [event]: next })) })));
    setPending(null);
    const failed = saved.filter((x) => !x.r.ok);
    if (failed.length > 0) setError(failed.length === saved.length && !failed[0].r.ok ? failed[0].r.error : t("account.notificationsSomeFailed"));
    client.setQueryData<Seats>(queryKey, saved.map(({ seat, r }) => (r.ok ? { placeId: seat.placeId, switches: r.data } : seat)));
  }

  const allowed = permission === "granted";
  const neverAsked = permission === "ask";
  // Never asked: the system's prompt, here (Mesita Business has no Notifications page).
  const open = () => (neverAsked ? void askForPush(languages).then(setPermission) : void Linking.openSettings());
  return (
    <PlainCard title={t("account.notifications")} sub={t("account.notificationsAbout")}>
      {events.map((event) => (
        <SettingsRow
          key={event}
          label={LABEL[event]}
          action={<Switch on={switches[event]} pending={pending !== null} onPress={() => void flip(event)} label={`${LABEL[event]}: ${switches[event] ? "on" : "off"}`} />}
        >
          <Text role="small" accessibilityLiveRegion="polite">
            {pending === event ? "Saving…" : t(`general.notify_${event}`)}
          </Text>
        </SettingsRow>
      ))}
      <SettingsRow label="Phone settings" action={<Pill label="Open" hint="Open phone settings" onPress={open} />}>
        {permission === null ? (
          <Text role="small" tone="muted">
            …
          </Text>
        ) : (
          <>
            <View style={styles.start}>
              <StatusBox status={{ label: allowed ? t("general.notificationsAllowed") : t("general.notificationsBlocked"), tone: allowed ? "green" : "amber" }} />
            </View>
            {allowed || neverAsked ? null : (
              <Text role="small" tone="muted">
                {t("general.notificationsBlockedAbout")}
              </Text>
            )}
          </>
        )}
      </SettingsRow>
      <ErrorLine row text={error} />
    </PlainCard>
  );
}

const styles = StyleSheet.create({
  start: { flexDirection: "row", marginTop: 2 },
});
