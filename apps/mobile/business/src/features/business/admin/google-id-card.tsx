import { useState } from "react";
import { Alert, Linking, StyleSheet, View } from "react-native";

import { Field } from "@/components/field";
import { CopyButton, ReadField } from "@/components/read-field";
import { SectionCard } from "@/components/section-card";
import { Text } from "@/components/text";
import { fontMono, space } from "@/theme";

import { Pill } from "../components/pill";
import { attempt } from "../payments/rules";
import { forgetPlaceGoogleId, setPlaceGoogleId, type AdminPlace } from "./api";

// web-business GoogleIdCard.tsx (MESITA-7107): the Google listing this place
// is tied to, what staff must look at when Google changed it, and the IDs it
// had before. The same words and the same one button. It asks for a new ID
// only when there is something to fix (MESITA-7715); Change ID opens the field.

type GoogleId = {
  past?: { id: string; retired_at: string }[];
  confirmed_at?: string | null;
  problem?: "gone" | "moved" | "taken" | null;
  candidate?: string | null;
  held_by?: { id: string; name: string } | null;
};

const mapsHref = (id: string) => `https://www.google.com/maps/place/?q=place_id:${encodeURIComponent(id)}`;
const utc = (iso: string) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : `${d.toISOString().slice(0, 16).replace("T", " ")} UTC`;
};

function problemWords(g: GoogleId): string | null {
  switch (g.problem) {
    case "gone":
      return "Google no longer knows this ID, and no single listing matches this place. Find it on Google and set its new ID.";
    case "moved":
      return "Google says this business moved to another listing. If it is the same business, use the new ID.";
    case "taken":
      return `Google's new ID for this place already belongs to ${g.held_by?.name ?? "another Mesita place"}. They are probably the same place twice. If this is the good one, disable the other, then set the new ID here; if not, disable this one.`;
    default:
      return null;
  }
}

export function GoogleIdCard({ place, refetch }: { place: AdminPlace; refetch: () => Promise<void> }) {
  const read = place.google_id && typeof place.google_id === "object" ? (place.google_id as GoogleId) : null;
  const g = read ?? {};
  const current = place.google_place_id ?? "";
  const [typed, setTyped] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const [changing, setChanging] = useState(false);
  const next = (typed ?? (g.candidate ?? "")).trim();
  const problem = problemWords(g);
  const asking = changing || Boolean(problem) || Boolean(g.candidate) || !current;

  async function save() {
    setBusy(true);
    setNote(null);
    const r = await attempt(setPlaceGoogleId(place.id, next));
    if (r.ok) {
      setTyped("");
      setChanging(false);
      await refetch();
    }
    setBusy(false);
    setNote(
      !r.ok
        ? { ok: false, text: r.error }
        : r.data.updated
          ? { ok: true, text: "Saved, and updated from Google." }
          : { ok: false, text: `Saved, but the update from Google failed: ${r.data.updateError ?? "try Fast Update"}` },
    );
  }

  async function forget(id: string) {
    setBusy(true);
    setNote(null);
    const r = await attempt(forgetPlaceGoogleId(place.id, id));
    if (r.ok) await refetch();
    setBusy(false);
    setNote(r.ok ? { ok: true, text: "Forgotten. Another place can have that ID now." } : { ok: false, text: r.error });
  }

  function askForget(id: string) {
    Alert.alert("Forget this ID?", "Only if it was never this place's. Another place can have it then, and it stops opening this one.", [
      { text: "Cancel", style: "cancel" },
      { text: "Forget", style: "destructive", onPress: () => void forget(id) },
    ]);
  }

  return (
    <SectionCard icon="fingerprint" title="Google ID" subtitle={g.confirmed_at ? `Google confirmed it ${utc(g.confirmed_at)}.` : "The Google listing this place is tied to."}>
      {problem ? (
        <Text role="small" tone="danger">
          {problem}
        </Text>
      ) : null}
      {!read ? (
        <Text role="small" tone="danger">
          The ID&apos;s history didn&apos;t load.
        </Text>
      ) : null}
      <ReadField label="Current" trailing={current ? <CopyButton value={current} /> : null}>
        <Text role="caption" style={styles.mono}>
          {current || "None"}
        </Text>
      </ReadField>
      {asking ? <Field label="New ID" value={typed ?? next} onChangeText={setTyped} placeholder="ChIJ…" autoCapitalize="none" autoCorrect={false} /> : null}
      <View style={styles.wrap}>
        {asking ? <Pill primary label={busy ? "Saving…" : "Use this ID"} onPress={() => !busy && next !== "" && next !== current && void save()} /> : null}
        {next || current ? <Pill label="Open on Google" onPress={() => void Linking.openURL(mapsHref(next || current))} /> : null}
        {asking ? null : <Pill label="Change ID" onPress={() => setChanging(true)} />}
      </View>
      {note ? (
        <Text role="caption" tone={note.ok ? "muted" : "danger"} accessibilityLiveRegion="polite">
          {note.text}
        </Text>
      ) : null}
      {g.past?.length ? (
        <ReadField label="Before">
          {g.past.map((p) => (
            <View key={p.id} style={styles.past}>
              <Text role="caption" tone="muted" style={styles.mono}>
                {p.id} · until {utc(p.retired_at)}
              </Text>
              <Pill label="Forget" onPress={() => !busy && askForget(p.id)} />
            </View>
          ))}
        </ReadField>
      ) : null}
    </SectionCard>
  );
}

const styles = StyleSheet.create({
  wrap: { flexDirection: "row", flexWrap: "wrap", gap: space.sm },
  past: { alignItems: "flex-start", gap: space.xs },
  mono: { fontFamily: fontMono },
});
