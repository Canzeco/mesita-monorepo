import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { AppState, Linking, Platform, Pressable, StyleSheet, View } from "react-native";

import { Button } from "@/components/button";
import { Text } from "@/components/text";
import { useT } from "@/lib/i18n/useT";
import { space } from "@/theme";

import { CALENDARS_KEY, type Kind, loadCalendars, ROWS, subscribeUrl, synced } from "../calendar";

/** A confirmed booking's "Keep in your calendar" (MESITA-5308), the web's
 *  KeepInCalendar on the phone. It replaces a one-off Google "new event" copy
 *  that never updated, so a table moved from Monday to Friday stayed on
 *  Monday. A tap subscribes that calendar to the guest's feed, which only
 *  carries confirmed tables and follows every move and cancel on its own. */
export function KeepInCalendar({ onCalendars }: { onCalendars: () => void }) {
  const t = useT();
  const queryClient = useQueryClient();
  const query = useQuery({ queryKey: CALENDARS_KEY, queryFn: ({ signal }) => loadCalendars({}, signal) });
  const [added, setAdded] = useState<Kind | null>(null);
  const [pending, setPending] = useState<Kind | null>(null);
  // WHAT WENT WRONG, SAID (MESITA-5994): a turn-on the server refused, or a
  // calendar app that would not open, is a danger line, never silence.
  const [failure, setFailure] = useState<string | null>(null);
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
    setFailure(null);
    void loadCalendars({ calendar: kind, on: true })
      .then((next) => queryClient.setQueryData(CALENDARS_KEY, next))
      .catch(() => setFailure(t("bookings.calendar.changeFailed")))
      .finally(() => setPending(null));
  };

  // Added only once the calendar app really opened its link.
  const subscribe = async (kind: Kind, app: string, url: string) => {
    setFailure(null);
    try {
      await Linking.openURL(subscribeUrl(kind, url));
      setAdded(kind);
    } catch {
      setFailure(t("bookings.calendar.openFailed", { app }));
    }
  };

  // A failed first read only: a failed re-read keeps what is on screen.
  if (query.isError && !query.data) {
    return (
      <View style={styles.box} testID="keep-in-calendar">
        <Text role="heading">{t("bookings.calendar.keepTitle")}</Text>
        <Text role="small" tone="danger" accessibilityRole="alert">{t("bookings.calendar.loadFailedTitle")}</Text>
        <Button label="Try again" kind="secondary" busy={query.isFetching} disabled={query.isFetching} onPress={() => void refetch()} />
      </View>
    );
  }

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
          {/* Once one is connected, the way to manage them (the web's
              "Calendars" link, MESITA-6292): Bookings › Calendar. */}
          <Pressable accessibilityRole="link" onPress={onCalendars} style={styles.link}>
            <Text role="caption" tone="muted" style={styles.linkText}>{t("bookings.calendar.calendarsLink")}</Text>
          </Pressable>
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
                  void subscribe(row.kind, row.app, feed.url);
                }}
              />
            );
          })}
        </>
      )}
      {failure ? <Text role="small" tone="danger" accessibilityRole="alert">{failure}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  box: { gap: space.sm, paddingVertical: space.sm },
  live: { gap: 2 },
  link: { alignSelf: "flex-start", minHeight: 44, justifyContent: "center" },
  linkText: { textDecorationLine: "underline" },
});
