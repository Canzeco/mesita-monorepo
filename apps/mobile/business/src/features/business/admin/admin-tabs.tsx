import { useRouter, type Href } from "expo-router";
import { StyleSheet, View } from "react-native";

import { space } from "@/theme";

import { ADMIN_VIEWS, adminHref, type AdminView } from "../access/menu";
import type { BusinessT } from "../access/words";
import { Pill } from "../components/pill";
import type { SubPages } from "../components/sub-page-bar";

// Admin's sub-pages (MESITA-7260), in its header's bar as every page's
// (MESITA-7676). Lifecycle has no place of its own there: it is under States, whose two pages are
// a smaller row (the web's StatesTabs, MESITA-7564). Team wears the count of
// requests that wait.

const LABEL: Record<AdminView, string> = { scores: "Ranking", rush: "Rush", status: "States", lifecycle: "States", actions: "Actions", sources: "Sources", team: "Team", data: "Data" };

/** Each view's one line, the header's while it is open (MESITA-7690). */
const LINE: Record<AdminView, string> = { scores: "tabs.line.adminScores", rush: "tabs.line.adminRush", status: "tabs.line.adminStatus", lifecycle: "tabs.line.adminStatus", actions: "tabs.line.adminActions", sources: "tabs.line.adminSources", team: "tabs.line.adminTeam", data: "tabs.line.adminData" };

/** The views in the bar: every one but Lifecycle. */
const PILLS = ADMIN_VIEWS.filter((v) => v !== "lifecycle");

/** The view a link names, or the first (Admin with no sub-page). */
export function adminViewOf(raw: string | string[] | undefined): AdminView {
  const v = Array.isArray(raw) ? raw[0] : raw;
  return (ADMIN_VIEWS as readonly string[]).includes(v ?? "") ? (v as AdminView) : "scores";
}

/** Admin's sub-pages, for its header's bar; Team wears `waiting`. */
export function useAdminSubPages(placeId: string, view: AdminView, waiting: number, t: BusinessT): SubPages<AdminView> {
  const router = useRouter();
  return {
    label: "Admin page",
    value: view === "lifecycle" ? "status" : view,
    items: PILLS.map((k) => ({ key: k, label: LABEL[k], count: k === "team" ? waiting : 0, line: t(LINE[k]) })),
    onPick: (k) => router.replace(adminHref(placeId, k) as Href),
  };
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
