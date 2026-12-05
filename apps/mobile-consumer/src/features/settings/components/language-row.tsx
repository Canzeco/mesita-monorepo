import { Host, Picker } from "@expo/ui";
import { StyleSheet, View } from "react-native";

import { SettingsRow } from "@/components/settings-row";
import { APP_LANGUAGES, isAppLanguage, LANGUAGE_NAMES } from "@/lib/i18n/language";
import { useT } from "@/lib/i18n/useT";
import { colors } from "@/theme";

import { useGuestLanguage } from "../language";

/** The picker's value for Device language (no saved choice). */
const DEVICE = "device";

/** SETTINGS › LANGUAGE (MESITA-5827, the web's LanguageRow, MESITA-5734):
 *  Device language, English, Español, Português (Brasil), each name in its
 *  own language, so a guest who cannot read the current one still finds
 *  theirs. The row draws like Phone (icon, label, the current value under
 *  it), and the phone's own picker, laid over the row as on Profile's year
 *  and the web's <select>, opens on a tap. A choice saves and switches the
 *  app at once. Only while `guest_language` is on; off, Settings is what it
 *  was. */
export function LanguageRow() {
  const t = useT();
  const { enabled, device, choice, choose } = useGuestLanguage();
  if (!enabled) return null;

  const deviceWords = t("settings.deviceLanguage");
  const current = choice ? LANGUAGE_NAMES[choice] : `${deviceWords} · ${LANGUAGE_NAMES[device]}`;

  return (
    <View>
      <SettingsRow icon="globe" label={t("settings.language")} sub={current} />
      <View style={styles.picker}>
        <Host style={styles.host} colorScheme="light" seedColor={colors.ink}>
          <Picker
            selectedValue={choice ?? DEVICE}
            onValueChange={(next) => {
              const value = isAppLanguage(next) ? next : null;
              if (value !== choice) choose(value);
            }}
            accessibilityLabel={t("settings.language")}
          >
            <Picker.Item label={deviceWords} value={DEVICE} />
            {APP_LANGUAGES.map((code) => (
              <Picker.Item key={code} label={LANGUAGE_NAMES[code]} value={code} />
            ))}
          </Picker>
        </Host>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  picker: { ...StyleSheet.absoluteFill, overflow: "hidden", opacity: 0.02 },
  host: { flex: 1 },
});
