import { useRouter, type Href } from "expo-router";
import { useState } from "react";
import { ScrollView, StyleSheet, View } from "react-native";

import { Text } from "@/components/text";
import { PlacePhoto } from "@/components/top-bar";
import { signOut } from "@/features/auth";
import { LanguageRow } from "@/features/settings";
import { openOtherApp } from "@/lib/other-app";
import { businessColors as colors, space } from "@/theme";

import { placeRoot, ROLE_LABEL } from "../access/menu";
import { useBusinessIdentity } from "../access/queries";
import { useBusinessT } from "../access/words";
import { PageHead } from "../components/page-head";
import { Pill } from "../components/pill";
import { FreeRow, PlainCard, SettingsRow } from "../components/settings-card";
import { guardLeave } from "../profile/leave";

const ORDER = { owner: 0, editor: 1, viewer: 2 } as const;

/** ACCOUNT (web-business account/page.tsx, MESITA-6782): the Google account
 *  you sign in with, Sign out and, while `business_language` is on, the
 *  Language; your places, each Owner, Editor or Viewer with Open (MESITA-6720);
 *  the Mesita app, which opens the guest's app (docs/mobile-app/two-apps.md);
 *  Delete account, which the stores ask of an app you can sign up in. A
 *  failed read still draws the card ("Signed in"), so Sign out is always
 *  there. Signing out leaves the whole app, as on the web. */
export function AccountScreen() {
  const router = useRouter();
  const identity = useBusinessIdentity();
  const languageOn = identity.data?.flags.business_language === true;
  const t = useBusinessT(languageOn);
  const [leaving, setLeaving] = useState(false);
  const mine = (identity.data?.places ?? [])
    .filter((p) => p.state === "owner")
    // Owner first, then editor, then viewer (MESITA-6944).
    .sort((a, b) => ORDER[a.role ?? "viewer"] - ORDER[b.role ?? "viewer"]);
  // The guest's app, else mesita.ai; a Profile draft asks first (MESITA-6369).
  const toMesita = () => guardLeave(t, () => void openOtherApp("/", "https://mesita.ai"));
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
                      {ROLE_LABEL[p.role ?? "viewer"]}
                    </Text>
                  </View>
                  <Pill label="Open" hint={`Open ${name}`} onPress={() => router.push(placeRoot(p.place_id) as Href)} />
                </FreeRow>
              );
            })
          )}
        </PlainCard>
      ) : null}
      <PlainCard title="Mesita">
        <SettingsRow label="Guest app" action={<Pill label="Open Mesita" hint="Open the Mesita app" onPress={toMesita} />}>
          {t("account.guestAbout")}
        </SettingsRow>
        <SettingsRow label="Delete account" action={<Pill label="Delete" hint="Delete your Mesita account" onPress={() => guardLeave(t, () => router.push("/delete-account"))} />}>
          <Text role="voucherNote" tone="muted">
            Closes your Mesita account, the same one in the Mesita app.
          </Text>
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
