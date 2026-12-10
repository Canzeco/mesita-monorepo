import { useQueryClient } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { Fragment, useEffect, useState } from "react";
import { AppState, Linking, StyleSheet, View } from "react-native";

import { StatusBox } from "@/components/status-box";
import { Switch } from "@/components/switch";
import { Text } from "@/components/text";
import { pushPermission, type PushPermission } from "@/features/notifications";

import type { BusinessT } from "../access/words";
import { Pill } from "../components/pill";
import { attempt } from "../payments/rules";
import { NOTIFICATION_EVENTS, saveNotifications, type GeneralPlace, type NotificationEvent } from "./api";
import { Card, Divider, ErrorLine, Row } from "./rows";

// NOTIFICATIONS (web general/NotificationsCard, MESITA-6552, Pato 2026-12-09:
// "in settings also enable notifications, or at least the shortcuts"): "On
// this phone", one switch per event, your own for this place: New bid ·
// Voucher sold · Table request · Payout sent or failed. Each saves the moment
// it flips. Then Phone settings: Allowed or Blocked, read from the phone
// (again whenever the app comes back to the front), with Open, which opens
// the phone's own settings for Mesita. A phone never asked has no Mesita
// entry in its settings yet, so there Open goes to Me › Notifications, the
// one place the app asks (push.ts); this card never asks itself. The box
// still reads Blocked (Pato's Allowed/Blocked), without the blocked line.
// The web card has no such row: push can't reach it. Mesita staff without a
// live seat see no card, and the phone's permission is not read for them
// (MESITA-6589).

const LABEL: Record<NotificationEvent, string> = {
  new_bid: "New bid",
  voucher_sold: "Voucher sold",
  table_request: "Table request",
  payout: "Payout sent or failed",
};

type Props = { place: GeneralPlace; queryKey: unknown[]; t: BusinessT };

export function NotificationsCard(props: Props) {
  const switches = props.place.notifications;
  if (!switches) return null;
  return <SwitchesCard {...props} switches={switches} />;
}

function SwitchesCard({ place, queryKey, t, switches }: Props & { switches: NonNullable<GeneralPlace["notifications"]> }) {
  const client = useQueryClient();
  const router = useRouter();
  const [pending, setPending] = useState<NotificationEvent | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [permission, setPermission] = useState<PushPermission | null>(null);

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

  async function flip(event: NotificationEvent) {
    if (pending !== null) return;
    setPending(event);
    setError(null);
    const r = await attempt(saveNotifications(place.id, { [event]: !switches[event] }));
    setPending(null);
    if (!r.ok) return setError(r.error);
    client.setQueryData<GeneralPlace>(queryKey, (prev) => (prev ? { ...prev, notifications: r.data } : prev));
  }

  const allowed = permission === "granted";
  const neverAsked = permission === "ask";
  const open = () => (neverAsked ? router.push("/me/notifications") : void Linking.openSettings());
  return (
    <Card title="Notifications" sub={t("general.notificationsAboutPhone")}>
      {NOTIFICATION_EVENTS.map((event, i) => (
        <Fragment key={event}>
          {i > 0 ? <Divider /> : null}
          <Row
            label={LABEL[event]}
            action={<Switch on={switches[event]} pending={pending !== null} onPress={() => void flip(event)} label={`${LABEL[event]}: ${switches[event] ? "on" : "off"}`} />}
          >
            <Text role="label" accessibilityLiveRegion="polite">
              {pending === event ? "Saving…" : switches[event] ? "On" : "Off"}
            </Text>
          </Row>
        </Fragment>
      ))}
      <Divider />
      <Row label="Phone settings" action={<Pill label="Open" onPress={open} />}>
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
      </Row>
      <ErrorLine text={error} />
    </Card>
  );
}

const styles = StyleSheet.create({
  start: { flexDirection: "row", marginTop: 2 },
});
