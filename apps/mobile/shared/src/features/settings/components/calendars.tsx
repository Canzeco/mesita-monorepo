import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Alert, Pressable, StyleSheet, Switch, View } from "react-native";

import { ErrorState } from "@/components/error-state";
import { SettingsGroup, SettingsRow } from "@/components/settings-row";
import { Skeleton } from "@/components/skeleton";
import { Text } from "@/components/text";
import { useErrorCopy } from "@/lib/error-copy";
import { useT } from "@/lib/i18n/useT";
import { queryClient } from "@/lib/query";
import { colors, space } from "@/theme";

import { CALENDARS_KEY, CalendarMark, type Feed, type Kind, loadCalendars, ROWS, subscribeUrl, synced } from "@/features/reservations";
import { openExternal } from "@/lib/open-external";

/** Google, Apple and Outlook, on Reservations › Calendar and Integrations (MESITA-6795). A
 *  calendar that has read its link switches on and off. */
/** `onPaper`: shown on a white page, so the group wears its hairline. */
export function Calendars({ onPaper = false }: { onPaper?: boolean } = {}) {
  const t = useT();
  const query = useQuery({ queryKey: CALENDARS_KEY, queryFn: ({ signal }) => loadCalendars({}, signal) });
  const copy = useErrorCopy(query.error);
  const [added, setAdded] = useState<Partial<Record<Kind, boolean>>>({});
  const [pending, setPending] = useState<Kind | null>(null);
  // A catalog key and its values (MESITA-5833), read on screen.
  const [said, setSaid] = useState<{ key: string; app?: string } | null>(null);
  if (query.isPending) return <Skeleton style={styles.bone} />;
  if (query.isError) return <ErrorState title={t("bookings.calendar.loadFailedTitle")} message={t("bookings.calendar.tryAgainLine")} offline={copy.offline} requestId={copy.requestId} onRetry={() => void query.refetch()} />;
  const rows = query.data.calendars;

  const refresh = async (body: Record<string, unknown>) => {
    const next = await loadCalendars(body);
    queryClient.setQueryData(CALENDARS_KEY, next);
    return next;
  };

  const flip = (kind: Kind, app: string, on: boolean) => {
    setPending(kind);
    setSaid(null);
    void refresh({ calendar: kind, on })
      .then(() => setSaid({ key: on ? "bookings.calendar.isOn" : "bookings.calendar.isOff", app }))
      .catch(() => setSaid({ key: "bookings.calendar.changeFailed" }))
      .finally(() => setPending(null));
  };

  const askOff = (kind: Kind, app: string) => {
    Alert.alert(t("bookings.calendar.turnOffTitle", { app }), t("bookings.calendar.turnOffBody", { app }), [
      { text: t("app.label.cancel"), style: "cancel" },
      { text: t("settings.label.turnOff"), onPress: () => flip(kind, app, false) },
    ]);
  };

  const reset = () => {
    Alert.alert(t("bookings.calendar.linksTitle"), t("bookings.calendar.linksBody"), [
      { text: t("app.label.cancel"), style: "cancel" },
      {
        text: t("settings.label.makeNewLinks"),
        onPress: () => {
          setSaid(null);
          void refresh({ reset: true })
            .then(() => {
              setAdded({});
              setSaid({ key: "bookings.calendar.linksMade" });
            })
            .catch(() => setSaid({ key: "bookings.calendar.linksFailed" }));
        },
      },
    ]);
  };

  return (
    <View style={styles.page}>
      <SettingsGroup onPaper={onPaper} title={t("bookings.calendar.yours")}>
        {ROWS.map((row) => (
          <CalendarRow
            key={row.kind}
            row={row}
            feed={rows[row.kind]}
            pending={pending === row.kind}
            added={added[row.kind] === true}
            onAdd={() => {
              setAdded((current) => ({ ...current, [row.kind]: true }));
              const url = rows[row.kind].url;
              if (url) void openExternal(subscribeUrl(row.kind, url));
            }}
            onSwitch={(on) => (on ? flip(row.kind, row.app, true) : askOff(row.kind, row.app))}
          />
        ))}
      </SettingsGroup>
      {/* Only once a calendar has read its link is there one to replace. */}
      {ROWS.some((row) => rows[row.kind].last_read_at) ? (
        <Pressable accessibilityRole="button" onPress={reset} style={styles.reset}>
          <Text role="caption" tone="muted">{t("settings.label.makeNewLinks")}</Text>
        </Pressable>
      ) : null}
      {said ? <Text role="small">{t(said.key, { app: said.app })}</Text> : null}
    </View>
  );
}

function CalendarRow({
  row,
  feed,
  pending,
  added,
  onAdd,
  onSwitch,
}: {
  row: (typeof ROWS)[number];
  feed: Feed;
  pending: boolean;
  added: boolean;
  onAdd: () => void;
  onSwitch: (on: boolean) => void;
}) {
  const t = useT();
  if (feed.last_read_at) {
    const sub = feed.on ? synced(feed.last_read_at) : t("bookings.calendar.off", { app: row.app });
    return (
      <View style={styles.row}>
        <View style={styles.mark}><CalendarMark of={row.kind} /></View>
        <View style={styles.words}>
          <Text role="label">{row.label}</Text>
          <Text role="caption" tone="muted">{sub}</Text>
        </View>
        <Switch
          accessibilityLabel={row.label}
          value={feed.on}
          disabled={pending}
          onValueChange={onSwitch}
          trackColor={{ true: colors.ink, false: colors.fill }}
        />
      </View>
    );
  }
  return (
    <SettingsRow
      icon="calendar"
      mark={<CalendarMark of={row.kind} />}
      bare
      label={row.label}
      sub={added ? t("bookings.calendar.finish", { app: row.app }) : t("bookings.calendar.notConnected")}
      onPress={onAdd}
    />
  );
}

const styles = StyleSheet.create({
  bone: { height: 200 },
  page: { gap: space.sm },
  row: { minHeight: 56, flexDirection: "row", alignItems: "center", gap: space.md },
  mark: { width: 36, alignItems: "center" },
  words: { flex: 1, gap: 2 },
  reset: { alignSelf: "center", minHeight: 44, justifyContent: "center" },
});
