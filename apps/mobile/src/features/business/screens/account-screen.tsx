import { useNavigation, useRouter, type Href } from "expo-router";
import { useState } from "react";
import { ScrollView, StyleSheet, View } from "react-native";

import { Text } from "@/components/text";
import { PlacePhoto } from "@/components/top-bar";
import { signOut } from "@/features/auth";
import { LanguageRow } from "@/features/settings";
import { businessColors as colors, space } from "@/theme";

import { placeRoot } from "../access/menu";
import { useBusinessIdentity } from "../access/queries";
import { useBusinessT } from "../access/words";
import { PageHead } from "../components/page-head";
import { Pill } from "../components/pill";
import { FreeRow, PlainCard, SettingsRow } from "../components/settings-card";
import { guardLeave } from "../profile/leave";

/** ACCOUNT (web-business account/page.tsx, MESITA-6782): the Google account
 *  you sign in with, Sign out and, while `business_language` is on, the
 *  Language; your places, each Owner or Editor with Open (MESITA-6720);
 *  Switch to Mesita Guest. A
 *  failed read still draws the card ("Signed in"), so Sign out is always
 *  there. Signing out leaves the whole app, as on the web. */
export function AccountScreen() {
  const router = useRouter();
  const identity = useBusinessIdentity();
  const languageOn = identity.data?.flags.business_language === true;
  const t = useBusinessT(languageOn);
  const [leaving, setLeaving] = useState(false);
  const navigation = useNavigation();
  const mine = (identity.data?.places ?? [])
    .filter((p) => p.state === "owner")
    .sort((a, b) => (a.role === b.role ? 0 : a.role === "owner" ? -1 : 1));
  // Back to the guest side, where it was left (the frame's leaveSide); a
  // Profile draft asks first (MESITA-6369).
  const toMesita = () =>
    guardLeave(t, () => {
      const parent = navigation.getParent();
      if (parent?.canGoBack()) parent.goBack();
      else router.replace("/");
    });
  return (
    <ScrollView style={styles.page} contentContainerStyle={styles.body}>
      <PageHead title="Account" sub={t("account.sub")} />
      <PlainCard title="Your account">
        <SettingsRow
          label="Google account"
          action={
            <Pill
              label={leaving ? "Signing out…" : "Sign out"}
              disabled={leaving}
              onPress={() =>
                guardLeave(t, () => {
                  setLeaving(true);
                  void signOut().finally(() => router.replace("/"));
                })
              }
            />
          }
        >
          <Text role="label">{identity.data?.email ?? t("account.signedIn")}</Text>
          <Text role="voucherNote" tone="muted">
            {t("account.about")}
          </Text>
        </SettingsRow>
        {languageOn ? (
          <SettingsRow label={t("language.title")}>
            <LanguageRow />
            <Text role="voucherNote" tone="muted">
              {t("language.about")}
            </Text>
          </SettingsRow>
        ) : null}
      </PlainCard>
      {identity.data ? (
        <PlainCard title={t("account.placesTitle")} count={String(mine.length)}>
          {mine.length === 0 ? (
            <FreeRow>
              <Text role="small" tone="muted">
                {t("account.placesNone")}
              </Text>
            </FreeRow>
          ) : (
            mine.map((p) => {
              const name = p.name ?? t("places.unnamed");
              return (
                <FreeRow key={p.place_id} style={styles.place}>
                  <PlacePhoto photo={p.photo ?? null} size={40} />
                  <View style={styles.flex}>
                    <Text role="label" numberOfLines={2}>
                      {name}
                    </Text>
                    <Text role="voucherNote" tone="muted">
                      {p.role === "owner" ? "Owner" : "Editor"}
                    </Text>
                  </View>
                  <Pill label="Open" hint={`Open ${name}`} onPress={() => router.push(placeRoot(p.place_id) as Href)} />
                </FreeRow>
              );
            })
          )}
        </PlainCard>
      ) : null}
      <PlainCard title="Mesita Guest">
        <SettingsRow label="Guest app" action={<Pill label="Switch to Mesita Guest" onPress={toMesita} />}>
          {t("account.guestAbout")}
        </SettingsRow>
      </PlainCard>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.page },
  body: { padding: space.lg, paddingTop: space.xl, paddingBottom: space.xxl, gap: space.lg },
  place: { flexDirection: "row", alignItems: "center", gap: space.md, paddingVertical: 14 },
  flex: { flex: 1, minWidth: 0, gap: 2 },
});
