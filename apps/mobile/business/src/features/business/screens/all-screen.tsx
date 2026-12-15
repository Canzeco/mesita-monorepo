import { useRouter, type Href } from "expo-router";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";

import { StatusBox } from "@/components/badges";
import { Icon, type IconName } from "@/components/icon";
import { Text } from "@/components/text";
import { businessColors as colors, radius, space } from "@/theme";

import { placeHref, TAB_META } from "../access/menu";
import { useBusinessIdentity } from "../access/queries";
import { useBusinessT } from "../access/words";
import { PageHead } from "../components/page-head";

// ALL PRODUCTS (web places/[id]/all, ProductCatalog.tsx; MESITA-3238,
// MESITA-5807): every Mesita Suite product, "available now" apart from
// "coming". A current product wears an ink glyph on the grey chip and a
// chevron, because it opens its page in the phone menu; a coming one a quiet
// glyph in a dashed outline and a grey "Coming" box, and it never opens. The
// words come from the console catalogs (`all.*`); product names stay English.
// It reads nothing from the server.

type Current = {
  key: "profile" | "premier" | "payments" | "reservations";
  label: string;
  icon: IconName;
  href: (placeId: string) => string;
};

// Reservations is a section of General on the web (placeTabHref → general#reservations).
const CURRENT: Current[] = [
  {
    key: "profile",
    label: TAB_META.profile.label,
    icon: TAB_META.profile.icon,
    href: (id) => placeHref(id, "profile"),
  },
  {
    key: "premier",
    label: TAB_META.premier.label,
    icon: TAB_META.premier.icon,
    href: (id) => placeHref(id, "premier"),
  },
  {
    key: "payments",
    label: TAB_META.payments.label,
    icon: TAB_META.payments.icon,
    href: (id) => placeHref(id, "payments"),
  },
  {
    key: "reservations",
    label: "Reservations",
    icon: "calendar-check",
    href: (id) => placeHref(id, "general"),
  },
];

// The phone has no radio, shopping-bag, calculator or monitor glyph: the
// nearest lucide twins in icon-nodes.ts stand in.
const FUTURE: { key: string; name: string; icon: IconName }[] = [
  { key: "smartMenu", name: "Smart Menu", icon: "book-open" },
  { key: "expressWebsite", name: "Express Website", icon: "globe" },
  { key: "capital", name: "Mesita Capital", icon: "banknote" },
  { key: "marketingAgent", name: "Marketing Agent", icon: "sparkles" },
  { key: "answeringAgent", name: "Answering Agent", icon: "message-circle" },
  { key: "orders", name: "Orders Management", icon: "receipt-text" },
  {
    key: "reservationsManagement",
    name: "Reservations Management",
    icon: "calendar-days",
  },
  { key: "crm", name: "Mesita CRM", icon: "users" },
  { key: "terminal", name: "Mesita Terminal", icon: "card" },
  { key: "pos", name: "Mesita POS", icon: "layout-grid" },
];

function SectionHead({
  title,
  about,
  count,
}: {
  title: string;
  about: string;
  count: number;
}) {
  return (
    <View style={styles.sectionHead}>
      <View style={styles.titleRow}>
        <Text role="heading" accessibilityRole="header">
          {title}
        </Text>
        <Text role="small" tone="muted">
          {count}
        </Text>
      </View>
      <Text role="small" tone="muted">
        {about}
      </Text>
    </View>
  );
}

function Glyph({ icon, coming }: { icon: IconName; coming?: boolean }) {
  return (
    <View
      style={[styles.glyph, coming ? styles.glyphComing : styles.glyphCurrent]}
    >
      <Icon name={icon} size={20} color={coming ? colors.muted : colors.ink} />
    </View>
  );
}

export function AllScreen({ placeId }: { placeId: string }) {
  const router = useRouter();
  const flags = useBusinessIdentity().data?.flags;
  const t = useBusinessT(flags?.business_language === true);
  return (
    <ScrollView style={styles.page} contentContainerStyle={styles.content}>
      <PageHead
        title={TAB_META.all.label}
        sub={t(`tabs.${TAB_META.all.line}`)}
      />
      <View style={styles.section}>
        <SectionHead
          title={t("all.currentTitle")}
          about={t("all.currentAbout")}
          count={CURRENT.length}
        />
        <View style={styles.card}>
          {CURRENT.map((p, i) => (
            <Pressable
              key={p.key}
              accessibilityRole="link"
              accessibilityLabel={p.label}
              onPress={() => router.push(p.href(placeId) as Href)}
              style={({ pressed }) => [
                styles.row,
                i > 0 && styles.divider,
                pressed && styles.pressed,
              ]}
            >
              <Glyph icon={p.icon} />
              <View style={styles.words}>
                <Text role="label">{p.label}</Text>
                <Text role="small" tone="muted">
                  {t(`all.current.${p.key}`)}
                </Text>
              </View>
              <Icon name="chevron-right" size={16} color={colors.muted} />
            </Pressable>
          ))}
        </View>
      </View>
      <View style={styles.section}>
        <SectionHead
          title={t("all.futureTitle")}
          about={t("all.futureAbout")}
          count={FUTURE.length}
        />
        <View style={styles.card}>
          {FUTURE.map((p, i) => (
            <View key={p.key} style={[styles.row, i > 0 && styles.divider]}>
              <Glyph icon={p.icon} coming />
              <View style={styles.words}>
                <View style={styles.nameRow}>
                  <Text role="label">{p.name}</Text>
                  <StatusBox
                    status={{ label: t("all.coming"), tone: "grey" }}
                  />
                </View>
                <Text role="small" tone="muted">
                  {t(`all.future.${p.key}`)}
                </Text>
              </View>
            </View>
          ))}
        </View>
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.page },
  content: {
    padding: space.lg,
    paddingTop: space.xl,
    paddingBottom: space.xxl,
    gap: space.xl,
  },
  section: { gap: space.lg },
  sectionHead: { gap: space.xs },
  titleRow: { flexDirection: "row", alignItems: "baseline", gap: space.sm },
  card: {
    backgroundColor: colors.paper,
    borderRadius: radius["2xl"],
    borderWidth: 1,
    borderColor: colors.border,
    overflow: "hidden",
  },
  row: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: space.md,
    padding: space.lg,
  },
  divider: {
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
  },
  pressed: { backgroundColor: colors.fill },
  words: { flex: 1, minWidth: 0, gap: 2 },
  nameRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    gap: space.sm,
  },
  glyph: {
    width: 40,
    height: 40,
    borderRadius: radius.xl,
    alignItems: "center",
    justifyContent: "center",
  },
  glyphCurrent: { backgroundColor: colors.fill },
  glyphComing: {
    borderWidth: 1,
    borderStyle: "dashed",
    borderColor: colors.border,
  },
});
