import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useRouter, type Href } from "expo-router";
import { useState } from "react";
import { Alert, StyleSheet, View } from "react-native";

import { Field } from "@/components/field";
import { StatusBox } from "@/components/status-box";
import { Text } from "@/components/text";
import { PlacePhoto } from "@/components/top-bar";
import { useSession } from "@/features/auth";
import { EdgeError } from "@/lib/edge";
import { useLocale } from "@/lib/i18n/useT";
import { space } from "@/theme";

import { businessKeys } from "../access/queries";
import { commerceHref, placeHref } from "../access/menu";
import { forgetPlace } from "../access/side";
import type { BusinessT } from "../access/words";
import { Pill } from "../components/pill";
import { FreeRow, PlainCard } from "../components/settings-card";
import { leavePlace } from "../general/api";
import { day, money, when } from "../monitor/model";
import { attempt } from "../payments/rules";
import { decideJoinRequest, getMyPlaces, answerPlaceOpen, removePlace, transferPlace, type JoinRequest, type OwnedPlace, type PlaceOffer } from "./api";

// PLACES' OWN CARDS (web-business places/page.tsx, MESITA-7554; phone
// MESITA-7584): Offered to you and Requests, each only when it has rows, and
// the Transfer, Remove and Leave of each row of Your places. A window on the
// web is the phone's alert here; the server decides every rule.

const timezone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;

/** The query key of business-my-places-get. */
const myPlacesKey = (guestId: string | null) => ["business", "my-places", guestId] as const;

export function useMyPlaces() {
  const { guestId } = useSession();
  return useQuery({ queryKey: myPlacesKey(guestId), queryFn: ({ signal }) => getMyPlaces(signal), enabled: guestId !== null });
}

/** Both reads again: what you own and who you are to Business. */
function useReread() {
  const { guestId } = useSession();
  const client = useQueryClient();
  return () => {
    void client.invalidateQueries({ queryKey: myPlacesKey(guestId) });
    void client.invalidateQueries({ queryKey: businessKeys.identity(guestId) });
  };
}

/** A refusal in the web's words (owner.refused.<code>), else the server's sentence. */
function said(t: BusinessT, r: { error: string; code?: string | null }): string {
  if (!r.code) return r.error;
  const key = `owner.refused.${r.code}`;
  const w = t(key, { defaultValue: r.error });
  return w === key ? r.error : w;
}

function steps(t: BusinessT, prefix: string): string {
  return [1, 2, 3].map((n) => `${n}. ${t(`${prefix}${n}`)}`).join("\n");
}

/** Places another person offered you (the web's PlaceOffersCard). Accepting
 *  makes the place yours, with the credit its guests hold, cannot be undone,
 *  and opens its Commerce steps. */
export function OffersCard({ offers, t }: { offers: PlaceOffer[]; t: BusinessT }) {
  const router = useRouter();
  const reread = useReread();
  const lng = useLocale();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [openedAt] = useState(() => Date.now());
  const name = (o: PlaceOffer) => o.name ?? t("places.unnamed");
  const waits = (o: PlaceOffer) => (o.opens_at ? new Date(o.opens_at).getTime() > openedAt : false);

  async function answer(o: PlaceOffer, action: "accept" | "decline", held: { owed_cents: number; currency: string | null } | null) {
    setBusy(true);
    setError(null);
    const change = action === "accept" && held ? { action, owed_cents: held.owed_cents, ...(held.currency ? { currency: held.currency } : {}) } : { action };
    try {
      await transferPlace(o.place_id, change);
      reread();
      if (action === "accept") router.push(commerceHref(o.place_id, "setup") as Href);
    } catch (err) {
      const e = err instanceof EdgeError ? err : null;
      // The credit rose since the page read it: ask again with the new amount.
      if (e?.code === "changed" && typeof e.body.owed_cents === "number") {
        const fresh = { owed_cents: e.body.owed_cents, currency: typeof e.body.currency === "string" ? e.body.currency : null };
        setError(t("owner.takeChanged", { amount: fresh.currency ? money(fresh.owed_cents, fresh.currency) : String(fresh.owed_cents / 100) }));
        ask(o, "accept", fresh);
      } else {
        if (!e || (e.status ?? 500) >= 500) reread();
        setError(e ? said(t, { error: e.message, code: e.kind === "refusal" ? e.code : null }) : err instanceof Error ? err.message : String(err));
      }
    } finally {
      setBusy(false);
    }
  }

  function ask(o: PlaceOffer, action: "accept" | "decline", fresh?: { owed_cents: number; currency: string | null }) {
    const held = fresh ?? (typeof o.owed_cents === "number" ? { owed_cents: o.owed_cents, currency: o.currency ?? null } : null);
    const body =
      action === "decline"
        ? t("owner.refuseBody")
        : [
            held ? (held.owed_cents > 0 && held.currency ? t("owner.takeCredit", { amount: money(held.owed_cents, held.currency) }) : t("owner.takeNoCredit")) : null,
            steps(t, "owner.takeStep"),
            t("owner.cannotUndo"),
          ]
            .filter(Boolean)
            .join("\n\n");
    Alert.alert(t(action === "accept" ? "owner.takeTitle" : "owner.refuseTitle", { name: name(o) }), body, [
      { text: t("common.label.cancel"), style: "cancel" },
      { text: t(action === "accept" ? "owner.label.accept" : "owner.label.decline"), style: "destructive", onPress: () => void answer(o, action, held) },
    ]);
  }

  return (
    <PlainCard title={t("owner.label.offeredToYou")} count={String(offers.length)}>
      {offers.map((o) => (
        <FreeRow key={o.place_id} style={styles.row}>
          <PlacePhoto photo={o.photo ?? null} size={40} />
          <View style={styles.words}>
            <Text role="rowStrong">{name(o)}</Text>
            <Text role="small" tone="muted">
              {t("owner.offerFrom", { from: o.from ?? t("general.label.unnamed") })}
            </Text>
            {o.opens_at && o.ends_at ? (
              <Text role="small" tone="muted">
                {waits(o) ? `${t("owner.offerOpens", { opens: when(o.opens_at, timezone(), lng) })} ` : ""}
                {t("owner.offerEnds", { ends: day(o.ends_at, timezone(), lng) })}
              </Text>
            ) : null}
            <View style={styles.actions}>
              <Pill label={t("owner.label.decline")} disabled={busy} onPress={() => ask(o, "decline")} />
              {waits(o) ? null : <Pill primary label={t("owner.label.accept")} disabled={busy} onPress={() => ask(o, "accept")} />}
            </View>
          </View>
        </FreeRow>
      ))}
      {error ? (
        <FreeRow>
          <Text role="small" tone="danger" accessibilityRole="alert">
            {error}
          </Text>
        </FreeRow>
      ) : null}
    </PlainCard>
  );
}

/** Who asks to join one of your places (the web's JoinRequestsCard): only
 *  what Mesita checked, their Google email and how they proved it. */
export function RequestsCard({ requests, t }: { requests: JoinRequest[]; t: BusinessT }) {
  const reread = useReread();
  const lng = useLocale();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const who = (r: JoinRequest) => r.email ?? t("general.label.unnamed");

  function ask(r: JoinRequest, role: "editor" | "viewer" | null) {
    const place = r.place ?? t("places.unnamed");
    const label = t(role === "editor" ? "owner.label.acceptEditor" : role ? "owner.label.acceptViewer" : "owner.label.decline");
    const body = role ? `${t(`general.teamRole_${role}`)} ${t("owner.acceptBody", { place })}` : t("owner.declineBody");
    Alert.alert(t(role ? "owner.acceptTitle" : "owner.declineTitle", { name: who(r) }), body, [
      { text: t("common.label.cancel"), style: "cancel" },
      {
        text: label,
        style: role ? "default" : "destructive",
        onPress: () => {
          setBusy(true);
          setError(null);
          void attempt(decideJoinRequest(r.id, role)).then((res) => {
            setBusy(false);
            if (!res.ok) return setError(res.error);
            reread();
          });
        },
      },
    ]);
  }

  return (
    <PlainCard title={t("owner.label.requests")} sub={t("owner.requestsAbout")} count={String(requests.length)}>
      {requests.map((r) => (
        <FreeRow key={r.id} style={styles.row}>
          <View style={styles.words}>
            <Text role="rowStrong">{who(r)}</Text>
            <Text role="small" tone="muted">
              {t(`owner.proof_${r.method}`, { place: r.place ?? t("places.unnamed"), date: day(r.created_at, timezone(), lng) })}
            </Text>
            <View style={styles.actions}>
              <Pill label={t("owner.label.decline")} disabled={busy} onPress={() => ask(r, null)} />
              <Pill label={t("owner.label.acceptViewer")} disabled={busy} onPress={() => ask(r, "viewer")} />
              <Pill primary label={t("owner.label.acceptEditor")} disabled={busy} onPress={() => ask(r, "editor")} />
            </View>
          </View>
        </FreeRow>
      ))}
      {error ? (
        <FreeRow>
          <Text role="small" tone="danger" accessibilityRole="alert">
            {error}
          </Text>
        </FreeRow>
      ) : null}
    </PlainCard>
  );
}

/** One row's own lines and buttons on Your places (the web's
 *  OwnedPlacesCard): Closing, the open offer, then Transfer and Remove for
 *  its owner, Leave for anyone else on its team; Mesita staff use Admin. */
export function RowActions({ place, placeId, name, owned, staff, t }: { place: OwnedPlace | null; placeId: string; name: string; owned: boolean; staff: boolean; t: BusinessT }) {
  const router = useRouter();
  const reread = useReread();
  const lng = useLocale();
  const [moving, setMoving] = useState(false);
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  async function run<T>(p: () => Promise<T>, then?: (v: T) => void) {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const v = await p();
      then?.(v);
      reread();
    } catch (err) {
      const e = err instanceof EdgeError ? err : null;
      if (!e || (e.status ?? 500) >= 500) reread();
      setError(e ? said(t, { error: e.message, code: e.kind === "refusal" ? e.code : null }) : err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  const remove = () =>
    Alert.alert(t("owner.removeTitle", { name }), t("owner.removeBody"), [
      { text: t("common.label.cancel"), style: "cancel" },
      {
        text: t("general.label.remove2"),
        style: "destructive",
        onPress: () => void run(() => removePlace(placeId, "close"), (outcome) => outcome === "removed" && forgetPlace(placeId)),
      },
    ]);

  const transfer = () => {
    if (place?.credit?.blocked) {
      const owes = place.credit.owed_cents > 0 && place.credit.currency ? `${t("owner.moveCredit", { amount: money(place.credit.owed_cents, place.credit.currency) })}\n\n` : "";
      return Alert.alert(t("owner.moveTitle", { name }), `${owes}${t("owner.moveBlocked")}`, [
        { text: t("common.label.close"), style: "cancel" },
        { text: t("general.label.remove2"), style: "destructive", onPress: remove },
      ]);
    }
    setError(null);
    setNotice(null);
    setEmail("");
    setMoving(true);
  };

  const sendOffer = () => {
    const to = email.trim();
    if (!to) return;
    const body = [place?.credit ? t("owner.moveNoCredit") : null, steps(t, "owner.moveStep"), t("owner.moveExport"), t("owner.cannotUndo")].filter(Boolean).join("\n\n");
    Alert.alert(t("owner.moveTitle", { name }), body, [
      { text: t("common.label.cancel"), style: "cancel" },
      {
        text: t("owner.label.sendOffer"),
        style: "destructive",
        onPress: () =>
          void run(
            () => transferPlace(placeId, { action: "offer", email: to }),
            (r) => {
              if (r.emailSent === false) setNotice(t("owner.emailNotSent"));
              setMoving(false);
              setEmail("");
            },
          ),
      },
    ]);
  };

  const leave = () =>
    Alert.alert(t("account.leaveTitle", { name }), t("account.leaveBody"), [
      { text: t("common.label.cancel"), style: "cancel" },
      {
        text: t("general.label.leave"),
        style: "destructive",
        onPress: () => {
          setBusy(true);
          setError(null);
          void attempt(leavePlace(placeId)).then((r) => {
            setBusy(false);
            if (!r.ok && r.code !== "not_found") {
              reread();
              return setError(r.code === "transfer_first" ? t("general.leaveTransferFirst") : r.error);
            }
            // The side menu stops naming the place you just left (MESITA-6029).
            forgetPlace(placeId);
            reread();
          });
        },
      },
    ]);

  const closing = place?.closing ?? null;
  const move = place?.move ?? null;
  const reported = place?.reported ?? null;
  return (
    <>
      {reported ? <Text role="small" tone="muted">{t(reported.signal === "credits" ? "owner.reportedCredits" : "owner.reportedClosed")}</Text> : null}
      {reported && !staff ? (
        <View style={styles.actions}>
          <Pill label={t("owner.label.weAreOpen")} disabled={busy} onPress={() => void run(() => answerPlaceOpen(placeId), () => setNotice(t("owner.reportedThanks")))} />
        </View>
      ) : null}
      {closing ? (
        <Text role="small" tone="muted">
          {closing.owed_cents > 0 && closing.currency ? t("owner.closingOwes", { amount: money(closing.owed_cents, closing.currency) }) : closing.commerce ? null : t("owner.closingReady")}
          {closing.commerce ? ` ${t(closing.commerce === "open" ? "owner.closingCommerce" : "owner.closingDebt")}` : null}
        </Text>
      ) : null}
      {move ? (
        <Text role="small" tone="muted">
          {move.opens_at && move.ends_at
            ? t("owner.movingToOpens", { email: move.email, opens: when(move.opens_at, timezone(), lng), ends: day(move.ends_at, timezone(), lng) })
            : t("owner.movingTo", { email: move.email })}
        </Text>
      ) : null}
      {closing ? <StatusBox status={{ label: t("owner.label.closing"), tone: "amber" }} /> : null}
      {moving ? (
        <View style={styles.edit}>
          <Field
            label={t("owner.label.theirEmail")}
            value={email}
            onChangeText={setEmail}
            autoFocus
            inputMode="email"
            keyboardType="email-address"
            autoCapitalize="none"
            autoCorrect={false}
            placeholder="name@example.com"
            returnKeyType="send"
            onSubmitEditing={sendOffer}
          />
          <View style={styles.actions}>
            <Pill label={t("common.label.cancel")} disabled={busy} onPress={() => setMoving(false)} />
            <Pill primary label={t("owner.label.sendOffer")} disabled={busy || !email.trim()} onPress={sendOffer} />
          </View>
          <Pill label={t("owner.label.openActivity")} onPress={() => router.push(placeHref(placeId, "customers") as Href)} />
        </View>
      ) : null}
      {owned && !staff ? (
        <View style={styles.actions}>
          {move ? <Pill label={t("owner.label.cancelOffer")} disabled={busy} onPress={() => void run(() => transferPlace(placeId, { action: "cancel" }))} /> : null}
          {!move && !closing && !moving ? <Pill label={t("owner.label.move")} hint={t("owner.label.moveName", { name })} disabled={busy} onPress={transfer} /> : null}
          {closing ? <Pill label={t("owner.label.keepPlace")} disabled={busy} onPress={() => void run(() => removePlace(placeId, "cancel"))} /> : null}
          {!closing || (closing.owed_cents === 0 && !closing.commerce) ? <Pill label={t("general.label.remove2")} hint={t("general.label.remove", { name })} disabled={busy} onPress={remove} /> : null}
        </View>
      ) : null}
      {!owned && !staff ? (
        <View style={styles.actions}>
          <Pill label={t("general.label.leave")} hint={`${t("general.label.leave")}: ${name}`} disabled={busy} onPress={leave} />
        </View>
      ) : null}
      {error ? (
        <Text role="small" tone="danger" accessibilityRole="alert">
          {error}
        </Text>
      ) : null}
      {notice ? (
        <Text role="small" tone="muted" accessibilityRole="alert">
          {notice}
        </Text>
      ) : null}
    </>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "flex-start", gap: space.lg },
  words: { flex: 1, minWidth: 0, gap: 2 },
  actions: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: space.sm, paddingTop: space.sm },
  edit: { gap: space.md, paddingTop: space.sm },
});
