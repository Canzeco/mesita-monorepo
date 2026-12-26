import { Alert, Linking } from "react-native";

import i18n from "@/lib/i18n/config";

/** The app's one door to a link outside Mesita (a page, WhatsApp, Messages,
 *  mail, Instagram, a calendar feed): it opens the URL with the phone's own
 *  app and, when nothing on the phone can open it, says so in an alert
 *  instead of failing in silence; for a mail link it names the address to
 *  write to. Resolves true when the link opened, so a
 *  caller can mark something done only after it did. */
export async function openExternal(url: string): Promise<boolean> {
  try {
    await Linking.openURL(url);
    return true;
  } catch {
    const address = /^mailto:([^?]+)/i.exec(url)?.[1];
    Alert.alert(i18n.t("app.openFailed.title"), address ? i18n.t("app.openFailed.mail", { address }) : i18n.t("app.openFailed.line"));
    return false;
  }
}
