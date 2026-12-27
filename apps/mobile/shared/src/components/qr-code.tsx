import { View } from "react-native";
import QRCode from "react-native-qrcode-svg";

import { colors } from "@/theme";

/** A QR in ink on paper, with its spoken label and no frame: each screen keeps
 *  its own (the visits card, Pay Bill, Business's counter sheet). `ecl` is how
 *  much of it can be covered and still read; the library's default is M. */
export function QrCode({ value, size, label, ecl }: { value: string; size: number; label: string; ecl?: "L" | "M" | "Q" | "H" }) {
  return (
    <View accessible accessibilityRole="image" accessibilityLabel={label}>
      <QRCode value={value} size={size} ecl={ecl} color={colors.ink} backgroundColor={colors.paper} />
    </View>
  );
}
