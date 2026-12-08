import { useRouter } from "expo-router";
import { useState } from "react";
import { ScrollView, StyleSheet, View } from "react-native";

import { Text } from "@/components/text";
import { signOut } from "@/features/auth";
import { LanguageRow } from "@/features/settings";
import { colors, space } from "@/theme";

import { useBusinessIdentity } from "../access/queries";
import { useBusinessT } from "../access/words";
import { Box } from "../components/box";
import { PageHead } from "../components/page-head";
import { Pill } from "../components/pill";
import { guardLeave } from "../profile/leave";

/** ACCOUNT (web-business account/page.tsx): the Google account you sign in
 *  with and Sign out; the Language card while `business_language` is on. A
 *  failed read still draws the card ("Signed in"), so Sign out is always
 *  there. Signing out leaves the whole app, as on the web. */
export function AccountScreen() {
  const router = useRouter();
  const identity = useBusinessIdentity();
  const languageOn = identity.data?.flags.business_language === true;
  const t = useBusinessT(languageOn);
  const [leaving, setLeaving] = useState(false);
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
});
