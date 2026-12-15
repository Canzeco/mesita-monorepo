import { Text as NativeText, type TextProps } from "react-native";

import { usePalette } from "@/components/palette";
import { maxFontSizeMultiplier, type as roles, type Palette } from "@/theme";

type Props = Omit<TextProps, "role"> & { role?: keyof typeof roles; tone?: keyof Palette };

// includeFontPadding: the web draws no extra padding above and below a
// line; Android does unless told not to.
export function Text({ role = "body", tone = "ink", style, ...props }: Props) {
  const palette = usePalette();
  return (
    <NativeText
      maxFontSizeMultiplier={maxFontSizeMultiplier}
      {...props}
      style={[roles[role], { color: palette[tone], includeFontPadding: false }, style]}
    />
  );
}
