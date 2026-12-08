import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Alert, KeyboardAvoidingView, Platform, Pressable, RefreshControl, ScrollView, StyleSheet, TextInput, View } from "react-native";
import MapView, { Marker, PROVIDER_GOOGLE } from "react-native-maps";

import { Button } from "@/components/button";
import { ErrorState } from "@/components/error-state";
import { Icon, type IconName } from "@/components/icon";
import { OpenLink, ReadField } from "@/components/read-field";
import { SaveBar } from "@/components/save-bar";
import { SectionCard } from "@/components/section-card";
import { Skeleton } from "@/components/skeleton";
import { Switch } from "@/components/switch";
import { Text } from "@/components/text";
import { TextArea } from "@/components/text-area";
import { useSession } from "@/features/auth";
import { currencyPrefix } from "@/generated/shared/lib/money";
import { useErrorCopy } from "@/lib/error-copy";
import { useLocale } from "@/lib/i18n/useT";
import { openExternal } from "@/lib/open-external";
import { colors, maxFontSizeMultiplier, radius, searchMapStyle, space } from "@/theme";

import { TAB_META } from "../access/menu";
import { useBusinessIdentity } from "../access/queries";
import { useBusinessT, type BusinessT } from "../access/words";
import { PageHead } from "../components/page-head";
import { getProfile, updatePlace, type ProfileData, type ProfilePlace } from "../profile/api";
import { getDraft, setDraft, useDraft } from "../profile/draft";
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
  withoutEmoji,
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
import { ChipsField, FamiliesSheet, tagLabel, TagsSheet } from "../profile/pickers";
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

/** MANAGE › PROFILE (web PreviewButton + PlaceSection + PlaceContext +
 *  PlaceSaveBar): Preview, Basics, Photos, Profile picture, Location,
 *  Hours, Links and Google Reviews; one save for the page. */
export function ProfileScreen({ placeId }: { placeId: string }) {
  const { guestId } = useSession();
  const identity = useBusinessIdentity().data;
  const languageOn = identity?.flags.business_language === true;
  const staff = identity?.isSuperAdmin === true;
  const t = useBusinessT(languageOn);
  const locale = useLocale();
  const lng = languageOn ? locale : "en";
  const qc = useQueryClient();
  const key = ["business", "profile", guestId, placeId];
  const read = useQuery({ queryKey: key, queryFn: ({ signal }) => getProfile(placeId, signal) });
  const said = useErrorCopy(read.error);
  const meta = TAB_META.profile;
  const head = <PageHead title={meta.label} sub={t(`tabs.${meta.line}`)} />;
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
      head={head}
      t={t}
      lng={lng}
      staff={staff}
      refreshing={read.isRefetching}
      onRefresh={() => void read.refetch()}
      onPlace={(fresh) => qc.setQueryData<ProfileData>(key, (prev) => (prev ? { ...prev, place: { ...prev.place, ...fresh } } : prev))}
    />
  );
}

function Editor({
  data,
  head,
  t,
  lng,
  staff,
  refreshing,
  onRefresh,
  onPlace,
}: {
  data: ProfileData;
  head: ReactNode;
  t: BusinessT;
  lng: string;
  staff: boolean;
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
  const pending = save.isPending;
  const owned = new Set(place.operator_fields ?? []);
  const resetControl = (field: OperatorField) =>
    owned.has(field) ? (
      <View style={styles.inline}>
        <Text role="caption" tone="muted">
          Enrich keeps it
        </Text>
        <Pressable accessibilityRole="button" hitSlop={8} disabled={pending || resetting !== null} onPress={() => void reset(field)}>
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
  const onDiscard = () =>
    Alert.alert(
      names.length === 1 ? t("profile.unsavedTitleOne", { section: names[0] }) : t("profile.unsavedTitle"),
      names.length === 1 ? t("profile.unsavedBodyOne", { section: names[0] }) : t("profile.unsavedBodyMany", { sections: names.join(", ") }),
      [
      { text: "Cancel", style: "cancel" },
      {
        text: "Discard",
        style: "destructive",
        onPress: () => {
          setDraft(place.id, null);
          setError(null);
        },
      },
      ],
    );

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
        {head}
        <PreviewCard placeId={place.id} place={place} unsaved={names.length > 0} t={t} />
        <SectionCard icon="store" title="Basics" subtitle={t("profile.aboutSubtitle")}>
          <View style={styles.fields}>
            <ReadField label="Google name" auto>
              {(place.google_name ?? "").trim() || "—"}
            </ReadField>
            <ReadField label="Google price" auto>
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
            </ReadField>
            <ReadField label="Google category" auto>
              {main ? withoutEmoji(data.categories.get(main) || main.replaceAll("_", " ")) : "—"}
            </ReadField>
            <ReadField label="Mesita name" labelRight={resetControl("name")}>
              <TextInput
                accessibilityLabel="Mesita name"
                value={form.name}
                onChangeText={(x) => set("name", x.slice(0, limits.placeNameMax))}
                maxLength={limits.placeNameMax}
                editable={!pending}
                placeholder={(place.google_name ?? "").trim() || undefined}
                placeholderTextColor={colors.muted}
                maxFontSizeMultiplier={maxFontSizeMultiplier}
                style={styles.input}
              />
            </ReadField>
            <ReadField
              label="Mesita families"
              labelRight={
                <View style={styles.inline}>
                  {resetControl("family_keys")}
                  <Text role="caption" tone="muted" style={styles.num}>
                    {form.family_keys.length} / {limits.familiesPerPlaceMax}
                  </Text>
                </View>
              }
            >
              <ChipsField
                chips={[...form.family_keys].sort((a, b) => (familyRank.get(a) ?? 999) - (familyRank.get(b) ?? 999)).map((s) => familyLabel.get(s) ?? s.replace(/_/g, " "))}
                addLabel="Add families"
                empty={t("profile.familiesNone")}
                disabled={pending || data.families.length === 0}
                onEdit={() => setFamilies(true)}
              />
            </ReadField>
            <TextArea
              label="Mesita presentation"
              labelRight={resetControl("description")}
              value={form.description}
              onChange={(x) => set("description", x)}
              max={limits.descriptionMax}
              rows={7}
              disabled={pending}
            />
            <ReadField
              label="Mesita tags"
              labelRight={
                <View style={styles.inline}>
                  {resetControl("tags")}
                  <Text role="caption" tone="muted" style={styles.num}>
                    {form.tags.length} / {limits.tagsPerPlaceMax}
                  </Text>
                </View>
              }
            >
              <ChipsField
                chips={form.tags.map((s) => {
                  const tag = tagBySlug.get(s);
                  return tag ? tagLabel(tag, lng) : s.replace(/_/g, " ");
                })}
                addLabel="Add tags"
                disabled={pending}
                onEdit={() => setTags(true)}
              />
            </ReadField>
            {resetError ? (
              <Text role="small" tone="danger" accessibilityRole="alert">
                {resetError}
              </Text>
            ) : null}
          </View>
        </SectionCard>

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
        <PictureBox placeId={place.id} gallery={form.photos} pick={form.picture} pending={pending} onPick={(url) => set("picture", url)} t={t} />

        <SectionCard icon="map-pin" title="Location" subtitle={t("profile.locationSubtitle")}>
          <View style={styles.fields}>
            <ReadField label="Google Place ID" auto>
              {place.google_place_id?.trim() || "—"}
            </ReadField>
            <ReadField label="Google Address" auto>
              {googleAddress(place)}
            </ReadField>
            <ReadField label="Mesita Zone" auto>
              {place.zone?.trim() || "—"}
            </ReadField>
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
          </View>
        </SectionCard>

        <SectionCard icon="clock" title="Hours" subtitle={zone ? t("profile.hoursSubtitleZone", { zone }) : t("profile.hoursSubtitle")}>
          <View style={styles.days}>
            {DAYS.map((d, i) => {
              const h = form.hours[d];
              const name = weekdayName(d, lng);
              return (
                <View key={d} style={[styles.day, i > 0 && styles.divider, h.closed && styles.closedDay]}>
                  <View style={styles.dayHead}>
                    <Text role="label" tone={h.closed ? "muted" : "ink"} style={styles.dayName}>
                      {name}
                    </Text>
                    {h.closed ? (
                      <Text role="caption" tone="muted" style={styles.italic}>
                        Closed
                      </Text>
                    ) : (
                      <View style={styles.times}>
                        <TimeField label={`${name} opens`} value={h.open} disabled={pending} onChange={(v) => setDay(d, { open: v })} />
                        <Text role="caption" tone="muted">
                          –
                        </Text>
                        <TimeField label={`${name} closes`} value={h.close} disabled={pending} onChange={(v) => setDay(d, { close: v })} />
                      </View>
                    )}
                    <Switch
                      on={!h.closed}
                      pending={pending}
                      label={`${name} ${h.closed ? "closed" : "open"}`}
                      onPress={() => setDay(d, h.closed ? { closed: false, open: h.open || "09:00", close: h.close || "21:00" } : { closed: true })}
                    />
                  </View>
                  {!h.closed
                    ? h.more.map((r, j) => (
                        <View key={j} style={styles.shift}>
                          <TimeField label={`${name} opens, shift ${j + 2}`} value={r.open} disabled={pending} onChange={(v) => setDay(d, { more: h.more.map((x, k) => (k === j ? { ...x, open: v } : x)) })} />
                          <Text role="caption" tone="muted">
                            –
                          </Text>
                          <TimeField label={`${name} closes, shift ${j + 2}`} value={r.close} disabled={pending} onChange={(v) => setDay(d, { more: h.more.map((x, k) => (k === j ? { ...x, close: v } : x)) })} />
                          <Pressable accessibilityRole="button" accessibilityLabel={`Remove ${name} shift ${j + 2}`} hitSlop={8} disabled={pending} onPress={() => setDay(d, { more: h.more.filter((_, k) => k !== j) })}>
                            <Text role="caption" tone="muted" style={styles.bold}>
                              Remove
                            </Text>
                          </Pressable>
                        </View>
                      ))
                    : null}
                </View>
              );
            })}
          </View>
        </SectionCard>

        <SectionCard icon="globe" title="Links">
          <View style={styles.fields}>
            {CHANNELS.map((c) => {
              const val = form.channels[c.key];
              if (c.readOnly) {
                return (
                  <ReadField key={c.key} label={c.label} icon={CHANNEL_ICON[c.key]} auto labelRight={val.trim() ? <OpenLink href={val} /> : undefined} trailing={<ChannelStat channel={c.key} place={place} t={t} lng={lng} />}>
                    {val.trim() || "—"}
                  </ReadField>
                );
              }
              if (c.key === "whatsapp_url") {
                return (
                  <ReadField key={c.key} label={c.label} icon={CHANNEL_ICON[c.key]} boxed={false}>
                    <PhoneField label={c.label} value={val ? `+${val.replace(/\D/g, "")}` : ""} disabled={pending} onChange={(full) => setChannel(c.key, full ? `https://wa.me/${full.replace(/\D/g, "")}` : "")} />
                  </ReadField>
                );
              }
              const verified = verifiedAction(c.key, val);
              return (
                <ReadField
                  key={c.key}
                  label={c.label}
                  icon={CHANNEL_ICON[c.key]}
                  labelRight={
                    val.trim() ? (
                      <View style={styles.inline}>
                        {verified ? (
                          <Text role="caption" tone="muted">
                            {verified}
                          </Text>
                        ) : null}
                        <OpenLink href={val} />
                      </View>
                    ) : undefined
                  }
                  trailing={<ChannelStat channel={c.key} place={place} t={t} lng={lng} />}
                >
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
                </ReadField>
              );
            })}
            <ReadField label="Phone" icon="phone" boxed={false} labelRight={form.phone.trim() ? <OpenLink href={`tel:${form.phone.replace(/\s+/g, "")}`} /> : undefined}>
              <PhoneField label="Phone" value={form.phone} disabled={pending} onChange={(x) => set("phone", x)} />
            </ReadField>
          </View>
        </SectionCard>

        <ReviewsBox place={place} staff={staff} lng={lng} />
      </ScrollView>
      {names.length || pending || savedOk || error ? (
        <SaveBar dirty={names.length} names={names} saving={pending} saved={savedOk} error={error} onDiscard={onDiscard} onSave={onSave} />
      ) : null}
      <FamiliesSheet open={families} onClose={() => setFamilies(false)} families={data.families} value={form.family_keys} max={limits.familiesPerPlaceMax} onChange={(v) => set("family_keys", v)} t={t} />
      <TagsSheet open={tags} onClose={() => setTags(false)} tags={data.tags} facets={data.facets} value={form.tags} max={limits.tagsPerPlaceMax} onChange={(v) => set("tags", v)} lng={lng} t={t} />
    </KeyboardAvoidingView>
  );
}

/** PREVIEW (web PreviewButton + PlacePreview), the first box: the saved
 *  profile exactly as guests see it, which on the phone is the guest place
 *  screen itself. The web's two notes sit on the card. */
function PreviewCard({ placeId, place, unsaved, t }: { placeId: string; place: ProfilePlace; unsaved: boolean; t: BusinessT }) {
  const router = useRouter();
  const enriching = place.content_state === "generating";
  const enriched = !enriching && (typeof place.enriched === "boolean" ? place.enriched : !!place.enriched_at?.trim());
  return (
    <View style={styles.preview}>
      <View style={styles.previewHead}>
        <View style={styles.eye}>
          <Icon name="eye" size={20} />
        </View>
        <View style={styles.flex}>
          <Text role="strong">{t("profile.previewTitle")}</Text>
          <Text role="small" tone="muted">
            {t("profile.previewLine")}
          </Text>
        </View>
      </View>
      {enriched ? null : <PreviewNote tone="blue">{t("profile.previewEnriching")}</PreviewNote>}
      {unsaved ? <PreviewNote tone="amber">{t("profile.previewUnsaved")}</PreviewNote> : null}
      <Button label="Preview" icon="eye" pill onPress={() => router.push(`/place/${placeId}`)} />
    </View>
  );
}

function PreviewNote({ tone, children }: { tone: "blue" | "amber"; children: string }) {
  const ink = tone === "blue" ? "statusBlueInk" : "statusAmberInk";
  return (
    <View style={[styles.note, { backgroundColor: tone === "blue" ? colors.statusBlue : colors.statusAmber }]}>
      <Icon name="info" size={16} color={colors[ink]} />
      <Text role="small" tone={ink} style={styles.flex}>
        {children}
      </Text>
    </View>
  );
}

/** The number a link earns, in its own box beside it; a muted dash with none. */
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
              <Text role="small" style={styles.bold}>
                {dec(stars, 1)}
              </Text>
              <Icon name="star-filled" size={12} color={colors.ink} />
            </View>
          ) : null}
          {n != null ? (
            <Text role="small" tone="muted" numberOfLines={1}>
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
          <Text role="small" style={styles.bold}>
            {dec(score, 3)}
          </Text>
          <Text role="small" tone="muted">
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
          <Text role="small" style={styles.bold}>
            {compactCount(n, lng)}
          </Text>
          <Text role="small" tone="muted" numberOfLines={1}>
            {t("profile.followersWord", { count: n })}
          </Text>
        </>
      );
    }
  } else {
    return null;
  }
  return (
    <View accessible accessibilityLabel={spoken || t("profile.noNumber")} style={styles.stat}>
      {body ?? (
        <Text role="small" tone="dim">
          —
        </Text>
      )}
    </View>
  );
}


const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.page },
  flex: { flex: 1, minWidth: 0 },
  preview: { gap: space.md, padding: space.lg, borderRadius: radius["2xl"], borderWidth: 1, borderColor: colors.border, backgroundColor: colors.paper },
  previewHead: { flexDirection: "row", alignItems: "center", gap: space.lg },
  eye: { width: 40, height: 40, borderRadius: radius.xl, alignItems: "center", justifyContent: "center", backgroundColor: colors.fill },
  note: { flexDirection: "row", alignItems: "flex-start", gap: space.sm, paddingHorizontal: space.md, paddingVertical: space.sm, borderRadius: radius.xl },
  body: { padding: space.lg, paddingTop: space.xl, paddingBottom: 120, gap: space.lg },
  bone: { height: 320, borderRadius: radius["2xl"] },
  fields: { gap: space.lg, marginTop: space.lg },
  inline: { flexDirection: "row", alignItems: "center", gap: space.sm },
  inlineWrap: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", columnGap: space.sm },
  reset: { color: colors.ink, textDecorationLine: "underline" },
  bold: { fontWeight: "600" },
  num: { fontVariant: ["tabular-nums"] },
  input: { minHeight: 24, padding: 0, color: colors.ink },
  mapBox: { height: 160, borderRadius: radius.xl, overflow: "hidden", borderWidth: 1, borderColor: colors.border },
  map: { flex: 1 },
  days: { marginTop: space.lg, borderRadius: radius.xl, borderWidth: 1, borderColor: colors.border, overflow: "hidden" },
  day: { paddingHorizontal: 14, paddingVertical: 10, gap: space.sm },
  divider: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
  closedDay: { backgroundColor: colors.fillSoft },
  dayHead: { flexDirection: "row", alignItems: "center", gap: space.md },
  dayName: { width: 92 },
  italic: { flex: 1, fontStyle: "italic" },
  times: { flex: 1, flexDirection: "row", alignItems: "center", gap: space.sm },
  shift: { flexDirection: "row", alignItems: "center", gap: space.sm, paddingLeft: 92 + space.md },
  stat: { flex: 1, minWidth: 0, height: 40, flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 14, borderRadius: radius.xl, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.fillSoft },
});
