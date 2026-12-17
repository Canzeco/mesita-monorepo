import { StyleSheet, View } from "react-native";
import Svg, { G, Path, Rect } from "react-native-svg";

import { Text } from "@/components/text";
import { guestTag } from "@/lib/i18n/date-tag";
import { colors, radius } from "@/theme";

// EACH CALENDAR WEARS ITS OWN ICON (Pato, MESITA-7256: "use icons, the real
// one"). 28px, decorative: the row around it is labelled.

const SIZE = 28;

/** Google Calendar's icon, its own paths and colours. */
function GoogleCalendar() {
  return (
    <Svg width={SIZE} height={SIZE} viewBox="-3.75 -3.75 200 200" accessible={false}>
      <Path fill={colors.paper} d="M148.882 43.618l-47.368-5.263-57.895 5.263L38.355 96.25l5.263 52.632 52.632 6.579 52.632-6.579 5.263-53.947z" />
      <Path fill={colors.googleCalendarInk} d="M65.211 125.276c-3.934-2.658-6.658-6.539-8.145-11.671l9.132-3.763c.829 3.158 2.276 5.605 4.342 7.342 2.053 1.737 4.553 2.592 7.474 2.592 2.987 0 5.553-.908 7.697-2.724s3.224-4.132 3.224-6.934c0-2.868-1.132-5.211-3.395-7.026s-5.105-2.724-8.5-2.724h-5.276v-9.039H76.5c2.921 0 5.382-.789 7.382-2.368s3-3.737 3-6.487c0-2.447-.895-4.395-2.684-5.855s-4.053-2.197-6.803-2.197c-2.684 0-4.816.711-6.395 2.145s-2.724 3.197-3.447 5.276l-9.039-3.763c1.197-3.395 3.395-6.395 6.618-8.987s7.342-3.895 12.342-3.895c3.697 0 7.026.711 9.974 2.145s5.263 3.421 6.934 5.947c1.671 2.539 2.5 5.382 2.5 8.539 0 3.224-.776 5.947-2.329 8.184s-3.461 3.947-5.724 5.145v.539c2.987 1.25 5.421 3.158 7.342 5.724s2.868 5.632 2.868 9.211-.908 6.776-2.724 9.579-4.329 5.013-7.513 6.618c-3.197 1.605-6.789 2.421-10.776 2.421-4.618.013-8.881-1.316-12.815-3.974zM121.25 79.961l-9.974 7.25-5.013-7.605 17.987-12.974h6.895v61.197h-9.895z" />
      <Path fill={colors.googleRed} d="M148.882 196.25l47.368-47.368-23.684-10.526-23.684 10.526-10.526 23.684z" />
      <Path fill={colors.googleGreen} d="M33.092 172.566l10.526 23.684h105.263v-47.368H43.618z" />
      <Path fill={colors.googleBlue} d="M12.039-3.75C3.316-3.75-3.75 3.316-3.75 12.039v136.842l23.684 10.526 23.684-10.526V43.618h105.263l10.526-23.684L148.882-3.75z" />
      <Path fill={colors.googleGreenDeep} d="M-3.75 148.882v31.579c0 8.724 7.066 15.789 15.789 15.789h31.579v-47.368z" />
      <Path fill={colors.googleYellow} d="M148.882 43.618v105.263h47.368V43.618l-23.684-10.526z" />
      <Path fill={colors.googleBlueDeep} d="M196.25 43.618V12.039c0-8.724-7.066-15.789-15.789-15.789h-31.579v47.368z" />
    </Svg>
  );
}

/** Apple's icon, which shows today: the weekday in red over the day. */
function AppleCalendar() {
  const now = new Date();
  return (
    <View style={styles.apple} accessible={false} importantForAccessibility="no-hide-descendants">
      <Text role="calendarWeekday" tone="danger" allowFontScaling={false}>
        {now.toLocaleDateString(guestTag(), { weekday: "short" }).replace(".", "").toUpperCase()}
      </Text>
      <Text role="calendarDay" allowFontScaling={false}>{now.getDate()}</Text>
    </View>
  );
}

/** Outlook's icon: the white O on its blue square, over the calendar's tiles. */
function Outlook() {
  return (
    <Svg width={SIZE} height={SIZE} viewBox="0 0 32 32" accessible={false}>
      <Rect x={9} y={3} width={21} height={26} rx={2} fill={colors.outlookBlue} />
      <Path d="M9 10h7V3h-5a2 2 0 0 0-2 2z" fill={colors.outlookDeep} />
      <Rect x={16} y={3} width={7} height={7} fill={colors.outlookBlue} />
      <Path d="M23 3h5a2 2 0 0 1 2 2v5h-7z" fill={colors.outlookSky} />
      <Rect x={9} y={10} width={7} height={7} fill={colors.outlookNight} />
      <Rect x={16} y={10} width={7} height={7} fill={colors.outlookDeep} />
      <Rect x={23} y={10} width={7} height={7} fill={colors.outlookBlue} />
      <Path d="M9 17l10.5 6L30 17v10a2 2 0 0 1-2 2H11a2 2 0 0 1-2-2z" fill={colors.outlookSky} />
      <Path d="M9 17v10a2 2 0 0 0 2 2h17a2 2 0 0 0 1.4-.6z" fill={colors.outlookBlue} />
      <G>
        <Rect x={2} y={9} width={15} height={15} rx={2} fill={colors.outlookFront} />
        <Path fillRule="evenodd" fill={colors.paper} d="M9.5 12.2c-2.5 0-4.1 1.8-4.1 4.35s1.6 4.25 4 4.25 4.1-1.75 4.1-4.35-1.55-4.25-4-4.25zm0 1.75c1.3 0 2.05 1 2.05 2.55S10.8 19.05 9.45 19.05s-2.05-1.05-2.05-2.55.75-2.55 2.1-2.55z" />
      </G>
    </Svg>
  );
}

export function CalendarMark({ of }: { of: "google" | "apple" | "outlook" }) {
  if (of === "google") return <GoogleCalendar />;
  return of === "apple" ? <AppleCalendar /> : <Outlook />;
}

const styles = StyleSheet.create({
  apple: { width: SIZE, height: SIZE, borderRadius: radius.sm, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.paper, alignItems: "center", justifyContent: "center" },
});
