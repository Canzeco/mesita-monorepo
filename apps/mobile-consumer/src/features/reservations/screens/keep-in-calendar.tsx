import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { AppState, Platform, StyleSheet, View } from "react-native";

import { Button } from "@/components/button";
import { Text } from "@/components/text";
import { useT } from "@/lib/i18n/useT";
import { space } from "@/theme";
import { openExternal } from "@/lib/open-external";

import { CALENDARS_KEY, type Kind, loadCalendars, ROWS, subscribeUrl, synced } from "../calendar";

/** A confirmed booking's "Keep in your calendar" (MESITA-5308), the web's
 *  KeepInCalendar on the phone. It replaces a one-off Google "new event" copy
 *  that never updated, so a table moved from Monday to Friday stayed on
 *  Monday. A tap subscribes that calendar to the guest's feed, which only
 *  carries confirmed tables and follows every move and cancel on its own. */
export function KeepInCalendar() {
  const t = useT();
  const queryClient = useQueryClient();
  const query = useQuery({ queryKey: CALENDARS_KEY, queryFn: ({ signal }) => loadCalendars({}, signal) });
  const [added, setAdded] = useState<Kind | null>(null);
  const [pending, setPending] = useState<Kind | null>(null);
  const { refetch } = query;

  // Back from the calendar app: ask again, so a calendar that just read its
  // link shows here without leaving the page.
  useEffect(() => {
    const sub = AppState.addEventListener("change", (state) => {
      if (state === "active") void refetch();
    });
    return () => sub.remove();
  }, [refetch]);

  // The phone's own calendar first: Apple on iOS, Google elsewhere.
  const order: Kind[] = Platform.OS === "ios" ? ["apple", "google", "outlook"] : ["google", "apple", "outlook"];
  const rows = order.map((kind) => ROWS.find((r) => r.kind === kind)!);
  const data = query.data?.calendars;
  const live = data ? rows.filter((r) => data[r.kind].last_read_at && data[r.kind].on) : [];

  const turnOn = (kind: Kind) => {
    setPending(kind);
    void loadCalendars({ calendar: kind, on: true })
      .then((next) => queryClient.setQueryData(CALENDARS_KEY, next))
      .catch(() => undefined)
      .finally(() => setPending(null));
  };

  return (
    <View style={styles.box} testID="keep-in-calendar">
      <Text role="heading">{t("bookings.calendar.keepTitle")}</Text>
      {live.length > 0 ? (
        <>
          {live.map((row) => (
            <View key={row.kind} style={styles.live}>
              <Text role="label">{t("bookings.calendar.inYour", { app: row.app })}</Text>
              <Text role="caption" tone="muted">{synced(data![row.kind].last_read_at!)}</Text>
            </View>
          ))}
          <Text role="caption" tone="muted">{t("bookings.calendar.updatesThere")}</Text>
        </>
      ) : (
        <>
          <Text role="caption" tone="muted">
            {added
              ? t("bookings.calendar.finishOnce", { app: ROWS.find((r) => r.kind === added)!.app })
              : t("bookings.calendar.keepExplain")}
          </Text>
          {rows.map((row) => {
            const feed = data?.[row.kind];
            const off = !!feed?.last_read_at && !feed.on;
            return (
              <Button
                key={row.kind}
                label={row.label}
                kind="secondary"
                disabled={!feed?.url || pending === row.kind}
                busy={pending === row.kind}
                testID={`keep-in-calendar-${row.kind}`}
                onPress={() => {
                  if (!feed?.url) return;
                  if (off) return turnOn(row.kind);
                  setAdded(row.kind);
                  void openExternal(subscribeUrl(row.kind, feed.url));
                }}
              />
            );
          })}
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  box: { gap: space.sm, paddingVertical: space.sm },
  live: { gap: 2 },
});
