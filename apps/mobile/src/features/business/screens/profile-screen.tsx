import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Alert, KeyboardAvoidingView, Linking, Platform, Pressable, RefreshControl, ScrollView, StyleSheet, TextInput, View } from "react-native";
import MapView, { Marker, PROVIDER_GOOGLE } from "react-native-maps";

import { ErrorState } from "@/components/error-state";
import { Icon, type IconName } from "@/components/icon";
import { SaveBar } from "@/components/save-bar";
import { Skeleton } from "@/components/skeleton";
import { Switch } from "@/components/switch";
import { Text } from "@/components/text";
import { TextArea } from "@/components/text-area";
import { useSession } from "@/features/auth";
import { currencyPrefix } from "@/generated/shared/lib/money";
import { openOtherApp } from "@/lib/other-app";
import { useErrorCopy } from "@/lib/error-copy";
import { useLocale } from "@/lib/i18n/useT";
import { openExternal } from "@/lib/open-external";
import { businessColors as colors, maxFontSizeMultiplier, radius, searchMapStyle, space } from "@/theme";

import { TAB_META } from "../access/menu";
import { useBusinessIdentity, useFramePlace } from "../access/queries";
import { useBusinessT, type BusinessT } from "../access/words";
import { PageHead } from "../components/page-head";
import { Pill } from "../components/pill";
import { SelectPill } from "../components/select-pill";
import { ErrorLine, FreeRow, FromNote, PlainCard, SettingsRow } from "../components/settings-card";
import { getProfile, updatePlace, type ProfileData, type ProfilePlace } from "../profile/api";
import { getDraft, setDraft, useDraft } from "../profile/draft";
import { unsavedWords } from "../profile/leave";
import {
  buildPatch,
  CHANNELS,
  compactCount,
  DAYS,
  dirtyNames,
  googleAddress,
  googleMainType,
  MAX_PRICE_LEVEL,
  placeToForm,
  priceParts,
  statNum,
  verifiedAction,
  weekdayName,
  zoneLabel,
  type ChannelKey,
  type Day,
  type DayHours,
  type Form,
  type OperatorField,
} from "../profile/model";
import { PhoneField } from "../profile/phone-field";
import { PhotosBox } from "../profile/photos-box";
import { PictureBox } from "../profile/picture-box";
import { ReviewsBox } from "../profile/reviews-box";
import { Chips, ChipsField, FamiliesSheet, tagLabel, TagsSheet } from "../profile/pickers";
import { TimeField } from "../profile/time-field";

const CHANNEL_ICON: Record<ChannelKey, IconName> = {
  website_url: "globe",
  instagram_url: "instagram",
  facebook_url: "facebook",
  whatsapp_url: "message-circle",
  google_maps_url: "map-pin",
  uber_eats_url: "utensils",
  opentable_url: "calendar-check",
  foursquare_url: "map-pin",
};

/** Profile's boxes, one shown at a time (the web's VIEWS, MESITA-6782). */
const VIEWS = [
  ["basics", "Basics"],
  ["photos", "Photos"],
  ["location", "Location"],
  ["hours", "Hours"],
  ["links", "Links"],
  ["reviews", "Reviews"],
] as const;
type ViewKey = (typeof VIEWS)[number][0];

/** PROFILE (web PreviewButton + PlaceSection + PlaceContext + PlaceSaveBar,
 *  MESITA-6782): Preview in the header, one box at a time behind a dark
 *  picker, one save for the page. The draft lives in ../profile/draft, so
 *  an edit survives a change of box. */
export function ProfileScreen({ placeId }: { placeId: string }) {
  const { guestId } = useSession();
  const identity = useBusinessIdentity().data;
  const languageOn = identity?.flags.business_language === true;
  const staff = identity?.isSuperAdmin === true;
  const frame = useFramePlace(placeId);
  const t = useBusinessT(languageOn);
  const locale = useLocale();
  const lng = languageOn ? locale : "en";
  const qc = useQueryClient();
  const key = ["business", "profile", guestId, placeId];
  const read = useQuery({ queryKey: key, queryFn: ({ signal }) => getProfile(placeId, signal) });
  const said = useErrorCopy(read.error);
  const meta = TAB_META.profile;
  const sub = t(`tabs.${meta.line}`);
  const head = <PageHead title={meta.label} sub={sub} />;
  if (read.isPending) {
    return (
      <ScrollView style={styles.page} contentContainerStyle={styles.body}>
        {head}
        <Skeleton style={styles.bone} />
        <Skeleton style={styles.bone} />
      </ScrollView>
    );
  }
  if (!read.data) {
    return (
      <ScrollView style={styles.page} contentContainerStyle={styles.body}>
        {head}
        <ErrorState message={said.message} offline={said.offline} requestId={said.requestId} onRetry={() => void read.refetch()} />
      </ScrollView>
    );
  }
  return (
    <Editor
      data={read.data}
      sub={sub}
      t={t}
      lng={lng}
      staff={staff}
      readOnly={frame.data?.role === "viewer"}
      refreshing={read.isRefetching}
      onRefresh={() => void read.refetch()}
      onPlace={(fresh) => qc.setQueryData<ProfileData>(key, (prev) => (prev ? { ...prev, place: { ...prev.place, ...fresh } } : prev))}
    />
  );
}

function Editor({
  data,
  sub,
  t,
  lng,
  staff,
  readOnly,
  refreshing,
  onRefresh,
  onPlace,
}: {
  data: ProfileData;
  sub: string;
  t: BusinessT;
  lng: string;
  staff: boolean;
  /** A viewer (MESITA-6944): the profile shows, nothing edits. */
  readOnly: boolean;
  refreshing: boolean;
  onRefresh: () => void;
  onPlace: (fresh: ProfilePlace) => void;
}) {
  const { place, limits } = data;
  const draft = useDraft(place.id);
  const fromPlace = placeToForm(place);
  const form = draft?.form ?? fromPlace;
  const saved = draft?.saved ?? fromPlace;
  // An upload ends after other edits: every change reads the draft as it is
  // now, never the render's copy.
  const latest = useRef(place);
  useEffect(() => {
    latest.current = place;
  }, [place]);
  const update = (fn: (f: Form) => Form) => {
    const now = getDraft(place.id);
    const base = now?.saved ?? placeToForm(latest.current);
    const next = fn(now?.form ?? base);
    setDraft(place.id, JSON.stringify(next) === JSON.stringify(base) ? null : { form: next, saved: base });
  };
  const set = <K extends keyof Form>(k: K, v: Form[K]) => update((f) => ({ ...f, [k]: v }));
  const setDay = (d: Day, patch: Partial<DayHours>) => set("hours", { ...form.hours, [d]: { ...form.hours[d], ...patch } });
  const setChannel = (k: ChannelKey, v: string) => set("channels", { ...form.channels, [k]: v });

  const [error, setError] = useState<string | null>(null);
  const [savedOk, setSavedOk] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current);
  }, []);
  const save = useMutation({
    mutationFn: updatePlace,
    onSuccess: (fresh) => {
      onPlace(fresh);
      setDraft(place.id, null);
      setError(null);
      setSavedOk(true);
      timer.current = setTimeout(() => setSavedOk(false), 2500);
    },
    onError: (e) => setError(e instanceof Error ? e.message : String(e)),
  });
  const [resetting, setResetting] = useState<OperatorField | null>(null);
  const [resetError, setResetError] = useState<string | null>(null);
  const reset = async (field: OperatorField) => {
    setResetting(field);
    setResetError(null);
    try {
      const fresh = await updatePlace({ id: place.id, reset_fields: [field] });
      onPlace({ ...place, operator_fields: fresh.operator_fields ?? [] });
    } catch (e) {
      setResetError(e instanceof Error ? e.message : String(e));
    } finally {
      setResetting(null);
    }
  };
  const [view, setView] = useState<ViewKey>("basics");
  const pending = save.isPending;
  const owned = new Set(place.operator_fields ?? []);
  const resetControl = (field: OperatorField) =>
    owned.has(field) ? (
      <View style={styles.inline}>
        <Text role="caption" tone="muted">
          Enrich keeps it
        </Text>
        <Pressable accessibilityRole="button" hitSlop={10} disabled={pending || resetting !== null} onPress={() => void reset(field)}>
          <Text role="caption" style={styles.reset}>
            {resetting === field ? "Resetting…" : "Reset"}
          </Text>
        </Pressable>
      </View>
    ) : undefined;

  const names = dirtyNames(form, saved);
  const onSave = () => {
    const r = buildPatch(place.id, form, saved, limits);
    if (r.kind === "invalid") return setError(t("profile.hoursBothTimes", { day: weekdayName(r.day, lng) }));
    if (r.kind === "patch") save.mutate(r.patch);
  };
  const onDiscard = () => {
    const { title, body } = unsavedWords(t, names);
    Alert.alert(title, body, [
      { text: "Cancel", style: "cancel" },
      {
        text: "Discard",
        style: "destructive",
        onPress: () => {
          setDraft(place.id, null);
          setError(null);
        },
      },
    ]);
  };

  // The guest place screen itself, which reads what is saved; the web's two
  // notes are said on the way in.
  const preview = () => {
    // The guest's page is Mesita's: in the Mesita app, else on mesita.ai.
    const open = () => void openOtherApp(`/place/${place.id}`, `https://mesita.ai/place/${encodeURIComponent(place.id)}`);
    const notes = [names.length > 0 ? t("profile.previewUnsaved") : null].filter(Boolean);
    if (notes.length === 0) return open();
    Alert.alert(t("profile.previewHeading"), notes.join("\n\n"), [
      { text: "Cancel", style: "cancel" },
      { text: "Preview", onPress: open },
    ]);
  };

  const [families, setFamilies] = useState(false);
  const [tags, setTags] = useState(false);
  const familyLabel = new Map(data.families.map((f) => [f.slug, f.label]));
  const familyRank = new Map(data.families.map((f, i) => [f.slug, i]));
  const tagBySlug = new Map(data.tags.map((x) => [x.slug, x]));
  const price = priceParts(place.price_level, currencyPrefix, place.currency);
  const main = googleMainType(place);
  const zone = zoneLabel(place.timezone);

  return (
    <KeyboardAvoidingView style={styles.page} behavior={Platform.OS === "ios" ? "padding" : undefined}>
      <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled" refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}>
        <PageHead title={TAB_META.profile.label} sub={sub} right={<Pill head label="Preview" onPress={preview} />} />
        <SelectPill dark label="Profile section" value={view} options={VIEWS} onPick={setView} />
        {readOnly ? (
          <View style={styles.viewerNote}>
            <Text role="small" tone="muted">
              {t("profile.viewerNote")}
            </Text>
          </View>
        ) : null}
        {/* MESITA-6944: a viewer sees every section, and no control answers a tap. */}
        <View pointerEvents={readOnly ? "none" : "auto"} style={styles.sections}>

        {view === "basics" ? (
          <PlainCard title="Basics" sub={t("profile.aboutSubtitle")}>
            <SettingsRow label="Google name" action={<FromNote />}>
              {(place.google_name ?? "").trim() || "—"}
            </SettingsRow>
            <SettingsRow label="Google price" action={<FromNote />}>
              {price ? (
                <View style={styles.inlineWrap}>
                  <Text role="small" style={styles.bold}>
                    {"$".repeat(price.n)}
                    <Text role="small" tone="dim">
                      {"$".repeat(MAX_PRICE_LEVEL - price.n)}
                    </Text>
                  </Text>
                  <Text role="small" tone="muted">
                    {price.name}
                  </Text>
                  <Text role="small" tone="muted">
                    {price.range}
                  </Text>
                </View>
              ) : (
                "—"
              )}
            </SettingsRow>
            <SettingsRow label="Google category" action={<FromNote />}>
              {main ? <Chips chips={[main.replaceAll("_", " ")]} /> : "—"}
            </SettingsRow>
            <SettingsRow label="Mesita families">
              <ChipsField
                chips={[...form.family_keys].sort((a, b) => (familyRank.get(a) ?? 999) - (familyRank.get(b) ?? 999)).map((s) => familyLabel.get(s) ?? s.replace(/_/g, " "))}
                addLabel="Add families"
                empty={t("profile.familiesNone")}
                disabled={pending || data.families.length === 0}
                onEdit={() => setFamilies(true)}
              />
              <Foot text={`${form.family_keys.length} of ${limits.familiesPerPlaceMax}`}>{resetControl("family_keys")}</Foot>
            </SettingsRow>
            <SettingsRow label="Mesita presentation">
              <TextArea label="Mesita presentation" bare value={form.description} onChange={(x) => set("description", x)} max={limits.descriptionMax} rows={5} disabled={pending} />
              <Foot text={`${form.description.length} / ${limits.descriptionMax}`}>{resetControl("description")}</Foot>
            </SettingsRow>
            <SettingsRow label="Mesita tags">
              <ChipsField
                chips={form.tags.map((s) => {
                  const tag = tagBySlug.get(s);
                  return tag ? tagLabel(tag, lng) : s.replace(/_/g, " ");
                })}
                addLabel="Add tags"
                disabled={pending}
                onEdit={() => setTags(true)}
              />
              <Foot text={`${form.tags.length} of ${limits.tagsPerPlaceMax}`}>{resetControl("tags")}</Foot>
            </SettingsRow>
            <ErrorLine text={resetError} row />
          </PlainCard>
        ) : null}

        {view === "photos" ? (
          <>
            <PhotosBox
              place={place}
              photos={form.photos}
              max={limits.photosMax}
              staff={staff}
              pending={pending}
              owned={owned.has("photos")}
              resetting={resetting === "photos"}
              onReset={() => void reset("photos")}
              onChange={(fn) => update((f) => ({ ...f, photos: fn(f.photos) }))}
              t={t}
            />
            <ErrorLine text={resetError} />
            <PictureBox placeId={place.id} gallery={form.photos} pick={form.picture} pending={pending} onPick={(url) => set("picture", url)} t={t} />
          </>
        ) : null}

        {view === "location" ? (
          <PlainCard title="Location" sub={t("profile.locationSubtitle")}>
            <SettingsRow label="Google address" action={<FromNote />}>
              {googleAddress(place)}
            </SettingsRow>
            <SettingsRow label="Google Place ID" action={<FromNote />}>
              {place.google_place_id?.trim() || "—"}
            </SettingsRow>
            <SettingsRow label="Mesita zone" action={<FromNote whose="Mesita" />}>
              {place.zone?.trim() || "—"}
            </SettingsRow>
            {place.lat != null && place.lng != null ? (
              <Pressable
                accessibilityRole="link"
                accessibilityLabel={`Map of ${place.name ?? "the place"}`}
                onPress={() => void openExternal(`https://maps.google.com/?q=${place.lat},${place.lng}`)}
                style={styles.mapBox}
              >
                <MapView
                  provider={PROVIDER_GOOGLE}
                  style={styles.map}
                  customMapStyle={searchMapStyle}
                  pointerEvents="none"
                  scrollEnabled={false}
                  zoomEnabled={false}
                  rotateEnabled={false}
                  pitchEnabled={false}
                  initialRegion={{ latitude: place.lat, longitude: place.lng, latitudeDelta: 0.008, longitudeDelta: 0.008 }}
                >
                  <Marker coordinate={{ latitude: place.lat, longitude: place.lng }} />
                </MapView>
              </Pressable>
            ) : null}
          </PlainCard>
        ) : null}

        {view === "hours" ? (
          <PlainCard title="Hours" sub={zone ? t("profile.hoursSubtitleZone", { zone }) : t("profile.hoursSubtitle")}>
            {DAYS.map((d) => (
              <DayRow key={d} day={d} hours={form.hours[d]} disabled={pending} onChange={(patch) => setDay(d, patch)} />
            ))}
          </PlainCard>
        ) : null}

        {view === "links" ? (
          <PlainCard title="Links" sub={t("profile.linksSubtitle")}>
            {CHANNELS.map((c) => {
              const val = form.channels[c.key];
              const verified = c.readOnly || c.key === "whatsapp_url" ? null : verifiedAction(c.key, val);
              return (
                <SettingsRow
                  key={c.key}
                  label={<IconLabel icon={CHANNEL_ICON[c.key]} label={c.label} />}
                  action={
                    val.trim() ? (
                      <>
                        {verified ? <Text role="small">{verified}</Text> : null}
                        <OpenPill href={val} />
                      </>
                    ) : null
                  }
                >
                  {c.readOnly ? (
                    <Text role="small" numberOfLines={1}>
                      {val.trim() || "—"}
                    </Text>
                  ) : c.key === "whatsapp_url" ? (
                    <PhoneField label={c.label} value={val ? `+${val.replace(/\D/g, "")}` : ""} disabled={pending} onChange={(full) => setChannel(c.key, full ? `https://wa.me/${full.replace(/\D/g, "")}` : "")} />
                  ) : (
                    <TextInput
                      accessibilityLabel={c.label}
                      value={val}
                      onChangeText={(x) => setChannel(c.key, x)}
                      editable={!pending}
                      placeholder="https://…"
                      placeholderTextColor={colors.muted}
                      keyboardType="url"
                      autoCapitalize="none"
                      autoCorrect={false}
                      maxFontSizeMultiplier={maxFontSizeMultiplier}
                      style={styles.input}
                    />
                  )}
                  <ChannelStat channel={c.key} place={place} t={t} lng={lng} />
                </SettingsRow>
              );
            })}
            <SettingsRow label={<IconLabel icon="phone" label="Phone" />} action={form.phone.trim() ? <OpenPill href={`tel:${form.phone.replace(/\s+/g, "")}`} /> : null}>
              <PhoneField label="Phone" value={form.phone} disabled={pending} onChange={(x) => set("phone", x)} />
            </SettingsRow>
          </PlainCard>
        ) : null}

        {view === "reviews" ? <ReviewsBox place={place} staff={staff} lng={lng} /> : null}
        </View>
      </ScrollView>
      {names.length || pending || savedOk || error ? (
        <SaveBar dirty={names.length} names={names} saving={pending} saved={savedOk} error={error} onDiscard={onDiscard} onSave={onSave} />
      ) : null}
      <FamiliesSheet open={families} onClose={() => setFamilies(false)} families={data.families} value={form.family_keys} max={limits.familiesPerPlaceMax} onChange={(v) => set("family_keys", v)} t={t} />
      <TagsSheet open={tags} onClose={() => setTags(false)} tags={data.tags} facets={data.facets} value={form.tags} max={limits.tagsPerPlaceMax} onChange={(v) => set("tags", v)} lng={lng} t={t} />
    </KeyboardAvoidingView>
  );
}

/** One day: its name and its switch, then an Opens and a Closes per shift. */
function DayRow({ day, hours: h, disabled, onChange }: { day: Day; hours: DayHours; disabled: boolean; onChange: (patch: Partial<DayHours>) => void }) {
  const name = weekdayName(day, "en");
  const setRange = (i: number, patch: Partial<{ open: string; close: string }>) =>
    i === 0 ? onChange(patch) : onChange({ more: h.more.map((x, j) => (j === i - 1 ? { ...x, ...patch } : x)) });
  return (
    <FreeRow style={styles.day}>
      <View style={styles.dayHead}>
        <Text role="rowStrong" style={styles.flex}>
          {name}
        </Text>
        <Switch
          on={!h.closed}
          pending={disabled}
          label={`${name} open`}
          // Opening a day never shows empty times: 9 to 9 when it kept none.
          onPress={() => onChange(h.closed ? { closed: false, open: h.open || "09:00", close: h.close || "21:00" } : { closed: true })}
        />
      </View>
      {h.closed ? (
        <Text role="small" tone="muted">
          Closed
        </Text>
      ) : (
        [{ open: h.open, close: h.close }, ...h.more].map((r, i) => {
          const shift = i > 0 ? `, shift ${i + 1}` : "";
          return (
            <View key={i} style={styles.times}>
              <TimeField label={`${name} opens${shift}`} value={r.open} disabled={disabled} onChange={(v) => setRange(i, { open: v })} />
              <TimeField label={`${name} closes${shift}`} value={r.close} disabled={disabled} onChange={(v) => setRange(i, { close: v })} />
              {i > 0 ? (
                <Pressable accessibilityRole="button" accessibilityLabel={`Remove ${name} shift ${i + 1}`} hitSlop={10} disabled={disabled} onPress={() => onChange({ more: h.more.filter((_, j) => j !== i - 1) })}>
                  <Text role="caption" tone="muted" style={styles.bold}>
                    Remove
                  </Text>
                </Pressable>
              ) : null}
            </View>
          );
        })
      )}
    </FreeRow>
  );
}

/** The grey line under a field: how much of it is used, then its Reset. */
function Foot({ text, children }: { text: string; children?: ReactNode }) {
  return (
    <View style={styles.foot}>
      <Text role="voucherNote" tone="muted" style={styles.num}>
        {text}
      </Text>
      {children}
    </View>
  );
}

function IconLabel({ icon, label }: { icon: IconName; label: string }) {
  return (
    <View style={styles.inline}>
      <Icon name={icon} size={16} color={colors.muted} />
      <Text role="small" tone="muted">
        {label}
      </Text>
    </View>
  );
}

/** "Open": a web address, a phone; a bare host gets https://. */
function OpenPill({ href }: { href: string }) {
  const url = /^(https?|tel|mailto|sms):/i.test(href.trim()) ? href.trim() : `https://${href.trim()}`;
  return <Pill label="Open" hint={`Open ${href}`} onPress={() => void Linking.openURL(url).catch(() => undefined)} />;
}

/** The number a link earns, on a quiet line under it; nothing with none. */
function ChannelStat({ channel, place, t, lng }: { channel: ChannelKey; place: ProfilePlace; t: BusinessT; lng: string }) {
  const dec = (x: number, d: number) => x.toLocaleString(lng === "en" ? "en-US" : lng, { minimumFractionDigits: d, maximumFractionDigits: d });
  let body: ReactNode = null;
  let spoken = "";
  if (channel === "google_maps_url") {
    const stars = statNum(place.google_stars_overall);
    const n = statNum(place.google_review_count);
    if (stars != null || n != null) {
      spoken = [stars != null ? t("profile.googleRating", { stars: dec(stars, 1) }) : null, n != null ? t("profile.reviewCount", { count: n, n: n.toLocaleString() }) : null].filter(Boolean).join(", ");
      body = (
        <>
          {stars != null ? (
            <View style={styles.inline}>
              <Text role="voucherNote" style={styles.bold}>
                {dec(stars, 1)}
              </Text>
              <Icon name="star-filled" size={12} color={colors.ink} />
            </View>
          ) : null}
          {n != null ? (
            <Text role="voucherNote" tone="muted" numberOfLines={1}>
              {t("profile.reviewsShort", { count: n, n: compactCount(n, lng) })}
            </Text>
          ) : null}
        </>
      );
    }
  } else if (channel === "foursquare_url") {
    const score = statNum(place.foursquare_popularity);
    if (score != null) {
      spoken = t("profile.foursquareScore", { score: dec(score, 3) });
      body = (
        <>
          <Text role="voucherNote" style={styles.bold}>
            {dec(score, 3)}
          </Text>
          <Text role="voucherNote" tone="muted">
            {t("profile.scoreWord")}
          </Text>
        </>
      );
    }
  } else if (channel === "instagram_url" || channel === "facebook_url") {
    const n = statNum(channel === "instagram_url" ? place.instagram_followers_count : place.facebook_followers);
    if (n != null) {
      spoken = t("profile.followersSpoken", { network: channel === "instagram_url" ? "Instagram" : "Facebook", n: n.toLocaleString() });
      body = (
        <>
          <Text role="voucherNote" style={styles.bold}>
            {compactCount(n, lng)}
          </Text>
          <Text role="voucherNote" tone="muted" numberOfLines={1}>
            {t("profile.followersWord", { count: n })}
          </Text>
        </>
      );
    }
  } else {
    return null;
  }
  if (!body) return null;
  return (
    <View accessible accessibilityLabel={spoken} style={styles.stat}>
      {body}
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.page },
  flex: { flex: 1, minWidth: 0 },
  body: { padding: space.lg, paddingTop: space.xl, paddingBottom: 120, gap: space.lg },
  sections: { gap: space.lg },
  viewerNote: { backgroundColor: colors.fill, borderRadius: radius.xl, padding: space.md },
  bone: { height: 320, borderRadius: radius["2xl"] },
  inline: { flexDirection: "row", alignItems: "center", gap: space.sm },
  inlineWrap: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", columnGap: space.sm },
  foot: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", columnGap: space.md, rowGap: space.xs, paddingTop: 6 },
  reset: { color: colors.wine, fontWeight: "600" },
  bold: { fontWeight: "600" },
  num: { fontVariant: ["tabular-nums"] },
  input: { height: 44, paddingHorizontal: 14, borderRadius: radius.xl, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.fillSoft, color: colors.ink },
  mapBox: { height: 320, borderTopWidth: 1, borderTopColor: colors.hairline },
  map: { flex: 1 },
  day: { gap: space.sm, paddingVertical: 14 },
  dayHead: { flexDirection: "row", alignItems: "center", gap: space.md },
  times: { flexDirection: "row", alignItems: "center", gap: space.md },
  stat: { flexDirection: "row", alignItems: "center", gap: 6, paddingTop: 6 },
});
