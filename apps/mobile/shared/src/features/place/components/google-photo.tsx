import { Image } from "expo-image";
import { StyleSheet, View, type StyleProp, type ViewStyle } from "react-native";

import { Icon } from "@/components/icon";
import { Skeleton } from "@/components/skeleton";
import { Text } from "@/components/text";
import { useT } from "@/lib/i18n/useT";
import { colors, radius, space } from "@/theme";

/** Google's photo of a place, with its author on it, which Google requires. */
export function GooglePhoto({ url, author, loading, style }: { url: string | null; author: string | null; loading: boolean; style: StyleProp<ViewStyle> }) {
  const t = useT();
  if (loading) return <Skeleton style={[styles.box, style]} />;
  return (
    <View style={[styles.box, styles.empty, style]}>
      {url ? <Image source={url} style={StyleSheet.absoluteFill} contentFit="cover" accessible={false} /> : <Icon name="store" size={32} strokeWidth={1.75} color={colors.muted} />}
      {url && author ? (
        <View style={styles.credit}>
          <Text role="caption" tone="onInk" numberOfLines={1}>{t("search.generate.photoBy", { author })}</Text>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  box: { overflow: "hidden" },
  empty: { backgroundColor: colors.fill, alignItems: "center", justifyContent: "center" },
  credit: { position: "absolute", left: space.sm, bottom: space.sm, maxWidth: "80%", paddingHorizontal: space.sm, paddingVertical: 2, borderRadius: radius.full, backgroundColor: colors.scrim },
});
