import { useRouter, type Href } from "expo-router";
import { StyleSheet, View } from "react-native";

import { space } from "@/theme";

import { ADMIN_VIEWS, adminHref, type AdminView } from "../access/menu";
import { Pill } from "../components/pill";
import { SelectPill } from "../components/select-pill";

// Admin's sub-pages (the web's AdminTabs at phone width, MESITA-7260): the
// ink select names the open one and moves to the others, as Activity's.
// Lifecycle has no row of its own: it is under States, whose two pages are
// a smaller row (the web's StatesTabs, MESITA-7564). Team wears the count of
// requests that wait.

const LABEL: Record<AdminView, string> = { scores: "Ranking", rush: "Rush", status: "States", lifecycle: "States", actions: "Actions", sources: "Sources", team: "Team", data: "Data" };

/** The views with a row in the select: every one but Lifecycle. */
const PILLS = ADMIN_VIEWS.filter((v) => v !== "lifecycle");

/** The view a link names, or the first (Admin with no sub-page). */
export function adminViewOf(raw: string | string[] | undefined): AdminView {
  const v = Array.isArray(raw) ? raw[0] : raw;
  return (ADMIN_VIEWS as readonly string[]).includes(v ?? "") ? (v as AdminView) : "scores";
}

export function AdminTabs({ placeId, view, waiting }: { placeId: string; view: AdminView; waiting: number }) {
  const router = useRouter();
  const lit: AdminView = view === "lifecycle" ? "status" : view;
  const label = (k: AdminView) => (k === "team" && waiting > 0 ? `${LABEL[k]} (${waiting})` : LABEL[k]);
  return <SelectPill dark label="Admin page" value={lit} options={PILLS.map((k) => [k, label(k)] as const)} onPick={(k) => router.replace(adminHref(placeId, k) as Href)} />;
}

/** States' two pages: the List and the Lifecycle. */
export function StatesTabs({ placeId, view }: { placeId: string; view: "status" | "lifecycle" }) {
  const router = useRouter();
  const tabs = [
    ["status", "List"],
    ["lifecycle", "Lifecycle"],
  ] as const;
  return (
    <View style={styles.row} accessibilityLabel="States">
      {tabs.map(([k, word]) => (
        <Pill key={k} label={word} primary={k === view} onPress={() => k !== view && router.replace(adminHref(placeId, k) as Href)} />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", gap: space.sm },
});
