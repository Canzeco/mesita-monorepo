import * as Clipboard from "expo-clipboard";
import { useState } from "react";
import { Linking, ScrollView, Share, StyleSheet } from "react-native";

import { InstagramChannelMark, MessagesChannelMark, WhatsAppChannelMark } from "@/components/channel-marks";
import { SettingsGroup, SettingsRow } from "@/components/settings-row";
import { Text } from "@/components/text";
import { colors, space } from "@/theme";

const URL = "https://mesita.ai/";
const MESSAGE = "Stop asking me where to eat. Use this. 🙄";
const BODY = `${MESSAGE} ${URL}`;

/** The web Share page: WhatsApp, Instagram, Messages, Copy link, More. */
export function ShareScreen() {
  const [said, setSaid] = useState<string | null>(null);
  const whatsapp = () => void Linking.openURL(`https://wa.me/?text=${encodeURIComponent(BODY)}`);
  const messages = () => void Linking.openURL(`sms:?&body=${encodeURIComponent(BODY)}`);
  // Instagram cannot be prefilled from a link: the row copies the message
  // to the clipboard, then opens Instagram's inbox to paste into (the
  // web's copyForInstagram, share-frame.tsx/SharePage.tsx).
  const instagram = () => {
    void Clipboard.setStringAsync(BODY)
      .then(() => setSaid("Copied: paste it in an Instagram chat"))
      .catch(() => setSaid("Couldn't copy the message: paste it yourself"));
    void Linking.openURL("https://www.instagram.com/direct/inbox/");
  };
  // Copy link: the clipboard, not the share sheet (the web's copyLink).
  const copy = () => {
    void Clipboard.setStringAsync(URL)
      .then(() => setSaid("Link copied"))
      .catch(() => setSaid("Couldn't copy the link"));
  };
  const more = () => void Share.share({ title: "Mesita", message: BODY });
  return (
    <ScrollView style={styles.page} contentContainerStyle={styles.content}>
      <SettingsGroup>
        <SettingsRow icon="share-2" mark={<WhatsAppChannelMark />} label="WhatsApp" onPress={whatsapp} />
        <SettingsRow icon="sparkles" mark={<InstagramChannelMark />} label="Instagram" sub="Copy, then paste in a chat" onPress={instagram} />
        <SettingsRow icon="message" mark={<MessagesChannelMark />} label="Messages" onPress={messages} />
        <SettingsRow icon="link-2" label="Copy link" onPress={copy} />
        <SettingsRow icon="more-horizontal" label="More" onPress={more} />
      </SettingsGroup>
      {said ? <Text role="small">{said}</Text> : null}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.page },
  content: { padding: space.lg, gap: space.md },
});
