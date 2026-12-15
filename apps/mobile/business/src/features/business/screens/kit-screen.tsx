import { Redirect } from "expo-router";
import { useState } from "react";
import { ScrollView, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { CardBadge, CashBadge, CreditBadge, GuestAvatar, MethodBadges, StatusBox, VisitBadge, VoucherBadge } from "@/components/badges";
import { DataTable, type Column } from "@/components/data-table";
import { DetailSheet } from "@/components/detail-sheet";
import { FilterBanner } from "@/components/filter-banner";
import { OlderButton } from "@/components/older-button";
import { CopyButton, OpenLink, ReadField } from "@/components/read-field";
import { SaveBar } from "@/components/save-bar";
import { SectionCard } from "@/components/section-card";
import { SplitBar } from "@/components/split-bar";
import { StatGrid } from "@/components/stat-grid";
import { Steps } from "@/components/steps";
import { Switch } from "@/components/switch";
import { Text } from "@/components/text";
import { TextArea } from "@/components/text-area";
import { TwoTapButton } from "@/components/two-tap-button";
import { PAIR_STATES_ON } from "@/lib/pair-state";
import { businessColors as colors, space } from "@/theme";

type Row = { id: string; guest: string; voucher: string; when: string; paid: string; status: "Paid" | "Refunded" };

const ROWS: Row[] = [
  { id: "#K7Q2ZP", guest: "Ana López", voucher: "Medium", when: "21 Nov, 14:32", paid: "MX$500", status: "Paid" },
  { id: "#M3X9TR", guest: "Luis Pérez", voucher: "Small", when: "20 Nov, 09:10", paid: "MX$200", status: "Refunded" },
];

const COLUMNS: Column<Row>[] = [
  {
    key: "guest",
    label: "Guest",
    width: 168,
    cell: (r) => (
      <View style={styles.guest}>
        <GuestAvatar photo={null} instagram={r.status === "Paid"} />
        <Text role="small" numberOfLines={1} style={styles.flex}>
          {r.guest}
        </Text>
      </View>
    ),
  },
  { key: "voucher", label: "Voucher", width: 120, cell: (r) => <VoucherBadge name={r.voucher} /> },
  { key: "when", label: "When", width: 120, cell: (r) => r.when },
  { key: "paid", label: "Paid", width: 96, numeric: true, cell: (r) => r.paid },
  { key: "id", label: "ID", width: 96, mono: true, cell: (r) => r.id },
  { key: "status", label: "Status", width: 110, cell: (r) => <StatusBox status={{ label: r.status, tone: r.status === "Paid" ? "green" : "grey" }} /> },
];

/** Every piece of the Business kit, drawn once with sample rows, for
 *  `pnpm shot /kit` (MESITA-6350). Nothing here reads or writes. Dev and
 *  simulator builds only; any other build goes Home. */
export function KitScreen() {
  return PAIR_STATES_ON ? <Kit /> : <Redirect href="/" />;
}

function Kit() {
  const insets = useSafeAreaInsets();
  const [on, setOn] = useState(true);
  const [note, setNote] = useState("Tacos al pastor since 1987.");
  const [open, setOpen] = useState(false);
  return (
    <ScrollView style={styles.page} contentContainerStyle={[styles.body, { paddingTop: insets.top + space.lg, paddingBottom: insets.bottom + space.xxl }]}>
      <Text role="title">Business kit</Text>
      <Steps labels={["Find", "Add", "Claim"]} current={1} />
      <StatGrid
        stats={[
          { label: "Customers", value: "128" },
          { label: "Visits", value: "342" },
          { label: "Spent", value: "MX$48,200", wide: true },
        ]}
      />
      <FilterBanner sentence="Showing Ana López" onClear={() => undefined} />
      <DataTable columns={COLUMNS} rows={ROWS} rowKey={(r) => r.id} groups={[{ label: "Purchase", span: 3 }, { label: "", span: 2 }]} fresh={new Set(["#K7Q2ZP"])} onRowPress={() => setOpen(true)} />
      <OlderButton loading={false} error="Older rows didn't load." onPress={() => undefined} />
      <View style={styles.wrap}>
        <VisitBadge status={{ label: "Paid", tone: "green" }} />
        <CreditBadge kind="gift" />
        <CreditBadge kind="spend" />
        <CardBadge />
        <CashBadge />
        <MethodBadges card cash credit />
      </View>
      <SectionCard icon="ticket" title="Buy Credits" subtitle="2 of 3 on" right={<Switch on={on} onPress={() => setOn(!on)} label="Small" />}>
        <SplitBar
          title="What the guest paid"
          total="MX$500"
          parts={[
            { label: "Place", cents: 47500, amount: "MX$475", tone: "place" },
            { label: "Mesita", cents: 2500, amount: "MX$25", tone: "mesita", note: "5% fee" },
          ]}
          caption="Card, 21 Nov"
        />
      </SectionCard>
      <ReadField label="Google name" auto trailing={<OpenLink href="maps.google.com" />}>
        Tacos El Güero
      </ReadField>
      <ReadField label="Place ID" boxed={false} trailing={<CopyButton value="ChIJ123" />}>
        ChIJ123
      </ReadField>
      <TextArea label="Mesita presentation" value={note} onChange={setNote} max={500} rows={3} />
      <View style={styles.wrap}>
        <TwoTapButton label="Remove" danger onConfirm={() => undefined} />
        <TwoTapButton label="Make owner" onConfirm={() => undefined} />
      </View>
      <SaveBar dirty={2} names={["Basics", "Links"]} saving={false} saved={false} onDiscard={() => undefined} onSave={() => undefined} />
      <DetailSheet
        open={open}
        onClose={() => setOpen(false)}
        face={<GuestAvatar photo={null} size={40} />}
        title="Ana López"
        badge={<VoucherBadge name="Medium" />}
        sub="21 Nov, 14:32"
        figure="MX$500"
        lines={[
          { label: "Place share", value: "MX$475" },
          { label: "Mesita share", value: "MX$25" },
          { label: "Total", value: "MX$500", strong: true, rule: true },
        ]}
        actions={[{ label: "Customer card", icon: "user", onPress: () => setOpen(false) }]}
        id="Purchase #K7Q2ZP"
      />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.page },
  body: { paddingHorizontal: space.lg, gap: space.lg },
  wrap: { flexDirection: "row", flexWrap: "wrap", gap: space.sm, alignItems: "center" },
  guest: { flexDirection: "row", alignItems: "center", gap: space.sm },
  flex: { flex: 1 },
});
