import * as Crypto from "expo-crypto";
import { Image } from "expo-image";
import { useRouter, type Href } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { Pressable, ScrollView, StyleSheet, TextInput, View } from "react-native";

import { Icon } from "@/components/icon";
import { Sheet } from "@/components/sheet";
import { Spinner } from "@/components/spinner";
import { Text } from "@/components/text";
import { PlacePhoto } from "@/components/top-bar";
import { EdgeError } from "@/lib/edge";
import { colors, disabledOpacity, maxFontSizeMultiplier, pressedStyle, radius, space } from "@/theme";

import { claimHref, placeHref } from "../access/menu";
import { useBusinessIdentity } from "../access/queries";
import { useBusinessT, type BusinessT } from "../access/words";
import { Box } from "../components/box";
import { ClaimForm } from "../components/claim-form";
import { EnrichingTag, GenerateSteps } from "../components/generate-steps";
import { OnboardingSteps } from "../components/onboarding-steps";
import { PageHead } from "../components/page-head";
import { Pill } from "../components/pill";
import { createPlace, findPlaces, previewGooglePlace, type ClaimablePlace, type FoundPlace, type GooglePreview } from "../places/api";

const MIN_QUERY = 2;
const SEARCH_DELAY_MS = 400;
const MINE_KEY = { owner: "search.mineOwner", pending: "search.minePending", expired: "search.mineExpired" } as const;
const CREATE_ERROR_KEY: Record<string, string> = { account_deleted: "search.accountDeleted" };

/** ADD A PLACE (web-business add/page.tsx + ClaimSearch): find your place on
 *  Mesita or Google Maps; Claim, or Add and claim, opens the claim. */
export function AddScreen() {
  const router = useRouter();
  const identity = useBusinessIdentity();
  const t = useBusinessT(identity.data?.flags.business_language === true);
  const [q, setQ] = useState("");
  const [rows, setRows] = useState<FoundPlace[] | null>(null);
  const [preliminary, setPreliminary] = useState<FoundPlace[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [tooShort, setTooShort] = useState(false);
  const [adding, setAdding] = useState<string | null>(null);
  const [picked, setPicked] = useState<FoundPlace | null>(null);
  const [addError, setAddError] = useState<string | null>(null);
  const [claiming, setClaiming] = useState<{ place: ClaimablePlace; added: boolean; enriching: boolean } | null>(null);
  const session = useRef<string | null>(null);
  const seq = useRef(0);

  async function search(text: string) {
    const query = text.trim();
    if (query.length < MIN_QUERY) {
      setTooShort(true);
      return;
    }
    const mine = ++seq.current;
    setBusy(true);
    setError(null);
    session.current ??= Crypto.randomUUID();
    try {
      const found = await findPlaces({ q: query, sessionToken: session.current });
      if (mine !== seq.current) return;
      setRows(found);
    } catch (e) {
      if (mine !== seq.current) return;
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      if (mine === seq.current) setBusy(false);
    }
  }

  useEffect(() => {
    let live = true;
    findPlaces({ q: "" }).then(
      (r) => live && setPreliminary(r),
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, []);

  // Search as you type, after a short pause; a newer key cancels it.
  const pause = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => {
    if (pause.current) clearTimeout(pause.current);
  }, []);

  async function add(p: FoundPlace) {
    if (!p.google_place_id || adding) return;
    setAdding(p.google_place_id);
    setAddError(null);
    try {
      const made = await createPlace(p.google_place_id);
      session.current = null;
      const hit = (await findPlaces({ placeId: made.placeId }).catch(() => []))[0];
      setPicked(null);
      if (hit?.id) setClaiming({ place: hit as ClaimablePlace, added: made.created, enriching: made.enriching });
      else router.push(claimHref(made.placeId) as Href);
    } catch (e) {
      const code = e instanceof EdgeError ? e.code : null;
      setAddError(code && CREATE_ERROR_KEY[code] ? t(CREATE_ERROR_KEY[code]) : e instanceof Error ? e.message : String(e));
    } finally {
      setAdding(null);
    }
  }

  const typed = q.trim().length >= MIN_QUERY;
  const empty = typed && rows !== null && rows.length === 0 && !busy;
  const shown = typed ? rows : preliminary;
  const unnamed = t("places.unnamed");

  return (
    <ScrollView style={styles.page} contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
      <PageHead title={t("places.addTitle")} sub={t("places.addSub")} />
      <OnboardingSteps current={2} t={t} />
      <Box>
        <View style={styles.words}>
          <Text role="heading">{t("search.findTitle")}</Text>
          <Text role="small" tone="muted">
            {t("search.findSub")}
          </Text>
        </View>
        <View style={styles.searchRow}>
          <TextInput
            value={q}
            onChangeText={(v) => {
              setQ(v);
              seq.current++;
              setRows(null);
              setBusy(false);
              setError(null);
              setTooShort(false);
              if (pause.current) clearTimeout(pause.current);
              if (v.trim().length >= MIN_QUERY) pause.current = setTimeout(() => void search(v), SEARCH_DELAY_MS);
            }}
            onSubmitEditing={() => void search(q)}
            placeholder={t("search.placeholder")}
            placeholderTextColor={colors.muted}
            accessibilityLabel={t("search.aria")}
            returnKeyType="search"
            autoFocus
            autoCorrect={false}
            maxFontSizeMultiplier={maxFontSizeMultiplier}
            style={styles.input}
          />
          <Pressable accessibilityRole="button" accessibilityLabel="Search" disabled={busy} onPress={() => void search(q)} style={[styles.searchButton, busy && { opacity: disabledOpacity }]}>
            {busy ? <Spinner onInk size="sm" /> : <Icon name="search" size={16} color={colors.onInk} />}
          </Pressable>
        </View>
        {tooShort && !typed ? (
          <Text role="small" tone="muted">
            {t("search.tooShort", { n: MIN_QUERY })}
          </Text>
        ) : null}
        {busy && typed ? (
          <Text role="small" tone="muted" accessibilityLiveRegion="polite">
            {t("search.searching")}
          </Text>
        ) : null}
        {error ? (
          <View style={styles.error} accessibilityRole="alert">
            <Text role="small" tone="danger" style={styles.flex}>
              {t("search.failed")} {error}
            </Text>
            <Pill label="Try again" onPress={() => void search(q)} />
          </View>
        ) : null}
        {empty ? (
          <Text role="small" tone="muted">
            {t("search.empty")}
          </Text>
        ) : null}
        {!typed && shown && shown.length > 0 ? (
          <Text role="tag" tone="muted" style={styles.eyebrow}>
            {t("search.onMesita")}
          </Text>
        ) : null}
        {shown && shown.length > 0 && !empty ? (
          <View>
            {shown.map((p, i) => {
              const key = p.id ?? p.google_place_id ?? `${p.name}-${i}`;
              if (p.id && p.mine === "owner") {
                const id = p.id;
                return (
                  <Row key={key} first={i === 0} photo={p.photo ?? null} name={p.name ?? unnamed} sub={t(MINE_KEY.owner)} onPress={() => router.push(placeHref(id, "profile") as Href)}>
                    <Tag label="Open" />
                  </Row>
                );
              }
              if (p.id) {
                const place = p as ClaimablePlace;
                const sub = p.mine ? t(MINE_KEY[p.mine]) : p.claimed_by ? t("search.claimedBy", { who: p.claimed_by }) : (p.address ?? "");
                return (
                  <Row key={key} first={i === 0} photo={p.photo ?? null} name={p.name ?? unnamed} sub={sub} onPress={() => setClaiming({ place, added: false, enriching: false })}>
                    <Tag label={p.claimed_by && !p.mine ? "Claimed" : "Claim"} />
                  </Row>
                );
              }
              return (
                <Row
                  key={key}
                  first={i === 0}
                  photo={null}
                  name={p.name ?? unnamed}
                  sub={`${t("search.notOnMesita")}${p.address ? ` · ${p.address}` : ""}`}
                  onPress={() => {
                    setAddError(null);
                    setPicked(p);
                  }}
                >
                  <Tag label="Add and claim" primary />
                </Row>
              );
            })}
          </View>
        ) : null}
      </Box>

      <Sheet open={picked !== null} onClose={() => !adding && setPicked(null)} flush>
        {picked?.google_place_id ? (
          <AddBody
            key={picked.google_place_id}
            place={picked}
            t={t}
            adding={adding === picked.google_place_id}
            error={addError}
            onConfirm={() => void add(picked)}
            onClose={() => setPicked(null)}
          />
        ) : null}
      </Sheet>

      <Sheet open={claiming !== null} onClose={() => setClaiming(null)} flush>
        {claiming ? (
          <ScrollView key={claiming.place.id} contentContainerStyle={styles.sheetBody} keyboardShouldPersistTaps="handled">
            <Close onPress={() => setClaiming(null)} />
            <OnboardingSteps current={3} t={t} />
            <View style={styles.claimHead}>
              <PlacePhoto photo={claiming.place.photo ?? null} size={64} />
              <View style={styles.eyebrowRow}>
                <Text role="caption" tone="muted">
                  {t("claim.eyebrow")}
                </Text>
                {claiming.enriching ? <EnrichingTag t={t} /> : null}
              </View>
              <Text role="heading" style={styles.center}>
                {claiming.place.name ?? unnamed}
              </Text>
              {claiming.place.address ? (
                <Text role="small" tone="muted" numberOfLines={2} style={styles.center}>
                  {claiming.place.address}
                </Text>
              ) : null}
            </View>
            {claiming.added ? (
              <Text role="small" tone="muted" style={styles.center}>
                {t(claiming.enriching ? "claim.addedEnriching" : "claim.added", { name: claiming.place.name ?? t("claim.yourPlace") })}
              </Text>
            ) : null}
            <ClaimForm place={claiming.place} t={t} />
          </ScrollView>
        ) : null}
      </Sheet>
    </ScrollView>
  );
}

function AddBody({
  place,
  t,
  adding,
  error,
  onConfirm,
  onClose,
}: {
  place: FoundPlace;
  t: BusinessT;
  adding: boolean;
  error: string | null;
  onConfirm: () => void;
  onClose: () => void;
}) {
  // undefined while the read runs, null when it failed.
  const [preview, setPreview] = useState<GooglePreview | null | undefined>(undefined);
  useEffect(() => {
    let live = true;
    if (!place.google_place_id) return;
    previewGooglePlace(place.google_place_id).then(
      (r) => live && setPreview(r),
      () => live && setPreview(null),
    );
    return () => {
      live = false;
    };
  }, [place.google_place_id]);
  const name = preview?.name || place.name || t("places.unnamed");
  const address = preview?.address || place.address;
  const rating = preview?.rating ? preview.rating.toFixed(1) : null;
  return (
    <ScrollView contentContainerStyle={styles.addBody}>
      <View style={styles.hero}>
        {preview?.photoUrl ? (
          <Image source={{ uri: preview.photoUrl }} style={StyleSheet.absoluteFill} contentFit="cover" />
        ) : (
          <Icon name="map-pin" size={32} color={colors.muted} />
        )}
        {preview?.photoUrl && preview.photoAuthor ? (
          <View style={styles.credit}>
            <Text role="caption" tone="onPhoto">
              {t("add.photoBy", { author: preview.photoAuthor })}
            </Text>
          </View>
        ) : null}
        <Pressable accessibilityRole="button" accessibilityLabel="Close" disabled={adding} onPress={onClose} style={styles.heroClose}>
          <Icon name="x" size={16} />
        </Pressable>
      </View>
      <View style={styles.addWords}>
        <Text role="heading">{name}</Text>
        {preview?.category || rating ? (
          <View style={styles.meta}>
            {preview?.category ? (
              <Text role="small" tone="muted">
                {preview.category}
              </Text>
            ) : null}
            {preview?.category && rating ? (
              <Text role="small" tone="muted">
                ·
              </Text>
            ) : null}
            {rating ? (
              <>
                <Icon name="star-filled" size={14} color={colors.muted} />
                <Text role="small" tone="muted">
                  {rating}
                  {preview?.reviewCount ? ` (${preview.reviewCount.toLocaleString("en-US")})` : ""}
                </Text>
              </>
            ) : null}
          </View>
        ) : null}
        {address ? (
          <Text role="small" tone="muted">
            {address}
          </Text>
        ) : null}
        <Text role="small" tone="muted">
          {t("add.notOnMesita")}
        </Text>
        {error ? (
          <Text role="small" tone="danger" accessibilityRole="alert">
            {error}
          </Text>
        ) : null}
        {adding ? (
          <View style={styles.addingBox}>
            <GenerateSteps t={t} />
            <Text role="small" tone="muted" style={styles.center}>
              {t("add.adding")}
            </Text>
          </View>
        ) : (
          <View style={styles.addButtons}>
            <Pressable accessibilityRole="button" onPress={onConfirm} style={({ pressed }) => [styles.addPrimary, pressed && pressedStyle]}>
              <Icon name="plus" size={16} color={colors.onInk} />
              <Text role="label" tone="onInk">
                Add and claim
              </Text>
            </Pressable>
            <Pressable accessibilityRole="button" onPress={onClose} style={({ pressed }) => [styles.addCancel, pressed && pressedStyle]}>
              <Text role="label">Cancel</Text>
            </Pressable>
          </View>
        )}
      </View>
    </ScrollView>
  );
}

function Row({ first, photo, name, sub, onPress, children }: { first: boolean; photo: string | null; name: string; sub: string; onPress: () => void; children: React.ReactNode }) {
  return (
    <Pressable accessibilityRole="button" onPress={onPress} style={({ pressed }) => [styles.row, !first && styles.divider, pressed && styles.pressed]}>
      <PlacePhoto photo={photo} size={48} />
      <View style={styles.flex}>
        <Text role="body" numberOfLines={1}>
          {name}
        </Text>
        <Text role="small" tone="muted" numberOfLines={1}>
          {sub}
        </Text>
      </View>
      {children}
    </Pressable>
  );
}

function Tag({ label, primary = false }: { label: string; primary?: boolean }) {
  return (
    <View style={[styles.tag, primary ? styles.tagPrimary : styles.tagSecondary]}>
      {primary ? <Icon name="plus" size={14} color={colors.onInk} /> : null}
      <Text role="label" tone={primary ? "onInk" : "ink"}>
        {label}
      </Text>
    </View>
  );
}

function Close({ onPress }: { onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel="Close" onPress={onPress} style={styles.close}>
      <Icon name="x" size={16} color={colors.muted} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.page },
  body: { padding: space.lg, paddingTop: space.xl, paddingBottom: space.xxl, gap: space.xl },
  words: { gap: space.xs },
  searchRow: { flexDirection: "row", gap: space.sm },
  input: { flex: 1, minWidth: 0, height: 44, paddingHorizontal: space.md, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.paper, color: colors.ink },
  searchButton: { width: 44, height: 44, borderRadius: 22, backgroundColor: colors.ink, alignItems: "center", justifyContent: "center" },
  error: { flexDirection: "row", alignItems: "center", gap: space.md, padding: space.md, borderRadius: radius.xl, backgroundColor: colors.dangerSoft },
  eyebrow: { textTransform: "uppercase", letterSpacing: 1.4 },
  row: { flexDirection: "row", alignItems: "center", gap: space.lg, paddingVertical: space.md, paddingHorizontal: space.xs },
  divider: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
  pressed: { backgroundColor: colors.fillSoft },
  flex: { flex: 1, minWidth: 0 },
  tag: { flexDirection: "row", alignItems: "center", gap: 4, paddingHorizontal: space.md, paddingVertical: 6, borderRadius: radius.full },
  tagPrimary: { backgroundColor: colors.ink },
  tagSecondary: { borderWidth: 1, borderColor: colors.border },
  sheetBody: { padding: 20, paddingTop: space.xxl, gap: 20 },
  close: { position: "absolute", top: space.lg, right: space.lg, width: 32, height: 32, borderRadius: 16, backgroundColor: colors.fill, alignItems: "center", justifyContent: "center", zIndex: 1 },
  claimHead: { alignItems: "center", gap: space.sm, paddingHorizontal: space.xl },
  eyebrowRow: { flexDirection: "row", alignItems: "center", gap: space.sm },
  center: { textAlign: "center" },
  addBody: { paddingBottom: space.xxl },
  hero: { aspectRatio: 16 / 10, backgroundColor: colors.fill, alignItems: "center", justifyContent: "center", overflow: "hidden" },
  credit: { position: "absolute", left: space.md, bottom: space.sm, paddingHorizontal: space.sm, paddingVertical: 2, borderRadius: radius.full, backgroundColor: colors.dim },
  heroClose: { position: "absolute", top: space.md, right: space.md, width: 36, height: 36, borderRadius: 18, backgroundColor: colors.paperGlass, alignItems: "center", justifyContent: "center" },
  addWords: { padding: 20, gap: space.md },
  meta: { flexDirection: "row", alignItems: "center", gap: 6 },
  addingBox: { alignItems: "center", gap: space.sm, paddingVertical: space.xs },
  addButtons: { gap: space.sm },
  addPrimary: { height: 44, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6, borderRadius: radius.full, backgroundColor: colors.ink },
  addCancel: { height: 44, alignItems: "center", justifyContent: "center", borderRadius: radius.full, borderWidth: 1, borderColor: colors.border },
});
