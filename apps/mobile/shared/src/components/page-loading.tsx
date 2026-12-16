import { StyleSheet, View } from "react-native";

import { Spinner } from "@/components/spinner";
import { usePalette } from "@/components/palette";

/** A WHOLE PAGE THAT HAS NOTHING YET (Pato, MESITA-7143: Social "shows
 *  nothing while it first loads: show a spinner"): the spinner in the middle.
 *  Never one page-sized grey block. A page that knows its shape draws that
 *  shape in Skeletons instead. */
export function PageLoading() {
  const palette = usePalette();
  return (
    <View style={[styles.page, { backgroundColor: palette.paper }]}>
      <Spinner size="lg" />
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, alignItems: "center", justifyContent: "center" },
});
