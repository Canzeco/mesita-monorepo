import { requireOptionalNativeModule } from "expo";
import { useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import QRCode from "react-native-qrcode-svg";

import { Button } from "@/components/button";
import { Text } from "@/components/text";
import { base64ToBytes } from "@/lib/base64";
import { openExternal } from "@/lib/open-external";
import { businessColors as colors, radius, shadow, space } from "@/theme";

import type { BusinessT } from "../access/words";
import { Pill } from "../components/pill";
import { ErrorLine, PlainCard } from "../components/settings-card";
import { getRewardSheet, rewardsError, type RewardSheet, type Rewards, type SheetLanguage } from "./api";
import { RewardsNote } from "./notes";

const LANGUAGES = ["en", "es"] as const;
const LANGUAGE_NAME: Record<SheetLanguage, string> = { en: "English", es: "Español" };

// As Export (monitor/export-button): both natives are optional, so a build
// made without them opens the page on the web's console instead of a button
// that cannot work.
const CAN_SHARE = requireOptionalNativeModule("FileSystem") !== null && requireOptionalNativeModule("ExpoSharing") !== null;

/** The PDF to the system's share sheet, which prints it or saves it. */
async function sharePdf({ pdf, file_name }: RewardSheet): Promise<void> {
  const [{ File, Paths }, Sharing] = await Promise.all([import("expo-file-system"), import("expo-sharing")]);
  const file = new File(Paths.cache, file_name);
  file.create({ overwrite: true });
  file.write(base64ToBytes(pdf));
  await Sharing.shareAsync(file.uri, { mimeType: "application/pdf", UTI: "com.adobe.pdf", dialogTitle: file_name });
}

/** REWARDS › QR (the web's QrSheet, MESITA-7708): the sheet a place prints for
 *  its counter, in English or Spanish, starting in the owner's language. The
 *  server draws it; it says neither the number of visits nor the reward, so
 *  the paper stays right when they change. */
export function QrView({ placeId, rewards, language, t, onCard }: { placeId: string; rewards: Rewards; language: SheetLanguage; t: BusinessT; onCard: () => void }) {
  const [picked, setPicked] = useState<SheetLanguage>(language);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const on = rewards.settings.enabled;
  const { name } = rewards.place;

  async function share() {
    setBusy(true);
    setError(null);
    try {
      await sharePdf(await getRewardSheet(placeId, picked));
    } catch (err) {
      setError(rewardsError(t, err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      {on ? null : <RewardsNote tone="amber" text={t("rewards.sheetOff")} action={<Pill label={t("rewards.label.card")} onPress={onCard} />} />}
      <PlainCard title={t("rewards.sheetTitle")} sub={t("rewards.sheetSub")}>
        <View style={styles.body}>
          <View style={styles.qr}>
            <View accessible accessibilityRole="image" accessibilityLabel={t("rewards.qrAlt", { name })}>
              <QRCode value={rewards.card_url} size={208} ecl="Q" color={colors.ink} backgroundColor={colors.paper} />
            </View>
            <Text role="cardTitle" style={styles.center}>
              {name}
            </Text>
          </View>
          <View style={styles.group}>
            <Text role="cardTitle">{t("rewards.sheetLanguage")}</Text>
            {/* The system's SegmentedControl. */}
            <View accessibilityRole="radiogroup" accessibilityLabel={t("rewards.sheetLanguage")} style={styles.track}>
              {LANGUAGES.map((l) => (
                <Pressable key={l} accessibilityRole="radio" accessibilityState={{ checked: picked === l }} onPress={() => setPicked(l)} style={[styles.segment, picked === l && styles.on]}>
                  <Text role="label">{LANGUAGE_NAME[l]}</Text>
                </Pressable>
              ))}
            </View>
          </View>
          <View style={styles.group}>
            <Text role="small">{t("rewards.sheetSize")}</Text>
            <Text role="small">{t("rewards.sheetScan")}</Text>
          </View>
          <ErrorLine text={error} />
          <View style={styles.group}>
            {CAN_SHARE ? <Button label={t("rewards.label.share")} busy={busy} onPress={() => void share()} /> : <RewardsNote text={t("rewards.sheetOnWeb")} />}
            {on ? <Button kind="grey" label={t("rewards.label.openGuest")} onPress={() => void openExternal(rewards.card_url)} /> : null}
          </View>
        </View>
      </PlainCard>
    </>
  );
}

const styles = StyleSheet.create({
  body: { gap: space.xl, paddingHorizontal: space.lg, paddingBottom: space.lg },
  qr: { alignSelf: "center", alignItems: "center", gap: space.md, padding: space.xl, borderRadius: radius["2xl"], borderWidth: 1, borderColor: colors.hairline, backgroundColor: colors.paper },
  center: { textAlign: "center", maxWidth: 208 },
  group: { gap: space.sm },
  track: { flexDirection: "row", padding: space.xs, borderRadius: radius.md, backgroundColor: colors.fill },
  segment: { flex: 1, minHeight: 44, alignItems: "center", justifyContent: "center", borderRadius: radius.sm },
  on: { backgroundColor: colors.paper, boxShadow: shadow.segment },
});
