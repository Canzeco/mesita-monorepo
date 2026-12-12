import { StyleSheet, View } from "react-native";

import { SectionCard } from "@/components/section-card";
import { Text } from "@/components/text";
import { businessColors as colors, radius, space } from "@/theme";

import { Pill } from "../components/pill";
import type { AdminPlace } from "./api";

// Visiting hours, titled "Rush table" (web-business VisitingHoursCard.tsx,
// MESITA-5287, 5364, 5375): staff only. When guests come, hour by hour, in
// Rush units: every place has 1,680 a week on its open hours, 10 is a
// normal hour. Read-only; Create and Deep Update build it. Hours run down
// and days across, so it fits a phone with no sideways scroll. The method
// is a graphic: both chips show, the one used is filled, red for Google,
// green for the LLM.

const DAYS = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"] as const;
const HOURS = Array.from({ length: 24 }, (_, h) => h);
const METHODS = [
  { key: "google", label: "Google", fill: colors.danger, detail: "Measured: real visits from Google Maps Popular Times." },
  { key: "model", label: "LLM", fill: colors.bonusInk, detail: "Guessed: an LLM inferred it from the place's profile. Not measured." },
] as const;
const DOW: Record<string, number> = { sunday: 0, monday: 1, tuesday: 2, wednesday: 3, thursday: 4, friday: 5, saturday: 6 };

type Table = { source: string; at: string };

/** place_profiles.visiting_hours: its method and date, or null when the
 *  place has none (or a malformed one). */
function readTable(raw: unknown): Table | null {
  if (!raw || typeof raw !== "object") return null;
  const t = raw as { source?: unknown; at?: unknown; share?: unknown };
  if (typeof t.source !== "string" || typeof t.at !== "string") return null;
  if (!t.share || typeof t.share !== "object") return null;
  const share = t.share as Record<string, unknown>;
  for (const d of DAYS) {
    const day = share[d];
    if (!Array.isArray(day) || day.length !== HOURS.length || !day.every((v) => typeof v === "number")) return null;
  }
  return { source: t.source, at: t.at };
}

/** place_profiles.visiting_weights: 168 Rush units, index dow*24 + hour, dow 0 = Sunday. */
function readRush(raw: unknown): number[] | null {
  return Array.isArray(raw) && raw.length === 168 && raw.every((v) => typeof v === "number") ? (raw as number[]) : null;
}

/** Any day with at least one range: the place has opening hours. */
function hasHours(raw: unknown): boolean {
  return !!raw && typeof raw === "object" && Object.values(raw as Record<string, unknown>).some((v) => Array.isArray(v) && v.length > 0);
}

/** Rush units, whole above 10 and one decimal below. */
const units = (v: number) => (v >= 10 ? v.toFixed(0) : v.toFixed(1));

export function RushTableCard({ place, onRetry }: { place: AdminPlace; onRetry: () => void }) {
  const table = readTable(place.visiting_hours);
  const weights = readRush(place.visiting_weights);
  const peak = weights ? Math.max(...weights, 0) : 0;
  const used = table ? METHODS.find((m) => m.key === table.source) : undefined;
  return (
    <SectionCard
      icon="users"
      title="Rush table"
      subtitle="When guests come, hour by hour. Every place has 1,680 Rush units a week, all on its open hours. Not opening hours."
    >
      {weights ? (
        <>
          <View style={styles.methods}>
            <Text role="label">What method?</Text>
            {METHODS.map((m) => {
              const on = table?.source === m.key;
              return (
                <View key={m.key} style={[styles.method, on ? { backgroundColor: m.fill, borderColor: m.fill } : null]}>
                  <Text role="strong" tone={on ? "onInk" : "muted"}>
                    {m.label}
                  </Text>
                </View>
              );
            })}
          </View>
          <Text role="small" tone="muted">
            {table
              ? `${used?.detail ?? table.source} Updated ${table.at.slice(0, 10)}.`
              : "Neither yet: every open hour holds the same. Built when a place is created and on every Deep Update."}
          </Text>
          <View accessibilityLabel="Rush units by hour and day">
            <View style={styles.row}>
              <Text role="caption" tone="muted" style={styles.hourHead}>
                Hour
              </Text>
              {DAYS.map((d) => (
                <Text key={d} role="caption" tone="muted" style={styles.dayHead}>
                  {d.slice(0, 1).toUpperCase() + d.slice(1, 3)}
                </Text>
              ))}
            </View>
            {HOURS.map((h) => (
              <View key={h} style={styles.row}>
                <Text role="caption" tone="muted" style={styles.hourHead}>
                  {String(h).padStart(2, "0")}
                </Text>
                {DAYS.map((d) => {
                  const v = weights[DOW[d] * 24 + h];
                  return (
                    <View key={d} style={styles.cell}>
                      {/* The busier the hour, the darker the cell (0–35% ink). */}
                      <View style={[StyleSheet.absoluteFill, styles.ink, { opacity: peak > 0 ? (v / peak) * 0.35 : 0 }]} />
                      <Text role="caption" tone={v > 0 ? "ink" : "muted"} style={styles.nums}>
                        {v > 0 ? units(v) : "–"}
                      </Text>
                    </View>
                  );
                })}
              </View>
            ))}
          </View>
          <Text role="caption" tone="muted">
            The week adds up to 1,680. A dash is a closed hour: what Google or the LLM saw there moves to the open hours.
          </Text>
        </>
      ) : hasHours(place.hours) ? (
        <View style={styles.failed} accessibilityRole="alert">
          <Text role="small">The Rush table didn&apos;t load.</Text>
          <View style={styles.start}>
            <Pill label="Try again" onPress={onRetry} />
          </View>
        </View>
      ) : (
        <Text role="small" tone="muted">
          No opening hours, so the place reads as closed all the time.
        </Text>
      )}
    </SectionCard>
  );
}

const styles = StyleSheet.create({
  methods: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: space.md },
  method: { borderRadius: radius.full, borderWidth: 1, borderColor: colors.border, paddingHorizontal: 20, paddingVertical: space.sm },
  row: { flexDirection: "row", gap: 2, marginBottom: 2 },
  hourHead: { width: 32, alignSelf: "center" },
  dayHead: { flex: 1, textAlign: "center" },
  cell: { flex: 1, borderRadius: radius.md, overflow: "hidden", paddingVertical: 4, alignItems: "center", justifyContent: "center" },
  ink: { backgroundColor: colors.ink },
  nums: { fontVariant: ["tabular-nums"] },
  failed: { gap: space.sm },
  start: { flexDirection: "row" },
});
