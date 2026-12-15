import { StyleSheet, TextInput, type TextInputProps, View } from "react-native";

import { Text } from "@/components/text";
import { useT } from "@/lib/i18n/useT";
import { colors, maxFontSizeMultiplier, radius, space, type } from "@/theme";

import type { ReserveNotify } from "../api";
import { Box } from "./box";
import { Choice } from "./choice";

/** WHO THE TABLE IS UNDER AND HOW THEY HEAR: the name, the number to call back
 *  and, once there is a number, App or App + call for each answer. */
export function ReserveDetails({ firstName, lastName, phone, onConfirm, onReject, onName, onPhone, onTell }: {
  firstName: string;
  lastName: string;
  phone: string;
  onConfirm: ReserveNotify;
  onReject: ReserveNotify;
  onName: (next: { firstName?: string; lastName?: string }) => void;
  onPhone: (phone: string) => void;
  onTell: (next: { confirm?: ReserveNotify; reject?: ReserveNotify }) => void;
}) {
  const t = useT();
  return (
    <>
      <Box title={t("bookings.reserve.underName")}>
        <View style={styles.names}>
          <Field half label={t("bookings.reserve.firstName")} value={firstName} onChangeText={(next) => onName({ firstName: next })} />
          <Field half label={t("bookings.reserve.lastName")} value={lastName} onChangeText={(next) => onName({ lastName: next })} />
        </View>
        {/* CALL ME BACK AT (MESITA-5295): the profile's number, editable for
            this request. Empty sends it with no call to the guest. */}
        <Field
          label={t("bookings.reserve.callMeBack")}
          value={phone}
          placeholder="+52 81 1234 5678"
          onChangeText={onPhone}
          keyboardType="phone-pad"
          autoComplete="tel"
          textContentType="telephoneNumber"
          maxLength={24}
        />
        {phone.trim() ? null : <Text role="small" tone="muted">{t("bookings.reserve.phoneHint")}</Text>}
      </Box>
      {phone.trim() ? (
        <Box title={t("bookings.reserve.howTell")}>
          <Tell label={t("bookings.reserve.tellConfirmed")} value={onConfirm} onChange={(confirm) => onTell({ confirm })} />
          <Tell label={t("bookings.reserve.tellNotPossible")} value={onReject} onChange={(reject) => onTell({ reject })} />
        </Box>
      ) : null}
    </>
  );
}

function Field({ label, half = false, ...props }: { label: string; half?: boolean } & Pick<TextInputProps, "value" | "onChangeText" | "placeholder" | "keyboardType" | "autoComplete" | "textContentType" | "maxLength">) {
  return (
    <View style={[styles.field, half && styles.half]}>
      <Text role="label">{label}</Text>
      <TextInput {...props} accessibilityLabel={label} placeholderTextColor={colors.muted} maxFontSizeMultiplier={maxFontSizeMultiplier} style={styles.input} />
    </View>
  );
}

function Tell({ label, value, onChange }: { label: string; value: ReserveNotify; onChange: (next: ReserveNotify) => void }) {
  return (
    <View style={styles.tell}>
      <Text role="body" style={styles.tellLabel}>{label}</Text>
      <View style={styles.segments}>
        {(["app", "call"] as const).map((option) => {
          const word = option === "app" ? "App" : "App + call";
          return <Choice key={option} bare label={word} spoken={`${label}, ${word}`} on={value === option} onPress={() => onChange(option)} style={styles.segment} />;
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  names: { flexDirection: "row", gap: space.sm },
  field: { gap: space.xs },
  half: { flexGrow: 1, flexBasis: 0, minWidth: 0 },
  input: { ...type.body, letterSpacing: 0, height: 48, paddingHorizontal: space.md, borderWidth: 1, borderColor: colors.ringRest, borderRadius: radius.lg, color: colors.ink },
  // The choice drops under its question when the words are long.
  tell: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", columnGap: space.md, rowGap: space.xs, paddingTop: space.sm, borderTopWidth: 1, borderColor: colors.fill },
  tellLabel: { flexShrink: 1 },
  segments: { flexDirection: "row", padding: 2, borderRadius: 22, backgroundColor: colors.fill },
  segment: { minHeight: 40, paddingHorizontal: space.md, borderRadius: 20 },
});
