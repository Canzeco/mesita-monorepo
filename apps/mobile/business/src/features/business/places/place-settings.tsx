import { useQueryClient } from "@tanstack/react-query";
import { useRouter, type Href } from "expo-router";
import { useState } from "react";
import { Alert, StyleSheet, View } from "react-native";

import { Field } from "@/components/field";
import { StatusBox } from "@/components/status-box";
import { Text } from "@/components/text";
import { useSession } from "@/features/auth";
import { EdgeError } from "@/lib/edge";
import { useLocale } from "@/lib/i18n/useT";
import { space } from "@/theme";

import { commerceHref, PLACES, placeHref } from "../access/menu";
import { businessKeys, useBusinessIdentity } from "../access/queries";
import { forgetPlace } from "../access/side";
import type { BusinessT } from "../access/words";
import { Pill } from "../components/pill";
import { ErrorLine, PlainCard, SettingsRow } from "../components/settings-card";
import { day, money, when } from "../monitor/model";
import { TerminateCommerce } from "../payments/commerce-end";
import { leavePlace } from "../general/api";
import { removePlace, transferPlace, type OwnedPlace } from "./api";
import { closingLine, myPlacesKey } from "./my-places";

// SETTINGS › PLACE (the web's PlaceSettings, MESITA-7660, Pato 2026-12-22;
// these sat on each row of Places before): every life-cycle action of the
// place, its owner's, one row each with one line saying what it does
// (MESITA-7696): Transfer, its Commerce account, Terminate account, Remove.
// The Commerce row says the account's state and opens Payments › Account;
// Terminate opens the sheet that ends it, or says ending is not open yet
// (MESITA-7751). A place with no account has neither row, and Remove says
// that account must end first. Transfer offers the place to another person
// by email, who can accept from 24 hours later, for 30 days, and nothing
// changes until they do; a place whose guests hold credit cannot be offered,
// and its alert says so and leads to Remove. Remove takes it off Mesita;
// while its guests hold credit it is Closing until they spend it. A window on
// the web is the phone's alert here; the server decides every rule.

const timezone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;

/** A refusal in the web's words (owner.refused.<code>), else the server's sentence. */
function said(t: BusinessT, r: { error: string; code?: string | null }): string {
  if (!r.code) return r.error;
  const key = `owner.refused.${r.code}`;
  const w = t(key, { defaultValue: r.error });
  return w === key ? r.error : w;
}

export type CommerceState = "selling" | "notSelling" | "ended" | null;

/** The Commerce account's state for its row: null with no account (no row).
 *  A place being removed says its account's own status; else a signed
 *  agreement is an account, selling once every step is done. */
export function commerceState(place: OwnedPlace, signed: boolean | null): CommerceState {
  const status = place.closing?.commerce ?? (signed === true ? "open" : null);
  if (!status) return null;
  if (status !== "open") return "ended";
  return place.sells === true ? "selling" : "notSelling";
}

export function PlaceSettings({ place, commerce = null, t }: { place: OwnedPlace; commerce?: CommerceState; t: BusinessT }) {
  // Ending the account waits for its switch, and for Payments (MESITA-7700).
  const identity = useBusinessIdentity().data;
  const canEnd = identity?.flags.commerce_terminate === true && identity.capabilities.payments;
  const router = useRouter();
  const client = useQueryClient();
  const { guestId } = useSession();
  const lng = useLocale();
  const [moving, setMoving] = useState(false);
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const placeId = place.place_id;
  const name = place.name ?? t("places.unnamed");
  const closing = place.closing ?? null;
  const move = place.move ?? null;

  /** Both reads again: what you own and who you are to Business. */
  const reread = () => {
    void client.invalidateQueries({ queryKey: myPlacesKey(guestId) });
    void client.invalidateQueries({ queryKey: businessKeys.identity(guestId) });
  };

  /** The account ended: every read of this place is old, and Payments is
   *  where it pays what it owes. */
  const ended = async () => {
    void client.invalidateQueries({ queryKey: ["business"] });
    router.push(placeHref(placeId, "payments") as Href);
  };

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
      // No answer, or a 500: the server may have written it. Show what is true.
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
        onPress: () =>
          void run(
            () => removePlace(placeId, "close"),
            (outcome) => {
              if (outcome !== "removed") return;
              // It is no longer yours: the menu forgets it, and Places opens.
              forgetPlace(placeId);
              router.replace(PLACES as Href);
            },
          ),
      },
    ]);

  const transfer = () => {
    if (place.credit?.blocked) {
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
    const steps = [1, 2, 3].map((n) => `${n}. ${t(`owner.moveStep${n}`)}`).join("\n");
    const body = [place.credit ? t("owner.moveNoCredit") : null, steps, t("owner.moveExport"), t("owner.cannotUndo")].filter(Boolean).join("\n\n");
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

  return (
    <>
      <PlainCard title={t("common.label.place")}>
        <SettingsRow
          label={t("owner.transferPlace")}
          action={
            move ? (
              <Pill label={t("owner.label.cancelOffer")} disabled={busy} onPress={() => void run(() => transferPlace(placeId, { action: "cancel" }))} />
            ) : closing || moving ? null : (
              <Pill label={t("owner.label.move")} hint={t("owner.label.moveName", { name })} disabled={busy} onPress={transfer} />
            )
          }
        >
          <Text role="small">{t("owner.transferAbout")}</Text>
          {move ? (
            <Text role="small" tone="muted">
              {move.opens_at && move.ends_at
                ? t("owner.movingToOpens", { email: move.email, opens: when(move.opens_at, timezone(), lng), ends: day(move.ends_at, timezone(), lng) })
                : t("owner.movingTo", { email: move.email })}
            </Text>
          ) : null}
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
        </SettingsRow>
        {commerce ? (
          <SettingsRow label={t("owner.commerceRow")} action={<Pill label={t("owner.label.openCommerce")} onPress={() => router.push(commerceHref(placeId, "setup") as Href)} />}>
            <Text role="small">{t("owner.commerceAbout")}</Text>
            <View style={styles.start}>
              <StatusBox
                status={{
                  label: t(commerce === "selling" ? "owner.label.commerceSelling" : commerce === "ended" ? "owner.label.commerceEnded" : "owner.label.commerceNotSelling"),
                  tone: commerce === "selling" ? "green" : commerce === "ended" ? "amber" : "grey",
                }}
              />
            </View>
          </SettingsRow>
        ) : null}
        {commerce && commerce !== "ended" ? (
          <SettingsRow label={t("owner.terminateAccount")} action={canEnd ? <TerminateCommerce placeId={placeId} onEnded={ended} t={t} /> : null}>
            <Text role="small">{t("owner.terminateAbout")}</Text>
            {canEnd ? null : (
              <Text role="small" tone="muted">
                {t("commerce.no_closed")}
              </Text>
            )}
          </SettingsRow>
        ) : null}
        <SettingsRow
          label={t("owner.removePlace")}
          action={
            <View style={styles.actions}>
              {closing ? <Pill label={t("owner.label.keepPlace")} disabled={busy} onPress={() => void run(() => removePlace(placeId, "cancel"))} /> : null}
              {!closing || (closing.owed_cents === 0 && !closing.commerce) ? <Pill label={t("general.label.remove2")} hint={t("general.label.remove", { name })} disabled={busy} onPress={remove} /> : null}
            </View>
          }
        >
          <Text role="small">{t(commerce ? "owner.removeAboutCommerce" : "owner.removeAbout")}</Text>
          {closing ? (
            <>
              <View style={styles.start}>
                <StatusBox status={{ label: t("owner.label.closing"), tone: "amber" }} />
              </View>
              <Text role="small" tone="muted">
                {closingLine(t, closing, canEnd)}
              </Text>
            </>
          ) : null}
        </SettingsRow>
        <ErrorLine row text={error} />
      </PlainCard>
      {notice ? (
        <Text role="small" tone="muted" accessibilityRole="alert">
          {notice}
        </Text>
      ) : null}
    </>
  );
}

/** Settings › Team, for an editor or a viewer (MESITA-7696, the web's
 *  LeaveRow): Leave this place, one row with one line. The owner never
 *  leaves: they transfer or remove the place on Settings › Place. Once you
 *  left, Places opens. */
export function LeaveRow({ placeId, name, t }: { placeId: string; name: string | null; t: BusinessT }) {
  const router = useRouter();
  const client = useQueryClient();
  const { guestId } = useSession();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const shown = name ?? t("places.unnamed");
  const reread = () => {
    void client.invalidateQueries({ queryKey: myPlacesKey(guestId) });
    void client.invalidateQueries({ queryKey: businessKeys.identity(guestId) });
  };
  const leave = () =>
    Alert.alert(t("account.leaveTitle", { name: shown }), t("account.leaveBody"), [
      { text: t("common.label.cancel"), style: "cancel" },
      {
        text: t("general.label.leave"),
        style: "destructive",
        onPress: () => {
          setBusy(true);
          setError(null);
          leavePlace(placeId)
            .then(
              () => true,
              (err: unknown) => {
                const e = err instanceof EdgeError ? err : null;
                if (e?.kind === "refusal" && e.code === "not_found") return true;
                setError(e?.kind === "refusal" && e.code === "take_out" ? t("general.leaveOwner") : err instanceof Error ? err.message : String(err));
                return false;
              },
            )
            .then((left) => {
              setBusy(false);
              reread();
              if (!left) return;
              // The side menu stops naming the place you just left (MESITA-6029).
              forgetPlace(placeId);
              router.replace(PLACES as Href);
            });
        },
      },
    ]);
  return (
    <PlainCard title={t("common.label.place")}>
      <SettingsRow label={t("owner.leavePlace")} action={<Pill label={t("general.label.leave")} hint={`${t("general.label.leave")}: ${shown}`} disabled={busy} onPress={leave} />}>
        <Text role="small">{t("owner.leaveAbout")}</Text>
      </SettingsRow>
      <ErrorLine row text={error} />
    </PlainCard>
  );
}

const styles = StyleSheet.create({
  actions: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: space.sm },
  edit: { gap: space.md, paddingTop: space.sm },
  start: { flexDirection: "row", marginTop: 2 },
});
