import { useState, type ReactNode } from "react";
import { Alert, Pressable, ScrollView, StyleSheet, View } from "react-native";

import { Icon } from "@/components/icon";
import { SettingsGroup, SettingsRow } from "@/components/settings-row";
import { Text } from "@/components/text";
import { useCapabilities, useMyProfile, signOut } from "@/features/auth";
import { CREDITS_FAQS } from "@/generated/shared/lib/credits-help";
import { features } from "@/lib/app-features";
import { CONTRACT } from "@/lib/build";
import { colors, pressedStyle, space } from "@/theme";

import { useSignInAccount } from "../account";
import { LanguageRow } from "../components/language-row";
import { useT } from "@/lib/i18n/useT";
import { openExternal } from "@/lib/open-external";

const TERMS = "https://landing.mesita.ai/terms";
const PRIVACY = "https://landing.mesita.ai/privacy";

type SettingsNav = {
  onIntegrations: () => void;
  onContact: () => void;
  /** Share Mesita (not in Mesita Mini) and Delete account (MESITA-6292). */
  onShare?: () => void;
  onDelete: () => void;
};

/** The Settings page: Account (Integrations as Calendar), Help (FAQs
 *  inside), Legal, then Sign out. */
export function SettingsScreen({ nav }: { nav: SettingsNav }) {
  const t = useT();
  const profile = useMyProfile().data;
  // HOW THE GUEST SIGNS IN, one row that opens nothing (Pato, MESITA-7216): the
  // verified phone, else Google or Email with the address.
  const phone = (profile?.phoneVerified && profile.phone?.trim()) || null;
  const account = useSignInAccount(!!profile && !phone);
  const [faqsOpen, setFaqsOpen] = useState(false);
  // MESITA-7700: the FAQs are about credits and go with Payments. Integrations
  // stays: a calendar already connected keeps its feed (MESITA-7724).
  const caps = useCapabilities();
  const askSignOut = () =>
    Alert.alert(t("me.settings.signOutAsk"), undefined, [
      { text: t("app.label.cancel"), style: "cancel" },
      { text: t("settings.label.signOut"), style: "destructive", onPress: () => void signOut() },
    ]);
  return (
    <ScrollView style={styles.page} contentContainerStyle={styles.content}>
      {/* MESITA-6959: small labels outside the cards, cards hold only rows,
          no card title that repeats its one row. */}
      <Section label={t("settings.label.account")}>
        <SettingsGroup>
          {phone ? (
            <SettingsRow icon="phone" label={t("app.label.phone")} sub={phone} />
          ) : account ? (
            <SettingsRow icon="mail" label={account.via} sub={account.email} />
          ) : null}
          {/* Language (MESITA-5827): only while guest_language is on. */}
          <LanguageRow />
          {/* The Integrations page, named by what it holds (MESITA-6959). */}
          <SettingsRow icon="calendar" label={t("me.settings.integrationsSub")} sub={t("settings.label.integrations")} onPress={nav.onIntegrations} />
        </SettingsGroup>
      </Section>
      <Section label={t("settings.label.help")}>
        <SettingsGroup>
          {/* FAQs (MESITA-5302): the web's questions, opened in place; a tap
              on a question opens its answer. */}
          {caps.payments ? <SettingsRow icon="help-circle" label={t("settings.label.faqs")} onPress={() => setFaqsOpen((o) => !o)} /> : null}
          {caps.payments && faqsOpen ? (
            <View style={styles.faqs}>
              {CREDITS_FAQS.map((f) => (
                <Faq key={f.q} q={f.q} a={f.a} />
              ))}
            </View>
          ) : null}
          <SettingsRow icon="message" label={t("app.label.contact")} sub={t("me.settings.contactSub")} onPress={nav.onContact} />
          {/* Share Mesita (MESITA-6292): its page existed with no way in. */}
          {nav.onShare ? <SettingsRow icon="send" label={t("settings.label.shareMesita")} sub={t("me.settings.shareSub")} onPress={nav.onShare} /> : null}
        </SettingsGroup>
      </Section>
      <Section label={t("settings.label.legal")}>
        <SettingsGroup>
          <SettingsRow icon="scroll" label={t("settings.label.termsOfUse")} external onPress={() => void openExternal(TERMS)} />
          <SettingsRow icon="scroll" label={t("settings.label.privacyPolicy")} external onPress={() => void openExternal(PRIVACY)} />
        </SettingsGroup>
      </Section>
      <SettingsGroup>
        <Pressable accessibilityRole="button" testID="sign-out" onPress={askSignOut} style={({ pressed }) => [styles.signOut, pressed && pressedStyle]}>
          <Icon strokeWidth={2.25} name="log-in" size={16} />
          <Text role="label">{t("settings.label.signOut")}</Text>
        </Pressable>
      </SettingsGroup>
      {/* DELETE ACCOUNT, NEAR SIGN OUT (MESITA-6292): the web dropped it
          (MESITA-3468), but an app that makes accounts must let them be
          deleted in the app (App Store 5.1.1(v)); its page asks first. */}
      <Pressable accessibilityRole="button" testID="delete-account" onPress={nav.onDelete} style={({ pressed }) => [styles.signOut, pressed && pressedStyle]}>
        <Text role="small" tone="muted">{t("app.label.deleteAccount")}</Text>
      </Pressable>
      <Text role="caption" tone="muted" style={styles.version}>{`${features.discovery ? "Mesita" : t("pay.mini.poweredBy")} · ${CONTRACT}`}</Text>
    </ScrollView>
  );
}

/** A small muted label over its card, outside it (MESITA-6959). */
function Section({ label, children }: { label: string; children: ReactNode }) {
  return (
    <View style={styles.section}>
      <Text role="small" tone="muted" style={styles.sectionLabel}>{label}</Text>
      {children}
    </View>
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
  section: { gap: space.sm },
  sectionLabel: { paddingHorizontal: space.xs },
  faqs: { paddingLeft: 36 + space.md },
  faq: { minHeight: 44, flexDirection: "row", alignItems: "center", gap: space.sm },
  faqQ: { flex: 1 },
  flip: { transform: [{ rotate: "180deg" }] },
  page: { flex: 1, backgroundColor: colors.page },
  content: { padding: space.lg, gap: space.lg },
  signOut: { minHeight: 44, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: space.sm },
  version: { textAlign: "center" },
});
