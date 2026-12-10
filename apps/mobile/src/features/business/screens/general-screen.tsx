import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useRouter, type Href } from "expo-router";
import { useState } from "react";
import { Alert, Pressable, RefreshControl, ScrollView, StyleSheet, View } from "react-native";

import { ErrorState } from "@/components/error-state";
import { Field } from "@/components/field";
import { Icon } from "@/components/icon";
import { Skeleton } from "@/components/skeleton";
import { StatusBox } from "@/components/status-box";
import { Switch } from "@/components/switch";
import { Text } from "@/components/text";
import { useSession } from "@/features/auth";
import { useErrorCopy } from "@/lib/error-copy";
import { useLocale } from "@/lib/i18n/useT";
import { colors, pressedStyle, radius, space } from "@/theme";

import { PLACES, TAB_META, placeHref } from "../access/menu";
import { businessKeys, useBusinessIdentity } from "../access/queries";
import { forgetPlace } from "../access/side";
import { useBusinessT, type BusinessT } from "../access/words";
import { Box } from "../components/box";
import { PageHead } from "../components/page-head";
import { Pill } from "../components/pill";
import { getGeneral, leavePlace, saveGeneral, type GeneralPlace } from "../general/api";
import { Card, Divider, ErrorLine, Row } from "../general/rows";
import { TeamCard } from "../general/team-card";
import { attempt } from "../payments/rules";

// MANAGE › GENERAL (web-business places/[id]/general, MESITA-4528, 6301):
// the place's configuration as plain cards of rows, in the web's order:
// Reservations (the switch saves at once; the booking phone opens its field
// on Change), Place (visibility, your role), Team (owner, editors with Make
// owner and Remove, invites with Cancel, all two taps; Invite editor), and
// Leave place (not for Mesita staff). One column on the phone; All products
// is the header's quiet pill. Every rule is the server's.

const METHODS = new Set(["phone_match", "phone_code", "review"]);

export function GeneralScreen({ placeId }: { placeId: string }) {
  const router = useRouter();
  const { guestId } = useSession();
  const languageOn = useBusinessIdentity().data?.flags.business_language === true;
  const t = useBusinessT(languageOn);
  const locale = useLocale();
  const lng = languageOn ? locale : "en";
  const key = ["business", "general", guestId, placeId];
  const read = useQuery({ queryKey: key, queryFn: ({ signal }) => getGeneral(placeId, signal) });
  const said = useErrorCopy(read.error);
  const meta = TAB_META.general;
  return (
    <ScrollView style={styles.page} contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled" refreshControl={<RefreshControl refreshing={read.isRefetching} onRefresh={() => void read.refetch()} />}>
      <PageHead title={meta.label} sub={t(`tabs.${meta.line}`)} right={<Pill head label="All products" onPress={() => router.push(placeHref(placeId, "all") as Href)} />} />
      {read.isPending ? (
        <>
          <Skeleton style={styles.bone} />
          <Skeleton style={styles.bone} />
          <Skeleton style={styles.bone} />
        </>
      ) : !read.data ? (
        <ErrorState title="General didn't load." message={said.message} offline={said.offline} requestId={said.requestId} onRetry={() => void read.refetch()} />
      ) : (
        <>
          <Reservations place={read.data} queryKey={key} t={t} />
          <PlaceCard place={read.data} t={t} />
          <TeamCard placeId={placeId} t={t} lng={lng} onChanged={() => void read.refetch()} />
          {read.data.staff ? null : <LeaveCard placeId={placeId} owner={read.data.manager?.role !== "editor"} t={t} />}
        </>
      )}
    </ScrollView>
  );
}

function Reservations({ place, queryKey, t }: { place: GeneralPlace; queryKey: unknown[]; t: BusinessT }) {
  const client = useQueryClient();
  const [pending, setPending] = useState<"switch" | "phone" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState("");
  const number = place.own || place.google;

  async function save(which: "switch" | "phone", patch: Parameters<typeof saveGeneral>[1]) {
    setPending(which);
    setError(null);
    const r = await attempt(saveGeneral(place, patch));
    setPending(null);
    if (!r.ok) return setError(r.error);
    client.setQueryData(queryKey, r.data);
    if (which === "phone") {
      setDraft("");
      setEditing(false);
    }
  }
  const savePhone = () => {
    if (draft.trim() && pending === null) void save("phone", { reservation_target: draft });
  };

  return (
    <Card title="Reservations">
      <Row label="Table requests" action={<Switch on={place.reservationsOn} pending={pending !== null} onPress={() => void save("switch", { reservations_enabled: !place.reservationsOn })} label={`Reservations: ${place.reservationsOn ? "on" : "off"}`} />}>
        <Text role="label" accessibilityLiveRegion="polite">
          {pending === "switch" ? "Saving…" : place.reservationsOn ? "On" : "Off"}
        </Text>
        <Text role="small" tone="muted">
          {place.reservationsOn ? t("general.reservationsAbout") : t("general.reservationsOffAbout")}
        </Text>
      </Row>
      <Divider />
      <Row label="Booking phone" action={editing ? null : <Pill label={number ? "Change" : "Add"} onPress={() => pending === null && setEditing(true)} />}>
        {editing ? (
          <View style={styles.edit}>
            <Field
              label="Booking phone"
              value={draft}
              onChangeText={setDraft}
              autoFocus
              inputMode="tel"
              autoComplete="off"
              placeholder="New number, with country code"
              returnKeyType="done"
              onSubmitEditing={savePhone}
            />
            <View style={styles.buttons}>
              <Pill primary label={pending === "phone" ? "Saving…" : "Save"} onPress={savePhone} />
              <Pill
                label="Cancel"
                onPress={() => {
                  if (pending !== null) return;
                  setEditing(false);
                  setDraft("");
                }}
              />
            </View>
            {place.own ? (
              <Pressable accessibilityRole="button" disabled={pending !== null} onPress={() => void save("phone", { reservation_target: null })} style={({ pressed }) => pressed && pressedStyle}>
                <Text role="small" tone="muted" style={styles.underline}>
                  Use Google&apos;s number{place.google ? ` (${place.google})` : ""}
                </Text>
              </Pressable>
            ) : null}
          </View>
        ) : (
          <>
            <Text role="label" tone={number ? "ink" : "muted"} style={styles.num}>
              {number || "None"}
            </Text>
            <Text role="small" tone="muted">
              {t("general.phoneAbout")} {place.own ? t("general.phoneOwn") : place.google ? t("general.phoneGoogle") : t("general.phoneNone")}
            </Text>
          </>
        )}
      </Row>
      <ErrorLine text={error} />
    </Card>
  );
}

function PlaceCard({ place, t }: { place: GeneralPlace; t: BusinessT }) {
  const m = place.manager;
  return (
    <Card title="Place">
      <Row label="Visibility">
        <View style={styles.start}>
          <StatusBox status={{ label: place.listed ? t("general.visible") : t("general.hidden"), tone: place.listed ? "green" : "amber" }} />
        </View>
      </Row>
      {m || place.staff ? <Divider /> : null}
      {m ? (
        <Row label="Your role">
          <Text role="small">
            <Text role="label">{m.role === "editor" ? "Editor" : "Owner"}</Text>
            <Text role="small" tone="muted">
              {" · "}
              {t("general.because", { how: t(`general.method_${METHODS.has(m.method) ? m.method : "other"}`) })}
            </Text>
          </Text>
        </Row>
      ) : place.staff ? (
        <Row label="Your role">
          <Text role="label">Mesita staff</Text>
        </Row>
      ) : null}
    </Card>
  );
}

function LeaveCard({ placeId, owner, t }: { placeId: string; owner: boolean; t: BusinessT }) {
  const router = useRouter();
  const client = useQueryClient();
  const { guestId } = useSession();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function ask() {
    setError(null);
    Alert.alert(t("general.leaveTitle"), t("general.leaveConfirm"), [
      { text: "Cancel", style: "cancel" },
      {
        text: "Leave place",
        style: "destructive",
        onPress: () => {
          setBusy(true);
          void attempt(leavePlace(placeId)).then((r) => {
            if (!r.ok) {
              setBusy(false);
              return setError(r.code === "transfer_first" ? t("general.leaveTransferFirst") : r.error);
            }
            // The side menu stops naming the place you just left.
            forgetPlace(placeId);
            void client.invalidateQueries({ queryKey: businessKeys.identity(guestId) });
            router.replace(PLACES as Href);
          });
        },
      },
    ]);
  }

  return (
    <Box style={[styles.card, styles.leave]}>
      <View style={styles.cardHead}>
        <Text role="strong" accessibilityRole="header">
          Leave place
        </Text>
        <Text role="small" tone="muted">
          {t("general.leaveAbout")}
          {owner ? ` ${t("general.leaveOwnerAbout")}` : ""}
        </Text>
      </View>
      <Pressable accessibilityRole="button" accessibilityState={{ busy, disabled: busy }} disabled={busy} onPress={ask} style={({ pressed }) => [styles.leaveButton, (pressed || busy) && pressedStyle]}>
        <Icon name="log-out" size={16} color={colors.danger} />
        <Text role="button" tone="danger">
          Leave place
        </Text>
      </Pressable>
      <ErrorLine text={error} />
    </Box>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.page },
  body: { padding: space.lg, paddingTop: space.xl, paddingBottom: space.xxl, gap: space.lg },
  bone: { height: 160, borderRadius: radius["2xl"] },
  card: { gap: space.md },
  cardHead: { gap: 2 },
  edit: { gap: space.sm, marginTop: space.xs },
  buttons: { flexDirection: "row", flexWrap: "wrap", gap: space.sm },
  underline: { textDecorationLine: "underline" },
  num: { fontVariant: ["tabular-nums"] },
  start: { flexDirection: "row", marginTop: 2 },
  leave: { borderColor: colors.danger },
  leaveButton: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: space.sm, height: 40, borderRadius: radius.full, borderWidth: 1, borderColor: colors.danger, alignSelf: "flex-start", paddingHorizontal: 16 },
});
