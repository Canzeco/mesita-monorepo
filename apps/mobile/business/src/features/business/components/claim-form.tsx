import { useQueryClient } from "@tanstack/react-query";
import { useRouter, type Href } from "expo-router";
import { useEffect, useRef, useState, type ComponentRef, type ReactNode } from "react";
import { Pressable, StyleSheet, TextInput, View } from "react-native";

import { Field } from "@/components/field";
import { Icon, type IconName } from "@/components/icon";
import { Text } from "@/components/text";
import { TextArea } from "@/components/text-area";
import { EdgeError } from "@/lib/edge";
import { businessColors as colors, disabledOpacity, fontMono, maxFontSizeMultiplier, pressedStyle, radius, space, type } from "@/theme";

import { PLACES, placeHref } from "../access/menu";
import { useCapabilities } from "../access/queries";
import type { BusinessT } from "../access/words";
import { callPlaceCode, checkPlaceCode, requestVerification, type ClaimablePlace, type ClaimOutcome } from "../places/api";

// "This is my place" (web-business ClaimForm): a call to the listing's phone
// with a 6-digit code, or Mesita checks by hand; a place someone else owns
// says whose it is and offers Report to Mesita.

const ERROR_KEY: Record<string, string> = {
  too_many_requests: "claim.tooManyRequests",
  too_many_calls: "claim.tooManyCalls",
  claimed: "claim.claimed",
  join_declined: "claim.joinDeclined",
  join_limit: "claim.joinLimit",
};
const NO_CALL_KEY = { no_phone: "claim.noPhone", call_failed: "claim.callFailed" } as const;
type NoCall = keyof typeof NO_CALL_KEY;
const RECALL_SECONDS = 30;
const CODE_LENGTH = 6;

type Mode = "claimed" | "call" | "code" | "manual";
type ManualFields = { name: string; role: string; contact: string; note: string };
const NO_FIELDS: ManualFields = { name: "", role: "", contact: "", note: "" };

function codeOf(e: unknown): string | null {
  return e instanceof EdgeError ? e.code : null;
}
function messageOf(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

/** `flowId` (MESITA-6467): the claim was started by Upgrade
 *  (consumer-premier-upgrade-start). The call and the request carry it, and a
 *  verified claim continues to the place's Upgrade page with it, where the
 *  owner picks Pro or Max and pays. */
/** The guest app's Upgrade page for this place, on the upgrade flow. */
function upgradeHref(placeId: string, flowId: string): string {
  return `/place/${encodeURIComponent(placeId)}/upgrade?flow=${encodeURIComponent(flowId)}`;
}

export function ClaimForm({ place, t, flowId = null }: { place: ClaimablePlace; t: BusinessT; flowId?: string | null }) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const canCall = place.phone_on_listing;
  const [outcome, setOutcome] = useState<ClaimOutcome | null>(place.mine === "owner" ? "already_owner" : place.mine === "pending" ? "already_pending" : null);
  const claimedBy = place.mine ? null : (place.claimed_by ?? null);
  const [claimedLate, setClaimedLate] = useState(false);
  const claimed = !!claimedBy || claimedLate;
  const [mode, setMode] = useState<Mode>(claimedBy ? "claimed" : canCall ? "call" : "manual");
  const [noCall, setNoCall] = useState<NoCall | null>(canCall ? null : "no_phone");
  const [fields, setFields] = useState<ManualFields>(NO_FIELDS);
  const [test, setTest] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const refresh = () => void queryClient.invalidateQueries({ queryKey: ["business"] });
  const go = (href: string) => router.replace(href as Href);
  const paymentsOn = useCapabilities().payments;

  if (outcome === "verified" || outcome === "already_owner") {
    return (
      <Panel icon="circle-check" tone="done" title={t("claim.verifiedTitle")}>
        <Line>{t("claim.verifiedBody")}</Line>
        {flowId ? <Big label="Choose a plan" onPress={() => go(upgradeHref(place.id, flowId))} /> : null}
        <Big secondary={!!flowId} label="Open the profile" onPress={() => go(placeHref(place.id, "profile"))} />
        {/* MESITA-7700: no way into Commerce while Payments is off. */}
        {paymentsOn ? <Big secondary label="Start selling" onPress={() => go(placeHref(place.id, "payments"))} /> : null}
      </Panel>
    );
  }
  const report = () => {
    setOutcome(null);
    setError(null);
    setFields((f) => ({ ...f, note: t("claim.reportNote") }));
    setMode("manual");
  };
  // MESITA-7447: a right code at a place with an owner asks them; it opens nothing.
  if (outcome === "asked") {
    return (
      <Panel icon="clock" title={t("claim.askedTitle")}>
        <Line>{t("claim.askedBodyOwner")}</Line>
        <Big secondary label="Back to Places" onPress={() => go(PLACES)} />
        <Pressable accessibilityRole="button" onPress={report} style={styles.quiet}>
          <Text role="small" tone="muted" style={styles.center}>
            {t("claim.askedStuck")} <Text role="label">Ask Mesita to check</Text>
          </Text>
        </Pressable>
      </Panel>
    );
  }
  if (outcome === "pending" || outcome === "already_pending") {
    return (
      <Panel icon="clock" title={t("claim.pendingTitle")}>
        <Line>{t("claim.pendingBody")}</Line>
        <Line>{t("claim.pendingMeanwhile")}</Line>
        <Big secondary label="Back to Places" onPress={() => go(PLACES)} />
      </Panel>
    );
  }

  const show = (e: unknown) => {
    const code = codeOf(e);
    setError(code && ERROR_KEY[code] ? t(ERROR_KEY[code]) : messageOf(e));
  };

  async function call() {
    setBusy(true);
    setError(null);
    try {
      const r = await callPlaceCode(place.id, flowId, claimed);
      if (r.outcome !== "calling") {
        setOutcome(r.outcome);
        refresh();
        return;
      }
      setTest(r.test);
      setMode("code");
    } catch (e) {
      const code = codeOf(e);
      if (code === "no_phone" || code === "call_failed") {
        setNoCall(code);
        setMode("manual");
        return;
      }
      if (code === "claimed") {
        setClaimedLate(true);
        setMode("claimed");
      }
      show(e);
    } finally {
      setBusy(false);
    }
  }

  return (
    <View style={styles.form}>
      {mode === "claimed" ? (
        <Panel icon="shield-alert" tone="warn" title={t("claim.claimedTitle")}>
          <Line>{`${claimedBy ? t("claim.claimedBy", { who: claimedBy }) : t("claim.claimedUnknown")} ${t("claim.claimedAsk")}`}</Line>
          {canCall && noCall !== "no_phone" ? <Big label={busy ? "Calling…" : "Ask to join"} disabled={busy} onPress={() => void call()} /> : null}
          <Big secondary label="Report to Mesita" onPress={report} />
        </Panel>
      ) : null}

      {mode === "call" ? (
        <Panel icon="phone" title={t("claim.callTitle")}>
          <Line>{t("claim.callBody", { phone: place.masked_phone ?? t("claim.listingPhone") })}</Line>
          <Big label={busy ? "Calling…" : "Call the place"} disabled={busy} onPress={() => void call()} />
        </Panel>
      ) : null}

      {mode === "code" ? (
        <CodeStep
          place={place}
          test={test}
          t={t}
          calling={busy}
          onCallAgain={() => void call()}
          onVerified={(done) => {
            setOutcome(done);
            refresh();
          }}
        />
      ) : null}

      {mode === "manual" ? (
        <ManualStep
          t={t}
          placeId={place.id}
          flowId={flowId}
          canCall={canCall && !claimed && noCall !== "no_phone"}
          reason={claimed || !noCall ? null : t(NO_CALL_KEY[noCall])}
          fields={fields}
          onFields={setFields}
          onBack={() => {
            setError(null);
            setNoCall(null);
            setMode("call");
          }}
          onSent={(o) => {
            setOutcome(o);
            refresh();
          }}
        />
      ) : null}

      {error ? (
        <Text role="small" tone="danger" style={styles.center} accessibilityRole="alert">
          {error}
        </Text>
      ) : null}

      {mode === "call" || mode === "code" ? (
        <Pressable
          accessibilityRole="button"
          onPress={() => {
            setError(null);
            setMode("manual");
          }}
          style={styles.quiet}
        >
          <Text role="small" tone="muted" style={styles.center}>
            {t("claim.cantAnswer")}{" "}
            <Text role="label">Ask Mesita to check</Text>
          </Text>
        </Pressable>
      ) : null}
    </View>
  );
}

function CodeStep({
  place,
  test,
  t,
  calling,
  onCallAgain,
  onVerified,
}: {
  place: ClaimablePlace;
  test: boolean;
  t: BusinessT;
  calling: boolean;
  onCallAgain: () => void;
  onVerified: (outcome: "verified" | "asked") => void;
}) {
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [wait, setWait] = useState(RECALL_SECONDS);
  const input = useRef<ComponentRef<typeof TextInput>>(null);

  useEffect(() => {
    if (wait <= 0) return;
    const timer = setTimeout(() => setWait((w) => w - 1), 1000);
    return () => clearTimeout(timer);
  }, [wait]);

  async function check(value: string) {
    setBusy(true);
    setError(null);
    try {
      onVerified(await checkPlaceCode(place.id, value));
    } catch (e) {
      setCode("");
      setError(messageOf(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Panel icon={test ? "flask-conical" : "phone"} title={test ? t("claim.codeTestTitle") : t("claim.codeTitle")}>
      {test ? (
        <Text role="small" tone="muted" style={styles.center}>
          {t("claim.codeTestBody")} <Text role="label" style={{ fontFamily: fontMono }}>123456</Text>
        </Text>
      ) : (
        <Line>{t("claim.codeBody", { phone: place.masked_phone ?? t("claim.thePlace") })}</Line>
      )}
      <Pressable accessible={false} onPress={() => input.current?.focus()} style={styles.boxes}>
        {Array.from({ length: CODE_LENGTH }, (_, i) => (
          <View key={i} style={[styles.digit, i === code.length && styles.digitNow]}>
            <Text style={styles.digitText}>{code[i] ?? ""}</Text>
          </View>
        ))}
        <TextInput
          ref={input}
          value={code}
          onChangeText={(v) => {
            const next = v.replace(/\D/g, "").slice(0, CODE_LENGTH);
            setCode(next);
            if (next.length === CODE_LENGTH && !busy) void check(next);
          }}
          editable={!busy}
          keyboardType="number-pad"
          textContentType="oneTimeCode"
          autoComplete="sms-otp"
          autoFocus
          maxLength={CODE_LENGTH}
          accessibilityLabel={t("claim.codeAria")}
          maxFontSizeMultiplier={maxFontSizeMultiplier}
          style={styles.hiddenInput}
        />
      </Pressable>
      {error ? (
        <Text role="small" tone="danger" accessibilityRole="alert">
          {error}
        </Text>
      ) : null}
      <Big label={busy ? "Checking…" : "Confirm"} disabled={busy || code.length !== CODE_LENGTH} onPress={() => void check(code)} />
      {test ? null : (
        <Pressable
          accessibilityRole="button"
          disabled={wait > 0 || calling}
          onPress={() => {
            setError(null);
            setWait(RECALL_SECONDS);
            onCallAgain();
          }}
          style={[styles.quiet, (wait > 0 || calling) && { opacity: disabledOpacity }]}
        >
          <Text role="small" tone="muted">
            {calling ? "Calling…" : wait > 0 ? `Call again in ${wait}s` : "Didn't get it? Call again"}
          </Text>
        </Pressable>
      )}
    </Panel>
  );
}

function ManualStep({
  t,
  placeId,
  flowId,
  canCall,
  reason,
  fields,
  onFields,
  onBack,
  onSent,
}: {
  t: BusinessT;
  placeId: string;
  flowId: string | null;
  canCall: boolean;
  reason: string | null;
  fields: ManualFields;
  onFields: (update: (f: ManualFields) => ManualFields) => void;
  onBack: () => void;
  onSent: (o: ClaimOutcome) => void;
}) {
  const { name, role, contact, note } = fields;
  const set = (key: keyof ManualFields) => (value: string) => onFields((f) => ({ ...f, [key]: value }));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const ready = !!name.trim() && !!role.trim() && contact.replace(/\D/g, "").length >= 7;

  async function send() {
    setBusy(true);
    setError(null);
    try {
      onSent(await requestVerification({ placeId, name, role, contact, note, flowId }));
    } catch (e) {
      const code = codeOf(e);
      setError(code && ERROR_KEY[code] ? t(ERROR_KEY[code]) : messageOf(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <View style={[styles.panel, styles.manual]}>
      <View style={styles.words}>
        <Text role="strong">{t("claim.manualTitle")}</Text>
        <Text role="small" tone="muted">
          {reason ? `${reason} ` : ""}
          {t("claim.manualBody")}
        </Text>
      </View>
      <Field label={t("claim.name")} value={name} onChangeText={set("name")} maxLength={80} autoComplete="name" placeholder={t("claim.namePlaceholder")} />
      <Field label={t("claim.role")} value={role} onChangeText={set("role")} maxLength={80} placeholder={t("claim.rolePlaceholder")} />
      <Field
        label={t("claim.contact")}
        value={contact}
        onChangeText={set("contact")}
        maxLength={40}
        keyboardType="phone-pad"
        autoComplete="tel"
        placeholder="+52 55 1234 5678"
      />
      <TextArea label={`${t("claim.note")} · ${t("claim.optional")}`} value={note} onChange={set("note")} max={500} rows={3} placeholder={t("claim.notePlaceholder")} />
      {error ? (
        <Text role="small" tone="danger" accessibilityRole="alert">
          {error}
        </Text>
      ) : null}
      <Big label={busy ? "Sending…" : "Send to Mesita"} disabled={busy || !ready} onPress={() => void send()} />
      {canCall ? (
        <Pressable accessibilityRole="button" onPress={onBack} style={styles.quiet}>
          <Text role="small" tone="muted">
            Get a call at the place instead
          </Text>
        </Pressable>
      ) : null}
    </View>
  );
}

function Panel({ icon, tone = "muted", title, children }: { icon: IconName; tone?: "muted" | "done" | "warn"; title: string; children: ReactNode }) {
  const chip = tone === "done" ? colors.statusGreen : tone === "warn" ? colors.statusAmber : colors.paper;
  const ink = tone === "done" ? colors.statusGreenInk : tone === "warn" ? colors.statusAmberInk : colors.ink;
  return (
    <View style={styles.panel}>
      <View style={[styles.chip, { backgroundColor: chip }]}>
        <Icon name={icon} size={20} color={ink} />
      </View>
      <Text role="strong" style={styles.center}>
        {title}
      </Text>
      {children}
    </View>
  );
}

function Line({ children }: { children: string }) {
  return (
    <Text role="small" tone="muted" style={styles.center}>
      {children}
    </Text>
  );
}

function Big({ label, onPress, secondary = false, disabled = false }: { label: string; onPress: () => void; secondary?: boolean; disabled?: boolean }) {
  return (
    <Pressable
      accessibilityRole="button"
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [styles.big, secondary ? styles.bigSecondary : styles.bigPrimary, pressed && pressedStyle, disabled && { opacity: disabledOpacity }]}
    >
      <Text role="label" tone={secondary ? "ink" : "onInk"}>
        {label}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  form: { gap: space.md },
  panel: { alignItems: "center", gap: space.lg, paddingHorizontal: 20, paddingVertical: space.xl, borderRadius: radius["2xl"], backgroundColor: colors.fillSoft },
  manual: { alignItems: "stretch" },
  words: { gap: space.xs },
  chip: { width: 48, height: 48, borderRadius: 24, alignItems: "center", justifyContent: "center" },
  center: { textAlign: "center" },
  big: { alignSelf: "stretch", height: 48, borderRadius: radius.full, alignItems: "center", justifyContent: "center" },
  bigPrimary: { backgroundColor: colors.business },
  bigSecondary: { backgroundColor: colors.paper, borderWidth: 1, borderColor: colors.border },
  quiet: { alignSelf: "center", paddingVertical: space.xs, minHeight: 32, justifyContent: "center" },
  boxes: { flexDirection: "row", gap: space.sm, alignSelf: "stretch", justifyContent: "center" },
  digit: { width: 44, height: 54, borderRadius: radius.xl, backgroundColor: colors.paper, borderWidth: 1, borderColor: colors.border, alignItems: "center", justifyContent: "center" },
  digitNow: { borderColor: colors.inkRing },
  digitText: { ...type.title, fontFamily: fontMono },
  hiddenInput: { ...StyleSheet.absoluteFill, opacity: 0.02, color: colors.paper },
});
