import * as Crypto from "expo-crypto";
import { useRouter, type Href } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { Pressable, ScrollView, StyleSheet, TextInput, View } from "react-native";

import { FormScroll } from "@/components/form-scroll";
import { Icon } from "@/components/icon";
import { Sheet } from "@/components/sheet";
import { Spinner } from "@/components/spinner";
import { Text } from "@/components/text";
import { PlacePhoto } from "@/components/top-bar";
import { partnerRefusalOf, usePartnerCode } from "@/features/place";
import { EdgeError } from "@/lib/edge";
import { openCheckout, webReturnUrl } from "@/lib/web-return";
import { businessColors as colors, disabledOpacity, maxFontSizeMultiplier, radius, space } from "@/theme";

import { claimHref, placeRoot } from "../access/menu";
import { useBusinessIdentity } from "../access/queries";
import { useBusinessT } from "../access/words";
import { Box } from "../components/box";
import { ClaimForm } from "../components/claim-form";
import { OnboardingSteps } from "../components/onboarding-steps";
import { PageHead } from "../components/page-head";
import { YourPlaces } from "./places-screen";
import { Pill } from "../components/pill";
import { AddBody } from "../places/add-body";
import {
  createPlace,
  findPlaces,
  getAddTiers,
  getPaidAdd,
  startPaidAdd,
  type AddTiers,
  type ClaimablePlace,
  type FoundPlace,
  type PaidAddStatus,
} from "../places/api";

const MIN_QUERY = 2;
const SEARCH_DELAY_MS = 400;
const MINE_KEY = { owner: "search.mineOwner", pending: "search.minePending", expired: "search.mineExpired" } as const;
const CREATE_ERROR_KEY: Record<string, string> = { account_deleted: "search.accountDeleted" };
/** Checkout comes back here (MESITA-6478): webReturnUrl bounces to this path. */
const BUSINESS_ADD_PATH = "/business/add";
const RETURN_POLL_MS = 2_000;
const RETURN_POLL_FOR_MS = 30_000;
// MESITA-6926: a new place builds for about two minutes; the sheet asks again
// every 3 s and, after 5 minutes, says it will appear shortly.
const BUILD_POLL_MS = 3_000;
const BUILD_WAIT_MS = 5 * 60_000;
const firstPlan = (tiers: AddTiers): 0 | 1 | 2 => tiers.options.find((o) => o.recommended)?.plan ?? tiers.options[0]?.plan ?? 0;

/** SWITCH PLACE (MESITA-6720; web-business places/page.tsx + ClaimSearch):
 *  find any place on Mesita or Google Maps (Claim, or Add and claim, opens
 *  the claim) over Your places. /business/places and /business/add both
 *  draw it; Checkout comes back to /business/add.
 *  MESITA-6478: with premier_subscriptions on and adding paid, Add and claim
 *  first shows Standard / Pro / Max and pays in Stripe Checkout (the system
 *  sheet); back here, it asks until the place is created and opens its claim.
 *  Choosing a tier grants no control of the place. */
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
  const [claiming, setClaiming] = useState<{ place: ClaimablePlace; added: boolean } | null>(null);
  // MESITA-6926: the added place's first build is running; the sheet waits.
  const [building, setBuilding] = useState(false);
  // MESITA-6478: the tier step (undefined: not read for this sheet; null: the
  // free add), the picked plan, and what the paid add's status says.
  const [tiers, setTiers] = useState<AddTiers | null | undefined>(undefined);
  const [plan, setPlan] = useState<0 | 1 | 2 | null>(null);
  // The referral code (MESITA-6759), off either option; the server's totals.
  const partner = usePartnerCode({ enabled: !!tiers, listCents: (tiers?.options ?? []).map((o) => o.total_cents) });
  const [payNote, setPayNote] = useState<string | null>(null);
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

  // The tier step's read, once per sheet (it writes the add funnel's tier_shown).
  function openAdd(p: FoundPlace) {
    setAddError(null);
    setPayNote(null);
    setPicked(p);
    setTiers(undefined);
    setPlan(null);
    getAddTiers().then(
      (r) => setTiers(r),
      () => setTiers(null),
    );
  }

  async function openClaimOf(placeId: string, added: boolean) {
    const hit = (await findPlaces({ placeId }).catch(() => []))[0];
    setPicked(null);
    if (hit?.id) setClaiming({ place: hit as ClaimablePlace, added });
    else router.push(claimHref(placeId) as Href);
  }

  /** Waits while the place builds, asking the get-or-create door again
   *  (MESITA-6926). False when it gave up: the sheet says it comes shortly. */
  async function waitBuilt(googlePlaceId: string): Promise<boolean> {
    setBuilding(true);
    const since = Date.now();
    try {
      for (;;) {
        await new Promise((done) => setTimeout(done, BUILD_POLL_MS));
        const again = await createPlace(googlePlaceId).catch(() => null);
        if (again && !again.building) return true;
        if (Date.now() - since >= BUILD_WAIT_MS) {
          note(t("add.buildingSlow"));
          return false;
        }
      }
    } finally {
      setBuilding(false);
    }
  }

  /** The paid add: Checkout in the system sheet, then its status until the place exists. */
  async function payAndAdd(p: FoundPlace & { google_place_id: string }, t2: AddTiers): Promise<"done" | "free"> {
    const started = await startPaidAdd({ googlePlaceId: p.google_place_id, name: p.name ?? null, plan: plan ?? firstPlan(t2), returnUrl: webReturnUrl(BUSINESS_ADD_PATH), flowId: t2.flowId, partnerCode: partner.applied?.code ?? null });
    if (started.kind === "free") return "free";
    if (started.kind === "exists") {
      if (started.building && !(await waitBuilt(p.google_place_id))) return "done";
      await openClaimOf(started.placeId, false);
      return "done";
    }
    const end = await openCheckout(started.url, BUSINESS_ADD_PATH);
    const cancelled = end.kind !== "returned" || end.params.cancel === "1";
    const since = Date.now();
    let buildSince: number | null = null;
    for (;;) {
      let status: PaidAddStatus | null = null;
      let placeId: string | null = null;
      let placeBuilding = false;
      try {
        ({ status, placeId, building: placeBuilding } = await getPaidAdd(started.rowId, cancelled));
      } catch {
        // a dropped read asks again below
      }
      if (status === "created" && placeId && placeBuilding) {
        // Created, still building (MESITA-6926): keep asking.
        buildSince ??= Date.now();
        if (Date.now() - buildSince >= BUILD_WAIT_MS) return note(t("add.buildingSlow"));
        setPayNote(t("add.building"));
        await new Promise((done) => setTimeout(done, BUILD_POLL_MS));
        continue;
      }
      if (status === "created" && placeId) {
        setPayNote(null);
        await openClaimOf(placeId, true);
        return "done";
      }
      if (status === "expired" || (cancelled && status === "open")) return note(t("add.tiers.notFinished"));
      if (status === "refunded" || status === "refund_pending") return note(t("add.tiers.refunded"));
      if (status === "disputed") return note(t("add.tiers.review"));
      if (Date.now() - since >= RETURN_POLL_FOR_MS) return note(t("add.tiers.slow"));
      setPayNote(t("add.tiers.waiting"));
      await new Promise((done) => setTimeout(done, RETURN_POLL_MS));
    }
  }
  function note(text: string): "done" {
    setPayNote(null);
    setAddError(text);
    return "done";
  }

  async function add(p: FoundPlace) {
    if (!p.google_place_id || adding || tiers === undefined) return;
    setAdding(p.google_place_id);
    setAddError(null);
    try {
      if (tiers && (await payAndAdd({ ...p, google_place_id: p.google_place_id }, tiers)) === "done") return;
      const made = await createPlace(p.google_place_id);
      session.current = null;
      if (made.building && !(await waitBuilt(p.google_place_id))) return;
      const hit = (await findPlaces({ placeId: made.placeId }).catch(() => []))[0];
      setPicked(null);
      if (hit?.id) setClaiming({ place: hit as ClaimablePlace, added: made.created });
      else router.push(claimHref(made.placeId) as Href);
    } catch (e) {
      const refused = partnerRefusalOf(e);
      if (refused) return partner.refuse(refused.status, refused.message);
      const code = e instanceof EdgeError ? e.code : null;
      setAddError(code && CREATE_ERROR_KEY[code] ? t(CREATE_ERROR_KEY[code]) : e instanceof Error ? e.message : String(e));
    } finally {
      setAdding(null);
      setPayNote(null);
    }
  }

  const typed = q.trim().length >= MIN_QUERY;
  const empty = typed && rows !== null && rows.length === 0 && !busy;
  const shown = typed ? rows : preliminary;
  const unnamed = t("places.unnamed");

  return (
    <FormScroll style={styles.page} contentContainerStyle={styles.body}>
      <PageHead title="Switch place" sub={t("places.sub")} />
      <Box>
        <View style={styles.words}>
          <Text role="boxTitle" accessibilityRole="header">{t("search.findTitle")}</Text>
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
                  <Row key={key} first={i === 0} photo={p.photo ?? null} name={p.name ?? unnamed} sub={t(MINE_KEY.owner)} onPress={() => router.push(placeRoot(id) as Href)}>
                    <Tag label="Open" />
                  </Row>
                );
              }
              if (p.id) {
                const place = p as ClaimablePlace;
                const sub = p.mine ? t(MINE_KEY[p.mine]) : p.claimed_by ? t("search.claimedBy", { who: p.claimed_by }) : (p.address ?? "");
                return (
                  <Row key={key} first={i === 0} photo={p.photo ?? null} name={p.name ?? unnamed} sub={sub} onPress={() => setClaiming({ place, added: false })}>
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
                  onPress={() => openAdd(p)}
                >
                  <Tag label="Add and claim" primary />
                </Row>
              );
            })}
          </View>
        ) : null}
      </Box>

      {/* Your places under the search (MESITA-6720): one page to pick,
          claim or create a place. */}
      <YourPlaces />

      <Sheet open={picked !== null} onClose={() => !adding && setPicked(null)} flush>
        {picked?.google_place_id ? (
          <AddBody
            key={picked.google_place_id}
            place={picked}
            t={t}
            adding={adding === picked.google_place_id}
            building={building}
            error={addError}
            tierStep={tiers ? { tiers, plan: plan ?? firstPlan(tiers), onPlan: setPlan, partner } : null}
            payNote={payNote}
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
                {t("claim.added", { name: claiming.place.name ?? t("claim.yourPlace") })}
              </Text>
            ) : null}
            <ClaimForm place={claiming.place} t={t} />
          </ScrollView>
        ) : null}
      </Sheet>
    </FormScroll>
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
  searchButton: { width: 44, height: 44, borderRadius: 22, backgroundColor: colors.business, alignItems: "center", justifyContent: "center" },
  error: { flexDirection: "row", alignItems: "center", gap: space.md, padding: space.md, borderRadius: radius.xl, backgroundColor: colors.dangerSoft },
  eyebrow: { textTransform: "uppercase", letterSpacing: 1.4 },
  row: { flexDirection: "row", alignItems: "center", gap: space.lg, paddingVertical: space.md, paddingHorizontal: space.xs },
  divider: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
  pressed: { backgroundColor: colors.fillSoft },
  flex: { flex: 1, minWidth: 0 },
  tag: { flexDirection: "row", alignItems: "center", gap: 4, paddingHorizontal: space.md, paddingVertical: 6, borderRadius: radius.full },
  tagPrimary: { backgroundColor: colors.business },
  tagSecondary: { borderWidth: 1, borderColor: colors.border },
  sheetBody: { padding: 20, paddingTop: space.xxl, gap: 20 },
  close: { position: "absolute", top: space.lg, right: space.lg, width: 32, height: 32, borderRadius: 16, backgroundColor: colors.fill, alignItems: "center", justifyContent: "center", zIndex: 1 },
  claimHead: { alignItems: "center", gap: space.sm, paddingHorizontal: space.xl },
  eyebrowRow: { flexDirection: "row", alignItems: "center", gap: space.sm },
  center: { textAlign: "center" },
});
