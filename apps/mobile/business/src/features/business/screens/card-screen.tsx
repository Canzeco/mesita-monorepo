import { ScrollView, StyleSheet } from "react-native";

import { businessColors as colors, space } from "@/theme";

import { TAB_META } from "../access/menu";
import { useBusinessIdentity } from "../access/queries";
import { useBusinessT } from "../access/words";
import { PageHead } from "../components/page-head";
import { PlainCard } from "../components/settings-card";

/** CARD (web-business places/[id]/card, MESITA-7758): the place's own Mesita
 *  card. Nothing is built, so the page says it is not available yet and offers
 *  nothing. The frame sends its address to Customers while the switch is off. */
export function CardScreen() {
  const t = useBusinessT(useBusinessIdentity().data?.flags.business_language === true);
  const meta = TAB_META.card;
  return (
    <ScrollView style={styles.page} contentContainerStyle={styles.body}>
      <PageHead title={meta.label} sub={t(`tabs.${meta.line}`)} />
      <PlainCard title={t("tabs.cardSoonTitle")} sub={t("tabs.cardSoonBody")} />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.page },
  body: { padding: space.lg, paddingTop: space.xl, paddingBottom: space.xxl, gap: space.lg },
});
