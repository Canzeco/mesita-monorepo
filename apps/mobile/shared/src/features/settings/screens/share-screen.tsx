import * as Clipboard from "expo-clipboard";
import { useState } from "react";
import { ScrollView, Share, StyleSheet } from "react-native";

import { InstagramChannelMark, MessagesChannelMark, WhatsAppChannelMark } from "@/components/channel-marks";
import { SettingsGroup, SettingsRow } from "@/components/settings-row";
import { Text } from "@/components/text";
import { colors, space } from "@/theme";
import { useT } from "@/lib/i18n/useT";
import { openExternal } from "@/lib/open-external";

const URL = "https://mesita.ai/";

/** The web Share page: WhatsApp, Instagram, Messages, Copy link, More. */
export function ShareScreen() {
  const t = useT();
  // A catalog key (MESITA-5833); the message goes out in the guest's language.
  const [said, setSaid] = useState<string | null>(null);
  const BODY = `${t("me.share.message")} ${URL}`;
  const whatsapp = () => void openExternal(`https://wa.me/?text=${encodeURIComponent(BODY)}`);
  const messages = () => void openExternal(`sms:?&body=${encodeURIComponent(BODY)}`);
  // Instagram cannot be prefilled from a link: the row copies the message
  // to the clipboard, then opens Instagram's inbox to paste into (the
  // deleted web guest app's copyForInstagram, share-frame.tsx/SharePage.tsx).
  const instagram = () => {
    void Clipboard.setStringAsync(BODY)
      .then(() => setSaid("pay.send.copiedInstagram"))
      .catch(() => setSaid("me.share.copyMessageFailed"));
    void openExternal("https://www.instagram.com/direct/inbox/");
  };
  // Copy link: the clipboard, not the share sheet (the web's copyLink).
  const copy = () => {
    void Clipboard.setStringAsync(URL)
      .then(() => setSaid("pay.send.copied"))
      .catch(() => setSaid("pay.send.copyFailed"));
  };
  const more = () => void Share.share({ title: "Mesita", message: BODY });
  return (
    <ScrollView style={styles.page} contentContainerStyle={styles.content}>
      <SettingsGroup>
        <SettingsRow icon="share-2" mark={<WhatsAppChannelMark />} label="WhatsApp" onPress={whatsapp} />
        <SettingsRow icon="sparkles" mark={<InstagramChannelMark />} label="Instagram" sub={t("me.share.instagramSub")} onPress={instagram} />
        <SettingsRow icon="message" mark={<MessagesChannelMark />} label={t("settings.label.messages")} onPress={messages} />
        <SettingsRow icon="link-2" label={t("settings.label.copyLink")} onPress={copy} />
        <SettingsRow icon="more-horizontal" label={t("settings.label.more")} onPress={more} />
      </SettingsGroup>
      {said ? <Text role="small">{t(said)}</Text> : null}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.page },
  content: { padding: space.lg, gap: space.md },
});
