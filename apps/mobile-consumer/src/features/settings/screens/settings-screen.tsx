import { useState } from "react";
import { Alert, Pressable, ScrollView, StyleSheet, View } from "react-native";

import { Icon } from "@/components/icon";
import { SettingsGroup, SettingsRow } from "@/components/settings-row";
import { Text } from "@/components/text";
import { useMyProfile, signOut } from "@/features/auth";
import { CREDITS_FAQS } from "@/generated/shared/lib/credits-help";
import { CONTRACT } from "@/lib/build";
import { colors, pressedStyle, space } from "@/theme";

import { LanguageRow } from "../components/language-row";
import { useT } from "@/lib/i18n/useT";
import { openExternal } from "@/lib/open-external";

const TERMS = "https://landing.mesita.ai/terms";
const PRIVACY = "https://landing.mesita.ai/privacy";

export type SettingsNav = {
  onIntegrations: () => void;
  onRefunds: () => void;
  onContact: () => void;
  onFeedback: () => void;
};

/** The web Settings page: Integrations, Account, Help, FAQs, Legal, then Sign out. */
export function SettingsScreen({ nav }: { nav: SettingsNav }) {
  const t = useT();
  const phone = useMyProfile().data?.phone;
  const askSignOut = () =>
    Alert.alert(t("me.settings.signOutAsk"), undefined, [
      { text: "Cancel", style: "cancel" },
      { text: "Sign out", style: "destructive", onPress: () => void signOut() },
    ]);
  return (
    <ScrollView style={styles.page} contentContainerStyle={styles.content}>
      <SettingsGroup title="Integrations">
        <SettingsRow icon="plug" label="Integrations" sub={t("me.settings.integrationsSub")} onPress={nav.onIntegrations} />
      </SettingsGroup>
      <SettingsGroup title="Account">
        <SettingsRow icon="phone" label="Phone" sub={phone?.trim() || t("me.phone.notSet")} />
        {/* Language (MESITA-5827): only while guest_language is on. */}
        <LanguageRow />
        <SettingsRow icon="coins" label="Refunds" sub={t("me.settings.refundsSub")} onPress={nav.onRefunds} />
      </SettingsGroup>
      <SettingsGroup title="Help">
        <SettingsRow icon="message" label="Contact" sub={t("me.settings.contactSub")} onPress={nav.onContact} />
        <SettingsRow icon="message" label="Send feedback" sub={t("me.settings.feedbackSub")} onPress={nav.onFeedback} />
      </SettingsGroup>
      {/* FAQs (MESITA-5302): the web's questions; a tap opens the answer. */}
      <SettingsGroup title="FAQs">
        {CREDITS_FAQS.map((f) => (
          <Faq key={f.q} q={f.q} a={f.a} />
        ))}
      </SettingsGroup>
      <SettingsGroup title="Legal">
        <SettingsRow icon="scroll" label="Terms of use" onPress={() => void openExternal(TERMS)} />
        <SettingsRow icon="scroll" label="Privacy policy" onPress={() => void openExternal(PRIVACY)} />
      </SettingsGroup>
      <SettingsGroup>
        <Pressable accessibilityRole="button" testID="sign-out" onPress={askSignOut} style={({ pressed }) => [styles.signOut, pressed && pressedStyle]}>
          <Icon strokeWidth={2.25} name="log-in" size={16} />
          <Text role="label">Sign out</Text>
        </Pressable>
      </SettingsGroup>
      <Text role="caption" tone="muted" style={styles.version}>{`Mesita · ${CONTRACT}`}</Text>
    </ScrollView>
  );
}

/** One question; a tap shows or hides its answer. */
function Faq({ q, a }: { q: string; a: string }) {
  const [open, setOpen] = useState(false);
  return (
    <View>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        onPress={() => setOpen((o) => !o)}
        style={({ pressed }) => [styles.faq, pressed && pressedStyle]}
      >
        <Text role="label" style={styles.faqQ}>{q}</Text>
        <View style={open ? styles.flip : undefined}>
          <Icon strokeWidth={2.25} name="chevron-down" size={16} color={colors.muted} />
        </View>
      </Pressable>
      {open ? <Text role="small" tone="muted">{a}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  faq: { minHeight: 44, flexDirection: "row", alignItems: "center", gap: space.sm },
  faqQ: { flex: 1 },
  flip: { transform: [{ rotate: "180deg" }] },
  page: { flex: 1, backgroundColor: colors.page },
  content: { padding: space.lg, gap: space.lg },
  signOut: { minHeight: 44, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: space.sm },
  version: { textAlign: "center" },
});
