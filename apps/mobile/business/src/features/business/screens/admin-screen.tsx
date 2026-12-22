import { useQuery } from "@tanstack/react-query";
import { Redirect, useLocalSearchParams, type Href } from "expo-router";
import { useState, type ReactNode } from "react";
import { Alert, Linking, Pressable, RefreshControl, StyleSheet, View } from "react-native";

import { FormScroll } from "@/components/form-scroll";
import { ErrorState } from "@/components/error-state";
import { Field } from "@/components/field";
import { Icon } from "@/components/icon";
import { CopyButton, ReadField } from "@/components/read-field";
import { SectionCard } from "@/components/section-card";
import { Skeleton } from "@/components/skeleton";
import { StatusBox } from "@/components/status-box";
import { Text } from "@/components/text";
import { TwoTapButton } from "@/components/two-tap-button";
import { useSession } from "@/features/auth";
import { useErrorCopy } from "@/lib/error-copy";
import { useLocale } from "@/lib/i18n/useT";
import { businessColors as colors, fontMono, pressedStyle, radius, space } from "@/theme";

import { TAB_META, placeHref } from "../access/menu";
import { useBusinessIdentity } from "../access/queries";
import { useBusinessT } from "../access/words";
import { PageHead } from "../components/page-head";
import { Pill } from "../components/pill";
import { decideVerification, deepUpdatePlace, enrichPlace, getAdminPlace, listVerifications, setPlaceListed, updatePlaceGoogle, type AdminPlace, type PendingRequest } from "../admin/api";
import { GoogleIdCard } from "../admin/google-id-card";
import { RushTableCard } from "../admin/rush-table";
import { adminViewOf, StatesTabs, useAdminSubPages } from "../admin/admin-tabs";
import { LifecycleCard } from "../admin/lifecycle-card";
import { PLACE_VERB, PLACE_WORD } from "@/generated/shared/lib/place-boxes";
import { FoursquareCard, ScoresCard, StatesCard } from "../admin/state-cards";
import { TeamCard } from "../general/team-card";
import { attempt } from "../payments/rules";

// ADMIN (web-business places/[id]/admin, MESITA-3103, 3104, 3157, 3159,
// 6301; the phone's MESITA-6378 and 6393): Mesita staff only; anyone else
// lands on Profile, as on the web. The web's sub-pages (AdminPage.tsx and
// AdminSection.tsx, MESITA-7260, caught up in MESITA-7588), one at an
// address, picked from the ink select under the header:
//   States  `status`  one list (MESITA-7539), then Metadata; `lifecycle` the
//                     same states as roads (MESITA-7564, 7574)
//   Actions `actions` Special actions (Rebuild, Fast Update, Deep Update,
//                     Show, Hide: place-boxes.ts's words, MESITA-7698)
//   Team    `team`    Verification (the claim requests; Approve asks first,
//                     Reject carries a note), then Team with the staff-only
//                     Revoke on the owner
//   Ranking `scores`  Scores, then Vectors
//   Rush    `rush`    the Rush table
//   Sources `sources` Google ID, Foursquare (no Links Found: the links are on
//                     Profile › Links)
// The route reads `view` from the address; Admin alone opens States. The
// order is the web's, and Data is gone (MESITA-7689).

const SUMMARY_MAX_WORDS = 60;

export function AdminScreen({ placeId }: { placeId: string }) {
  const { guestId } = useSession();
  const view = adminViewOf(useLocalSearchParams<{ view?: string }>().view);
  const flags = useBusinessIdentity().data?.flags;
  const languageOn = flags?.business_language === true;
  const bidsLive = flags?.bids === true;
  const t = useBusinessT(languageOn);
  const locale = useLocale();
  const lng = languageOn ? locale : "en";
  const read = useQuery({ queryKey: ["business", "admin", guestId, placeId], queryFn: ({ signal }) => getAdminPlace(placeId, signal) });
  // The same key as Verification's, so the Team row's count costs no read.
  const queue = useQuery({ queryKey: ["business", "verifications", guestId, placeId], queryFn: ({ signal }) => listVerifications(placeId, signal), enabled: read.data?.staff === true });
  const said = useErrorCopy(read.error);
  const meta = TAB_META.admin;
  const subPages = useAdminSubPages(placeId, view, queue.data?.length ?? 0, t);
  const refetch = async () => void (await read.refetch());
  if (read.data && !read.data.staff) return <Redirect href={placeHref(placeId, "profile") as Href} />;
  const place = read.data?.place;
  return (
    <FormScroll style={styles.page} contentContainerStyle={styles.body} refreshControl={<RefreshControl refreshing={read.isRefetching} onRefresh={() => void read.refetch()} />}>
      <PageHead title={meta.label} sub={t(`tabs.${meta.line}`)} subPages={subPages} />
      {read.isPending ? (
        <Skeleton style={styles.bone} />
      ) : !place ? (
        <ErrorState title="Admin didn't load." message={said.message} offline={said.offline} requestId={said.requestId} onRetry={() => void read.refetch()} />
      ) : view === "team" ? (
        <>
          <Verification placeId={placeId} lng={lng} />
          <TeamCard
            placeId={placeId}
            t={t}
            lng={lng}
            ownerAction={(owner, run, busy) => (
              <TwoTapButton label="Revoke" danger busy={busy === `revoke:${owner.id}`} disabled={busy !== null} onConfirm={() => void run(`revoke:${owner.id}`, () => decideVerification({ managerId: owner.id, decision: "revoke" }))} />
            )}
          />
        </>
      ) : view === "scores" ? (
        <>
          <ScoresCard place={place} />
          <Vectors place={place} />
        </>
      ) : view === "rush" ? (
        <RushTableCard place={place} onRetry={() => void read.refetch()} />
      ) : view === "actions" ? (
        <SpecialActions place={place} refetch={refetch} />
      ) : view === "status" || view === "lifecycle" ? (
        <>
          <StatesTabs placeId={placeId} view={view} />
          {view === "status" ? (
            <>
              <StatesCard key={`states-${placeId}`} place={place} lng={lng} bidsLive={bidsLive} />
              <Metadata place={place} />
            </>
          ) : (
            <LifecycleCard key={`lifecycle-${placeId}`} place={place} lng={lng} />
          )}
        </>
      ) : view === "sources" ? (
        <>
          <GoogleIdCard key={`google-id-${placeId}`} place={place} refetch={refetch} />
          <FoursquareCard place={place} />
        </>
      ) : null}
    </FormScroll>
  );
}

function day(iso: string, lng: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleDateString(lng, { day: "numeric", month: "short", year: "numeric" });
}

function ErrorLine({ text }: { text: string | null }) {
  return text ? (
    <View style={styles.error} accessibilityRole="alert">
      <Text role="small" tone="danger">
        {text}
      </Text>
    </View>
  ) : null;
}

function Verification({ placeId, lng }: { placeId: string; lng: string }) {
  const { guestId } = useSession();
  const read = useQuery({ queryKey: ["business", "verifications", guestId, placeId], queryFn: ({ signal }) => listVerifications(placeId, signal) });
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const waiting = read.data?.length ?? 0;

  async function act(key: string, run: () => Promise<void>) {
    setBusy(key);
    setError(null);
    const r = await attempt(run());
    setBusy(null);
    if (!r.ok) return setError(r.error);
    void read.refetch();
  }

  function approve(r: PendingRequest) {
    Alert.alert("Approve this request?", `${r.name} (${r.role}) is verified for ${r.place_name ?? "this place"} and can manage it. Admin › Team can revoke it later.`, [
      { text: "Cancel", style: "cancel" },
      { text: "Approve", onPress: () => void act(`${r.id}:approve`, () => decideVerification({ requestId: r.id, decision: "approve" })) },
    ]);
  }

  return (
    <SectionCard
      icon="badge-check"
      title="Verification"
      subtitle="Requests to run this place, and reports from the claim window. Approve or reject each."
      right={waiting > 0 ? <StatusBox status={{ label: `${waiting} waiting`, tone: "grey" }} /> : null}
    >
      {read.isPending ? (
        <Skeleton style={styles.rowBone} />
      ) : read.isError ? (
        <View style={styles.gap}>
          <Text role="small">Requests didn’t load.</Text>
          <Text role="small" tone="muted">
            {read.error instanceof Error ? read.error.message : ""}
          </Text>
          <View style={styles.start}>
            <Pill label="Try again" onPress={() => void read.refetch()} />
          </View>
        </View>
      ) : waiting === 0 ? (
        <Text role="small" tone="muted">
          No requests waiting.
        </Text>
      ) : (
        (read.data ?? []).map((r) => (
          <View key={r.id} style={styles.request}>
            <View style={styles.gap2}>
              <View style={styles.wrap}>
                <Text role="strong">{r.name}</Text>
                {r.role ? <StatusBox status={{ label: r.role, tone: "grey" }} /> : null}
              </View>
              <Text role="caption" tone="muted">
                Asked {day(r.created_at, lng)}
              </Text>
              <Text role="small" tone="muted">
                {[r.phone, r.instagram_handle ? `@${r.instagram_handle}` : null, r.member_number ? `Member ${r.member_number}` : null].filter(Boolean).join(" · ") || "Unknown guest"}
              </Text>
              {r.contact && r.whatsapp_url ? (
                <Pressable accessibilityRole="link" onPress={() => void Linking.openURL(r.whatsapp_url ?? "")} style={({ pressed }) => [styles.whatsapp, pressed && pressedStyle]}>
                  <Icon name="message-circle" size={16} />
                  <Text role="label" style={styles.underline}>
                    WhatsApp {r.contact}
                  </Text>
                </Pressable>
              ) : r.contact ? (
                <Text role="small" tone="muted">
                  WhatsApp {r.contact}
                </Text>
              ) : null}
              {r.note ? (
                <View style={styles.quote}>
                  <Text role="small">&ldquo;{r.note}&rdquo;</Text>
                </View>
              ) : null}
            </View>
            <Field label="Note to the guest" value={notes[r.id] ?? ""} onChangeText={(v) => setNotes((n) => ({ ...n, [r.id]: v }))} maxLength={500} placeholder="Note to the guest (shown if you reject)" />
            <View style={styles.wrap}>
              <Pill primary label={busy === `${r.id}:approve` ? "Approving…" : "Approve"} onPress={() => busy === null && approve(r)} />
              <Pill label={busy === `${r.id}:reject` ? "Rejecting…" : "Reject"} onPress={() => busy === null && void act(`${r.id}:reject`, () => decideVerification({ requestId: r.id, decision: "reject", note: notes[r.id] }))} />
            </View>
          </View>
        ))
      )}
      <ErrorLine text={error} />
    </SectionCard>
  );
}

type Key = "enrich" | "google" | "reviews" | "show" | "hide";

function ActionRow({ name, detail, note, children }: { name: string; detail: string; note: { ok: boolean; text: string } | null; children: ReactNode }) {
  return (
    <View style={styles.actionRow}>
      <View style={styles.gap2}>
        <Text role="label">{name}</Text>
        <Text role="small" tone="muted">
          {detail}
        </Text>
        {note ? (
          <Text role="caption" tone={note.ok ? "muted" : "danger"} accessibilityLiveRegion="polite">
            {note.text}
          </Text>
        ) : null}
      </View>
      <View style={styles.wrap}>{children}</View>
    </View>
  );
}

function SpecialActions({ place, refetch }: { place: AdminPlace; refetch: () => Promise<void> }) {
  const [busy, setBusy] = useState<Key | null>(null);
  const [note, setNote] = useState<{ key: Key; ok: boolean; text: string } | null>(null);
  // A Rebuild this card started stays started until the screen remounts.
  const [enrichStarted, setEnrichStarted] = useState(false);
  const listed: boolean | "unknown" = typeof place.state === "string" && place.state !== "" ? place.state === "active" : "unknown";
  const rebuilding = enrichStarted || place.content_state === "generating";
  const enriched = typeof place.enriched === "boolean" ? place.enriched : typeof place.enriched_at === "string" && place.enriched_at.trim() !== "";
  const hasGoogle = typeof place.google_place_id === "string" && place.google_place_id.trim() !== "";
  const noteFor = (key: Key) => (note?.key === key ? note : null);

  async function run(key: Key, fn: () => Promise<void>, done: string) {
    setBusy(key);
    setNote(null);
    const r = await attempt(fn());
    if (r.ok && key === "enrich") setEnrichStarted(true);
    // Read the place again so every card shows what the action wrote.
    if (r.ok) await refetch();
    setBusy(null);
    setNote(r.ok ? { key, ok: true, text: done } : { key, ok: false, text: r.error });
  }

  const startEnrich = () => void run("enrich", () => enrichPlace(place.id), "Started. The profile is replaced once the run finishes.");
  const label = (key: Key, idle: string, working: string) => (busy === key ? working : idle);
  const off = busy !== null;

  return (
    <SectionCard icon="zap" title="Special actions">
      <ActionRow name="Rebuild" detail="The whole build again: links, reviews, photos and the presentation. Replaces what it finds." note={noteFor("enrich")}>
        <Pill
          primary
          label={rebuilding ? "Rebuilding…" : label("enrich", "Rebuild", "Starting…")}
          onPress={() => {
            if (off || rebuilding || !hasGoogle) return;
            if (!enriched) return startEnrich();
            Alert.alert("Rebuild this place?", "This place is already built. A new run replaces what it finds.", [
              { text: "Cancel", style: "cancel" },
              { text: "Rebuild", onPress: startEnrich },
            ]);
          }}
        />
      </ActionRow>
      <ActionRow name="Fast Update" detail="Google's facts, the name included. Never touches the photos or Mesita's own text or categories. Keeps pinned fields. Also runs by itself every N clicks." note={noteFor("google")}>
        <Pill label={label("google", "Fast Update", "Updating…")} onPress={() => !off && hasGoogle && void run("google", () => updatePlaceGoogle(place.id), "Updated from Google.")} />
      </ActionRow>
      <ActionRow name="Deep Update" detail="Google stars, up to 100 Google reviews (Apify), Instagram and Facebook followers. Also runs by itself every N clicks, less often." note={noteFor("reviews")}>
        <Pill label={label("reviews", "Deep Update", "Updating…")} onPress={() => !off && void run("reviews", () => deepUpdatePlace(place.id), "Reviews updated.")} />
      </ActionRow>
      <ActionRow name={PLACE_VERB.show.label} detail={PLACE_VERB.show.line} note={noteFor("show")}>
        <Pill label={label("show", PLACE_VERB.show.label, PLACE_VERB.show.doing)} onPress={() => !off && void run("show", () => setPlaceListed(place.id, true), listed === true ? `Already ${PLACE_WORD.live}.` : `${PLACE_WORD.live}. Guests can find it again.`)} />
      </ActionRow>
      <ActionRow name={PLACE_VERB.hide.label} detail={PLACE_VERB.hide.line} note={noteFor("hide")}>
        <Pill
          label={label("hide", PLACE_VERB.hide.label, PLACE_VERB.hide.doing)}
          onPress={() => {
            if (off) return;
            Alert.alert(
              `${PLACE_VERB.hide.label} this place?`,
              `Guests stop finding ${place.name ?? "this place"} everywhere at once — browse, search, and any link already shared. Tickets and history are untouched, and you can show it again whenever you want.`,
              [
                { text: "Cancel", style: "cancel" },
                { text: PLACE_VERB.hide.label, style: "destructive", onPress: () => void run("hide", () => setPlaceListed(place.id, false), listed === false ? `Already ${PLACE_WORD.hidden}.` : `${PLACE_WORD.hidden}. Guests no longer see it.`) },
              ],
            );
          }}
        />
      </ActionRow>
    </SectionCard>
  );
}

function vectorOf(raw: AdminPlace["embedding"]): number[] | null {
  if (Array.isArray(raw)) return raw.every((n) => Number.isFinite(n)) ? raw : null;
  if (typeof raw !== "string" || !raw.trim()) return null;
  const inner = raw.trim().replace(/^\[/, "").replace(/\]$/, "");
  if (!inner) return null;
  const nums = inner.split(",").map((s) => Number(s.trim()));
  return nums.every((n) => Number.isFinite(n)) ? nums : null;
}

/** The Semantic Summary and the vector it embeds to (MESITA-720). */
function Vectors({ place }: { place: AdminPlace }) {
  const summary = (place.embedding_source_text ?? "").trim();
  const words = summary ? summary.split(/\s+/).filter(Boolean).length : 0;
  const vector = vectorOf(place.embedding);
  const preview = vector?.slice(0, 24) ?? null;
  const dims = vector?.length ?? 0;
  return (
    <SectionCard icon="braces" title="Vectors" subtitle="One vector — the Semantic Summary.">
      <ReadField label={`Semantic Summary${summary ? ` · ${words}/${SUMMARY_MAX_WORDS} words` : ""}`}>
        {summary ? (
          <Text role="small">{summary}</Text>
        ) : (
          <Text role="caption" tone="muted" style={styles.italic}>
            Not written yet — produced on create and whenever the profile changes.
          </Text>
        )}
      </ReadField>
      <ReadField label="Summary vector">
        {vector && preview ? (
          <Text role="caption" tone="muted" style={styles.mono}>
            [{preview.map((n) => n.toFixed(4)).join(", ")}
            {dims > preview.length ? `, … +${dims - preview.length} dims` : ""}]
          </Text>
        ) : (
          <Text role="caption" tone="muted" style={styles.italic}>
            No summary vector yet — produced from the Semantic Summary above.
          </Text>
        )}
      </ReadField>
      <ReadField label="Model">
        <Text role="small" tone="muted">
          text-embedding-3-small{dims ? ` · ${dims}d` : " · 1536d"} · locked, not a knob
        </Text>
      </ReadField>
    </SectionCard>
  );
}

const utc = (iso: string | null | undefined) => {
  if (!iso) return "—";
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : `${d.toISOString().slice(0, 16).replace("T", " ")} UTC`;
};

/** Who wrote last, by proximity: the Enricher's final write stamps
 *  enriched_at and updated_at together (no updated_by column exists). */
function lastUpdatedBy(place: AdminPlace): "ai" | "human" | null {
  if (!place.updated_at) return null;
  if (!place.enriched_at) return "human";
  const updated = new Date(place.updated_at).getTime();
  const enriched = new Date(place.enriched_at).getTime();
  if (Number.isNaN(updated) || Number.isNaN(enriched)) return null;
  return updated - enriched <= 90_000 ? "ai" : "human";
}

function Metadata({ place }: { place: AdminPlace }) {
  const by = lastUpdatedBy(place);
  return (
    <SectionCard icon="info" title="Metadata" subtitle="UID & audit trail.">
      <ReadField label="UID" trailing={<CopyButton value={place.id} />}>
        <Text role="caption" style={styles.mono} numberOfLines={1}>
          {place.id}
        </Text>
      </ReadField>
      <ReadField label="Created at">{utc(place.created_at)}</ReadField>
      <ReadField label="Updated at">
        <View style={styles.wrap}>
          <Text role="small">{utc(place.updated_at)}</Text>
          {by ? <StatusBox status={{ label: `by ${by === "ai" ? "Enricher (AI)" : "human"}`, tone: "grey" }} /> : null}
        </View>
      </ReadField>
    </SectionCard>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.page },
  body: { padding: space.lg, paddingTop: space.xl, paddingBottom: space.xxl, gap: space.lg },
  bone: { height: 180, borderRadius: radius["2xl"] },
  rowBone: { height: 96, borderRadius: radius.xl },
  gap: { gap: space.sm },
  gap2: { gap: 4 },
  start: { flexDirection: "row" },
  wrap: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: space.sm },
  request: { gap: space.md, padding: space.lg, borderRadius: radius.xl, borderWidth: 1, borderColor: colors.border },
  whatsapp: { flexDirection: "row", alignItems: "center", gap: 6, minHeight: 44, alignSelf: "flex-start" },
  underline: { textDecorationLine: "underline" },
  quote: { paddingHorizontal: space.md, paddingVertical: space.sm, borderRadius: radius.lg, backgroundColor: colors.fill },
  actionRow: { gap: space.sm, paddingBottom: space.md, borderBottomWidth: 1, borderBottomColor: colors.border },
  italic: { fontStyle: "italic" },
  mono: { fontFamily: fontMono, fontVariant: ["tabular-nums"] },
  error: { padding: space.md, borderRadius: radius.lg, backgroundColor: colors.statusRed },
});
