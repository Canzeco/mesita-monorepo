import { useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";

import { Switch } from "@/components/switch";
import { Text } from "@/components/text";
import { pressedStyle, space } from "@/theme";

import type { BusinessT } from "../access/words";
import { Pill } from "../components/pill";
import { ErrorLine, PlainCard, SettingsRow } from "../components/settings-card";
import { updatePlace, type ProfilePlace } from "./api";
import { PhoneField } from "./phone-field";

// Profile › Reservations (web sections/ReservationsPanel.tsx, MESITA-7538,
// MESITA-7585): the last pill. Its rows save on their own tap, not with the
// page's Save. Table requests is On or Off over one grey line, beside a
// switch that saves the moment it flips, as the operator's answer, so a later
// Enrich cannot reopen or close bookings. Booking phone is the number the
// Reservationist dials (reservation_target, else Google's phone) with Change;
// its field, the app's flag and dial code picker, opens on that tap with Save
// and Cancel, and Use Google's number clears an own one. The server stores it
// as E.164. Nothing here says whether guests see the place: only Mesita staff
// set that, on Admin.

export function ReservationsBox({ place, onPlace, t }: { place: ProfilePlace; onPlace: (fresh: ProfilePlace) => void; t: BusinessT }) {
  const [pending, setPending] = useState<"switch" | "phone" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState("");
  const on = place.reservations_enabled === true;
  const own = (place.reservation_target ?? "").trim();
  const google = (place.phone ?? "").trim();
  const number = own || google;

  async function save(which: "switch" | "phone", patch: Record<string, unknown>) {
    setPending(which);
    setError(null);
    try {
      const fresh = await updatePlace({ id: place.id, ...patch });
      onPlace(fresh);
      if (which === "phone") {
        setDraft("");
        setEditing(false);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setPending(null);
    }
  }
  const savePhone = () => {
    if (draft.replace(/\D/g, "").length >= 7 && pending === null) void save("phone", { reservation_target: draft });
  };

  return (
    <PlainCard title={t("general.label.reservations")}>
      <SettingsRow
        label={t("general.label.tableRequests")}
        action={<Switch on={on} pending={pending !== null} onPress={() => void save("switch", { reservations_enabled: !on })} label={t("general.label.reservations2", { state: on ? "on" : "off" })} />}
      >
        <Text role="label" accessibilityLiveRegion="polite">
          {pending === "switch" ? t("general.label.saving") : on ? t("general.label.on") : t("general.label.off")}
        </Text>
        <Text role="small" tone="muted">
          {on ? t("general.reservationsAbout") : t("general.reservationsOffAbout")}
        </Text>
      </SettingsRow>
      <SettingsRow
        label={t("general.label.bookingPhone")}
        action={
          editing ? null : (
            <Pill
              label={number ? t("general.label.change") : t("general.label.add")}
              disabled={pending !== null}
              onPress={() => {
                setDraft(number);
                setEditing(true);
              }}
            />
          )
        }
      >
        {editing ? (
          <View style={styles.edit}>
            <PhoneField label={t("general.label.bookingPhone")} value={draft} onChange={setDraft} disabled={pending !== null} autoFocus />
            <View style={styles.buttons}>
              <Pill primary label={pending === "phone" ? t("general.label.saving") : t("general.label.save")} disabled={draft.replace(/\D/g, "").length < 7 || pending !== null} onPress={savePhone} />
              <Pill
                label={t("common.label.cancel")}
                disabled={pending !== null}
                onPress={() => {
                  setEditing(false);
                  setDraft("");
                }}
              />
            </View>
            {own ? (
              <Pressable accessibilityRole="button" disabled={pending !== null} onPress={() => void save("phone", { reservation_target: null })} style={({ pressed }) => pressed && pressedStyle}>
                <Text role="small" tone="muted" style={styles.underline}>
                  {t("general.label.useGooglesNumber")}
                  {google ? ` (${google})` : ""}
                </Text>
              </Pressable>
            ) : null}
          </View>
        ) : (
          <>
            <Text role="label" tone={number ? "ink" : "muted"} style={styles.num}>
              {number || t("general.label.none")}
            </Text>
            <Text role="small" tone="muted">
              {t("general.phoneAbout")} {own ? t("general.phoneOwn") : google ? t("general.phoneGoogle") : t("general.phoneNone")}
            </Text>
          </>
        )}
      </SettingsRow>
      <ErrorLine row text={error} />
    </PlainCard>
  );
}

const styles = StyleSheet.create({
  edit: { gap: space.sm, marginTop: space.xs },
  buttons: { flexDirection: "row", flexWrap: "wrap", gap: space.sm },
  underline: { textDecorationLine: "underline" },
  num: { fontVariant: ["tabular-nums"] },
});
