import { useNavigation, useRouter, type Href } from "expo-router";
import { useState } from "react";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";

import { Text } from "@/components/text";
import { PlacePhoto } from "@/components/top-bar";
import { signOut } from "@/features/auth";
import { LanguageRow } from "@/features/settings";
import { businessColors as colors, space } from "@/theme";

import { placeRoot } from "../access/menu";
import { useBusinessIdentity } from "../access/queries";
import { useBusinessT } from "../access/words";
import { Box } from "../components/box";
import { PageHead } from "../components/page-head";
import { Pill } from "../components/pill";
import { guardLeave } from "../profile/leave";

/** ACCOUNT (web-business account/page.tsx): the Google account you sign in
 *  with and Sign out; Your places, each Owner or Editor (MESITA-6720);
 *  Switch to Mesita, the guest side (it was a tile at the menu's foot); the
 *  Language card while `business_language` is on. A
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
      <PageHead title="Account" />
      <Box style={styles.account}>
        <View style={styles.flex}>
          <Text role="strong">{identity.data?.email ?? t("account.signedIn")}</Text>
          <Text role="small" tone="muted">
            {t("account.about")}
          </Text>
        </View>
        <Pill
          label={leaving ? "Signing out…" : "Sign out"}
          onPress={() => {
            if (leaving) return;
            guardLeave(t, () => {
              setLeaving(true);
              void signOut().finally(() => router.replace("/"));
            });
          }}
        />
      </Box>
      {identity.data ? (
        <Box style={styles.words}>
          <Text role="strong">{t("account.placesTitle")}</Text>
          {mine.length === 0 ? (
            <Text role="small" tone="muted">
              {t("account.placesNone")}
            </Text>
          ) : (
            mine.map((p, i) => (
              <Pressable
                key={p.place_id}
                accessibilityRole="link"
                accessibilityLabel={`${p.name ?? t("places.unnamed")}, ${p.role === "owner" ? "Owner" : "Editor"}`}
                onPress={() => router.push(placeRoot(p.place_id) as Href)}
                style={[styles.placeRow, i > 0 && styles.divider]}
              >
                <PlacePhoto photo={p.photo ?? null} size={40} />
                <Text role="label" numberOfLines={1} style={styles.flexName}>
                  {p.name ?? t("places.unnamed")}
                </Text>
                <Text role="small" tone="muted">
                  {p.role === "owner" ? "Owner" : "Editor"}
                </Text>
              </Pressable>
            ))
          )}
        </Box>
      ) : null}
      <Box style={styles.account}>
        <View style={styles.flex}>
          <Text role="strong">Mesita Guest</Text>
          <Text role="small" tone="muted">
            {t("account.guestAbout")}
          </Text>
        </View>
        <Pill primary label="Switch to Mesita Guest" onPress={toMesita} />
      </Box>
      {languageOn ? (
        <Box>
          <View style={styles.words}>
            <Text role="strong">{t("language.title")}</Text>
            <Text role="small" tone="muted">
              {t("language.about")}
            </Text>
          </View>
          <LanguageRow />
        </Box>
      ) : null}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.page },
  body: { padding: space.lg, paddingTop: space.xl, paddingBottom: space.xxl, gap: space.lg },
  account: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: space.md },
  flex: { flex: 1, minWidth: 200, gap: 2 },
  words: { gap: 2 },
  placeRow: { flexDirection: "row", alignItems: "center", gap: space.md, paddingVertical: space.sm },
  divider: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
  flexName: { flex: 1, minWidth: 0 },
});
