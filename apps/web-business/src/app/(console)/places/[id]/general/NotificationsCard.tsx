"use client";

// General's Notifications card (MESITA-6552, Pato 2026-12-09: "in settings
// also enable notifications"): one switch per event your phone hears about
// for this place: New bid · Voucher sold · Table request · Payout sent or
// failed. The switches are yours alone (your seat on the team) and save the
// moment they flip. Push can't reach the web console, so here they control
// the phone, and the phone's own Phone settings row is the app's alone.
// Mesita staff without a live seat see no card (MESITA-6589).

import { useState } from "react";
import { SettingsCard, SettingsRow } from "@/components/place-manage/SettingsRows";
import { Switch } from "@/components/ui/config";
import { useT } from "@/i18n/useT";
import { setTeamNotifications } from "@/lib/business-api";
import { attempt } from "@/lib/attempt";
import { TEAM_NOTIFICATION_EVENTS, type TeamNotificationEvent, type TeamNotifications } from "@/lib/team-notifications";
import { ERROR_BOX_CLASS } from "@/lib/ui-classes";

const LABEL: Record<TeamNotificationEvent, string> = {
  new_bid: "New bid",
  voucher_sold: "Voucher sold",
  table_request: "Table request",
  payout: "Payout sent or failed",
};

export function NotificationsCard({ placeId, initial }: { placeId: string; initial: TeamNotifications }) {
  const t = useT();
  const [switches, setSwitches] = useState(initial);
  const [pending, setPending] = useState<TeamNotificationEvent | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function flip(event: TeamNotificationEvent) {
    if (pending !== null) return;
    setPending(event);
    setError(null);
    const r = await attempt(setTeamNotifications(placeId, { [event]: !switches[event] }));
    setPending(null);
    if (!r.ok) return setError(r.error);
    setSwitches(r.data);
  }

  return (
    <>
      <SettingsCard title="Notifications" sub={t("general.notificationsAboutWeb")}>
        {TEAM_NOTIFICATION_EVENTS.map((event) => (
          <SettingsRow
            key={event}
            label={LABEL[event]}
            action={<Switch on={switches[event]} pending={pending !== null} onClick={() => void flip(event)} label={`${LABEL[event]}: ${switches[event] ? "on" : "off"}`} />}
          >
            <p className="font-medium" aria-live="polite">
              {pending === event ? "Saving…" : switches[event] ? "On" : "Off"}
            </p>
          </SettingsRow>
        ))}
      </SettingsCard>
      {error ? (
        <p role="alert" className={ERROR_BOX_CLASS}>
          {error}
        </p>
      ) : null}
    </>
  );
}
