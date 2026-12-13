import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useRouter, type Href } from "expo-router";
import { useState } from "react";
import { Alert, Pressable, RefreshControl, ScrollView, StyleSheet, View } from "react-native";

import { ErrorState } from "@/components/error-state";
import { Field } from "@/components/field";
import { Skeleton } from "@/components/skeleton";
import { StatusBox } from "@/components/status-box";
import { Switch } from "@/components/switch";
import { Text } from "@/components/text";
import { useSession } from "@/features/auth";
import { useErrorCopy } from "@/lib/error-copy";
import { useLocale } from "@/lib/i18n/useT";
import { businessColors as colors, pressedStyle, radius, space } from "@/theme";

import { PLACES, TAB_META, placeHref } from "../access/menu";
import { businessKeys, useBusinessIdentity } from "../access/queries";
import { forgetPlace } from "../access/side";
import { useBusinessT, type BusinessT } from "../access/words";
import { PageHead } from "../components/page-head";
import { Pill } from "../components/pill";
import { ErrorLine, FreeRow, PlainCard, SettingsRow } from "../components/settings-card";
import { getGeneral, leavePlace, saveGeneral, type GeneralPlace } from "../general/api";
import { NotificationsCard } from "../general/notifications-card";
import { TeamCard } from "../general/team-card";
import { WaiterPhonesCard } from "../general/waiter-phones-card";
import { attempt } from "../payments/rules";

// MANAGE › GENERAL (web-business places/[id]/general, MESITA-4528, 6301,
// 6552, 6782): the place's configuration as plain cards of rows, in the web's
// order: Reservations (the switch saves at once; the booking phone opens
// its field on Change), Visibility's status box in its own card (MESITA-6693), Notifications
// (your own switch per event, then Phone settings with Open; none for Mesita
// staff), Team (your role in its grey line; owner, editors with Make owner and
// Remove, invites with Cancel, all two taps; Invite editor), Waiter phones
// (MESITA-6780: the paired phones; the owner pairs one by QR and removes
// one), and Leave place
// (not for Mesita staff). The Place card is gone (MESITA-6552). One column on
// the phone; All products is the header's quiet pill. Every rule is the
// server's.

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
          <NotificationsCard place={read.data} queryKey={key} t={t} />
          <TeamCard placeId={placeId} t={t} lng={lng} onChanged={() => void read.refetch()} />
          <WaiterPhonesCard placeId={placeId} lng={lng} t={t} />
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
    <>
    <PlainCard title="Reservations">
      <SettingsRow label="Table requests" action={<Switch on={place.reservationsOn} pending={pending !== null} onPress={() => void save("switch", { reservations_enabled: !place.reservationsOn })} label={`Reservations: ${place.reservationsOn ? "on" : "off"}`} />}>
        <Text role="label" accessibilityLiveRegion="polite">
          {pending === "switch" ? "Saving…" : place.reservationsOn ? "On" : "Off"}
        </Text>
        <Text role="small" tone="muted">
          {place.reservationsOn ? t("general.reservationsAbout") : t("general.reservationsOffAbout")}
        </Text>
      </SettingsRow>
      <SettingsRow label="Booking phone" action={editing ? null : <Pill label={number ? "Change" : "Add"} hint={number ? "Change booking phone" : "Add booking phone"} onPress={() => pending === null && setEditing(true)} />}>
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
              <Pill primary label={pending === "phone" ? "Saving…" : "Save"} disabled={!draft.trim() || pending !== null} onPress={savePhone} />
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
      </SettingsRow>
      <ErrorLine row text={error} />
    </PlainCard>
    {/* Visibility, a card of its own (MESITA-6693, as the web). */}
    <PlainCard title="Visibility">
      <SettingsRow label="On Mesita">
        <View style={styles.start}>
          <StatusBox status={{ label: place.listed ? t("general.visible") : t("general.hidden"), tone: place.listed ? "green" : "amber" }} />
        </View>
      </SettingsRow>
    </PlainCard>
    </>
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
    <>
      <PlainCard title="Leave place">
        <FreeRow style={styles.leave}>
          <View style={styles.cardHead}>
            <Text role="small">{t("general.leaveAbout")}</Text>
            {owner ? (
              <Text role="voucherNote" tone="muted">
                {t("general.leaveOwnerAbout")}
              </Text>
            ) : null}
          </View>
          <Pressable accessibilityRole="button" accessibilityState={{ busy, disabled: busy }} disabled={busy} onPress={ask} style={({ pressed }) => [styles.leaveButton, (pressed || busy) && pressedStyle]}>
            <Text role="label" tone="danger">
              Leave place
            </Text>
          </Pressable>
        </FreeRow>
      </PlainCard>
      <ErrorLine text={error} />
    </>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.page },
  body: { padding: space.lg, paddingTop: space.xl, paddingBottom: space.xxl, gap: space.lg },
  bone: { height: 160, borderRadius: radius["2xl"] },
  cardHead: { gap: 2 },
  edit: { gap: space.sm, marginTop: space.xs },
  buttons: { flexDirection: "row", flexWrap: "wrap", gap: space.sm },
  underline: { textDecorationLine: "underline" },
  num: { fontVariant: ["tabular-nums"] },
  start: { flexDirection: "row", marginTop: 2 },
  leave: { gap: space.md },
  leaveButton: { height: 40, alignItems: "center", justifyContent: "center", alignSelf: "flex-start", paddingHorizontal: 16, borderRadius: radius.full, borderWidth: 1, borderColor: colors.danger },
});
