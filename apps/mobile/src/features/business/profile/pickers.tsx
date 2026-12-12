import { useMemo, useState } from "react";
import { FlatList, Pressable, SectionList, StyleSheet, TextInput, View } from "react-native";

import { Icon } from "@/components/icon";
import { Sheet } from "@/components/sheet";
import { Text } from "@/components/text";
import { businessColors as colors, maxFontSizeMultiplier, pressedStyle, radius, space } from "@/theme";

import type { BusinessT } from "../access/words";
import type { FamilyOption, TagFacet, TagOption } from "./api";

/** The chips a picker field shows, then Edit / Add, or its empty line. */
export function ChipsField({ chips, addLabel, empty, disabled, onEdit }: { chips: string[]; addLabel: string; empty?: string; disabled?: boolean; onEdit: () => void }) {
  return (
    <View style={styles.chipsWrap}>
      <View style={styles.chips}>
        {chips.map((c) => (
          <View key={c} style={styles.chip}>
            <Text role="chip">{c}</Text>
          </View>
        ))}
        <Pressable accessibilityRole="button" disabled={disabled} onPress={onEdit} style={({ pressed }) => [styles.add, pressed && pressedStyle, disabled && styles.off]}>
          <Icon name={chips.length ? "pencil" : "plus"} size={14} />
          <Text role="chipBold">{chips.length ? "Edit" : addLabel}</Text>
        </Pressable>
      </View>
      {chips.length === 0 && empty ? (
        <Text role="caption" tone="muted">
          {empty}
        </Text>
      ) : null}
    </View>
  );
}

function Head({ title, line, query, onQuery, placeholder, onClose }: { title: string; line: string; query: string; onQuery: (q: string) => void; placeholder: string; onClose: () => void }) {
  return (
    <View style={styles.head}>
      <View style={styles.titleRow}>
        <View style={styles.flex}>
          <Text role="title">{title}</Text>
          <Text role="small" tone="muted">
            {line}
          </Text>
        </View>
        <Pressable accessibilityRole="button" accessibilityLabel="Close" onPress={onClose} style={styles.close}>
          <Icon name="x" size={22} />
        </Pressable>
      </View>
      <View style={styles.search}>
        <Icon name="search" size={16} color={colors.muted} />
        <TextInput
          value={query}
          onChangeText={onQuery}
          placeholder={placeholder}
          placeholderTextColor={colors.muted}
          maxFontSizeMultiplier={maxFontSizeMultiplier}
          style={styles.input}
          autoCorrect={false}
          accessibilityLabel={placeholder}
        />
      </View>
    </View>
  );
}

function Row({ label, on, off, onPress }: { label: string; on: boolean; off: boolean; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="checkbox"
      accessibilityState={{ checked: on, disabled: off }}
      disabled={off}
      onPress={onPress}
      style={({ pressed }) => [styles.row, pressed && pressedStyle, off && styles.off]}
    >
      <View style={[styles.box, on && styles.boxOn]}>{on ? <Icon name="check" size={14} color={colors.onBusiness} /> : null}</View>
      <Text role="body" numberOfLines={1} style={styles.flex}>
        {label}
      </Text>
    </Pressable>
  );
}

function toggle(value: string[], slug: string, max: number): string[] {
  if (value.includes(slug)) return value.filter((s) => s !== slug);
  return value.length < max ? [...value, slug] : value;
}

/** Select families (web PlaceFamilyPicker): search, the twenty-five, the limit. */
export function FamiliesSheet({ open, onClose, families, value, max, onChange, t }: { open: boolean; onClose: () => void; families: FamilyOption[]; value: string[]; max: number; onChange: (v: string[]) => void; t: BusinessT }) {
  const [query, setQuery] = useState("");
  const q = query.trim().toLowerCase();
  const visible = q ? families.filter((f) => f.label.toLowerCase().includes(q) || f.slug.toLowerCase().includes(q)) : families;
  const close = () => {
    setQuery("");
    onClose();
  };
  return (
    <Sheet open={open} onClose={close} flush>
      <Head title={t("profile.familiesTitle")} line={t("profile.familiesLine", { count: value.length, max })} query={query} onQuery={setQuery} placeholder={t("profile.familiesSearch")} onClose={close} />
      <FlatList
        data={visible}
        keyExtractor={(f) => f.slug}
        keyboardShouldPersistTaps="handled"
        ListEmptyComponent={<Text role="small" tone="muted" style={styles.none}>{t("profile.familiesNoMatch")}</Text>}
        renderItem={({ item }) => {
          const on = value.includes(item.slug);
          return <Row label={item.label} on={on} off={!on && value.length >= max} onPress={() => onChange(toggle(value, item.slug, max))} />;
        }}
      />
      <Done onPress={close} />
    </Sheet>
  );
}

/** A tag as the reader's language names it. */
export function tagLabel(tag: TagOption, lng: string): string {
  return lng.startsWith("es") && tag.label_es ? tag.label_es : tag.label_en;
}

/** Select tags (web PlaceTagsPicker): grouped by facet under sticky headers. */
export function TagsSheet({ open, onClose, tags, facets, value, max, onChange, lng, t }: { open: boolean; onClose: () => void; tags: TagOption[]; facets: TagFacet[]; value: string[]; max: number; onChange: (v: string[]) => void; lng: string; t: BusinessT }) {
  const [query, setQuery] = useState("");
  const q = query.trim().toLowerCase();
  const sections = useMemo(() => {
    const byFacet = new Map<string, TagOption[]>();
    for (const tag of [...tags].sort((a, b) => a.sort_order - b.sort_order)) {
      if (q && !tag.label_en.toLowerCase().includes(q) && !tag.label_es.toLowerCase().includes(q) && !tag.slug.includes(q)) continue;
      byFacet.set(tag.facet, [...(byFacet.get(tag.facet) ?? []), tag]);
    }
    return facets
      .map((f) => ({ title: lng.startsWith("es") && f.label_es ? f.label_es : f.label_en, key: f.slug, data: byFacet.get(f.slug) ?? [] }))
      .filter((s) => s.data.length > 0);
  }, [tags, facets, q, lng]);
  const close = () => {
    setQuery("");
    onClose();
  };
  return (
    <Sheet open={open} onClose={close} flush>
      <Head title={t("profile.tagsTitle")} line={t("profile.tagsLine", { count: value.length, max })} query={query} onQuery={setQuery} placeholder={t("profile.tagsSearch")} onClose={close} />
      <SectionList
        sections={sections}
        keyExtractor={(tag) => tag.slug}
        stickySectionHeadersEnabled
        keyboardShouldPersistTaps="handled"
        ListEmptyComponent={<Text role="small" tone="muted" style={styles.none}>{t("profile.tagsNoMatch")}</Text>}
        renderSectionHeader={({ section }) => (
          <View style={styles.facet}>
            <Text role="tag" tone="muted">
              {section.title}
            </Text>
          </View>
        )}
        renderItem={({ item }) => {
          const on = value.includes(item.slug);
          return <Row label={tagLabel(item, lng)} on={on} off={!on && value.length >= max} onPress={() => onChange(toggle(value, item.slug, max))} />;
        }}
      />
      <Done onPress={close} />
    </Sheet>
  );
}

function Done({ onPress }: { onPress: () => void }) {
  return (
    <View style={styles.foot}>
      <Pressable accessibilityRole="button" onPress={onPress} style={({ pressed }) => [styles.done, pressed && pressedStyle]}>
        <Text role="button" style={styles.doneText}>
          Done
        </Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  chipsWrap: { gap: space.sm },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
  chip: { borderRadius: radius.full, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.fillSoft, paddingHorizontal: 10, paddingVertical: 4 },
  add: { flexDirection: "row", alignItems: "center", gap: 4, borderRadius: radius.full, borderWidth: 1, borderColor: colors.border, paddingHorizontal: 10, paddingVertical: 4, minHeight: 32 },
  off: { opacity: 0.4 },
  head: { padding: space.lg, gap: space.md, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
  titleRow: { flexDirection: "row", alignItems: "flex-start", gap: space.md },
  flex: { flex: 1, minWidth: 0 },
  close: { width: 44, height: 44, alignItems: "center", justifyContent: "center", marginTop: -10, marginRight: -10 },
  search: { flexDirection: "row", alignItems: "center", gap: space.sm, height: 44, paddingHorizontal: space.md, borderRadius: radius.xl, backgroundColor: colors.fill },
  input: { flex: 1, color: colors.ink },
  row: { flexDirection: "row", alignItems: "center", gap: space.md, minHeight: 48, paddingHorizontal: space.lg },
  box: { width: 22, height: 22, borderRadius: 6, borderWidth: 1.5, borderColor: colors.border, alignItems: "center", justifyContent: "center" },
  boxOn: { backgroundColor: colors.business, borderColor: colors.business },
  facet: { backgroundColor: colors.paper, paddingHorizontal: space.lg, paddingVertical: space.sm, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
  none: { padding: space.lg },
  foot: { padding: space.lg, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
  done: { height: 48, borderRadius: radius.full, backgroundColor: colors.business, alignItems: "center", justifyContent: "center" },
  doneText: { color: colors.onBusiness },
});
