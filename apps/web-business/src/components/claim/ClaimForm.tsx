"use client";

// "This is my place" (MESITA-3103; works since MESITA-3127). Two ways in:
//   1. Get a call at the place — when the listing has a phone. A Twilio call
//      to that phone says a 6-digit code; the right code makes you run the
//      place at once (business-place-code-call → -check-place-code).
//      Calls are live (MESITA-3400). Were they off, the server would answer
//      `test` and the code step would say 123456.
//   A place someone else already owns (MESITA-3155) shows neither: it says
//   whose it is (their email, masked) and offers Report to Mesita, the hand
//   check below with the note filled in. A place the server finds claimed
//   mid-claim goes the same way, with no call offered (MESITA-5871).
//   2. Mesita checks by hand — always offered, the only way without a phone:
//      name, role and a WhatsApp number Mesita writes to; a super-admin
//      approves it on the place's Admin page.
//      A place whose phone can't take the call (the server answers `no_phone`
//      or `call_failed`) lands here by itself, with the reason as one line
//      above the fields (MESITA-5675).
//
// One quiet grey panel (Pato, MESITA-3148: "better UI in that modal"): a
// round icon, a title, one line, one full-width button; the hand check is a
// plain link under it.
//
// MESITA-5769: every panel says what happens next. Verified names the next
// two steps (the profile, then setting up how guests prepay: Offers, or
// Onboard while `genesis_onboard` sends Offers there); waiting on Mesita says
// what Mesita does, when, and that nothing else is needed, with Back to
// Places as a real button. Sentences come from the catalogs (claim.*);
// buttons stay English. No call, rule or Edge Function changed.

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { CheckCircle2, Clock, FlaskConical, Phone, ShieldAlert, type LucideIcon } from "lucide-react";
import { callPlaceCode, checkPlaceCode, requestVerification, type ClaimOutcome, type ClaimablePlace } from "@/lib/business-api";
import { INPUT_BASE } from "@/components/ui/manage";
import { useT } from "@/i18n/useT";
import { PLACES, placeTabHref, premierWithFlow } from "@/lib/routes";
import { cn } from "@/lib/utils";
import { attempt } from "@/lib/attempt";

const ERROR_KEY: Record<string, string> = {
  too_many_requests: "claim.tooManyRequests",
  too_many_calls: "claim.tooManyCalls",
  claimed: "claim.claimed",
};

/** Why the call can't happen, said above the request form the claim lands on
 *  by itself. The owner has nothing to fix, so it is not an error. */
const NO_CALL_KEY = {
  no_phone: "claim.noPhone",
  call_failed: "claim.callFailed",
} as const;
type NoCall = keyof typeof NO_CALL_KEY;

/** Seconds before "Call again" wakes up, so a ringing phone isn't called twice. */
const RECALL_SECONDS = 30;
const CODE_LENGTH = 6;

const PRIMARY =
  "bg-action-business text-action-business-foreground inline-flex h-12 w-full items-center justify-center gap-2 rounded-full px-5 text-sm font-semibold transition-opacity hover:opacity-90 disabled:opacity-50";
const SECONDARY =
  "border-border bg-card hover:bg-muted inline-flex h-12 w-full items-center justify-center gap-2 rounded-full border px-5 text-sm font-semibold transition-colors";
const QUIET_LINK = "text-muted-foreground hover:text-foreground text-sm transition-colors";

type Mode = "claimed" | "call" | "code" | "manual";

/** What the owner typed for the hand check. It lives in ClaimForm, so a trip
 *  to the Call step and back keeps it (ManualStep unmounts on the way). */
type ManualFields = { name: string; role: string; contact: string; note: string };
const NO_FIELDS: ManualFields = { name: "", role: "", contact: "", note: "" };

/** The grey panel each step sits in. */
function Panel({ icon: Icon, tone = "muted", title, children }: { icon: LucideIcon; tone?: "muted" | "done" | "warn"; title: string; children: React.ReactNode }) {
  return (
    <section className="bg-muted/50 flex flex-col items-center gap-4 rounded-2xl px-5 py-6 text-center sm:px-8">
      <span
        className={cn(
          "flex size-12 items-center justify-center rounded-full",
          tone === "done" ? "bg-emerald-500/10 text-emerald-600" : tone === "warn" ? "bg-amber-500/10 text-amber-600" : "bg-card text-foreground shadow-sm",
        )}
      >
        <Icon className="size-5" aria-hidden />
      </span>
      <h3 className="text-base font-semibold tracking-tight">{title}</h3>
      {children}
    </section>
  );
}

/** `flowId` (MESITA-6467): Upgrade started this claim. The call and the
 *  request carry it, and the verified panel continues to the place's Premier
 *  page with it, where the owner picks Pro or Max and pays. */
export function ClaimForm({ place, flowId = null }: { place: ClaimablePlace; flowId?: string | null }) {
  const t = useT();
  const router = useRouter();
  const canCall = place.phone_on_listing;
  const [outcome, setOutcome] = useState<ClaimOutcome | null>(
    place.mine === "owner" ? "already_owner" : place.mine === "pending" ? "already_pending" : null,
  );
  const claimedBy = place.mine ? null : (place.claimed_by ?? null);
  // A claim that landed after the page loaded: the server answers `claimed`
  // to a call (the first one or "Call again" on the code step). It counts the
  // same as `claimed_by` in the props for the rest of the form (MESITA-5871).
  const [claimedLate, setClaimedLate] = useState(false);
  const claimed = !!claimedBy || claimedLate;
  const [mode, setMode] = useState<Mode>(claimedBy ? "claimed" : canCall ? "call" : "manual");
  // Why the place can't be called. `no_phone` also ends the way back to the
  // Call step; `call_failed` keeps it, since the next try may ring.
  const [noCall, setNoCall] = useState<NoCall | null>(canCall ? null : "no_phone");
  const [fields, setFields] = useState<ManualFields>(NO_FIELDS);
  const [test, setTest] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  if (outcome === "verified" || outcome === "already_owner") {
    return (
      <Panel icon={CheckCircle2} tone="done" title={t("claim.verifiedTitle")}>
        <p className="text-muted-foreground max-w-xs text-sm">{t("claim.verifiedBody")}</p>
        <div className="flex w-full flex-col gap-2">
          {flowId ? (
            <Link href={premierWithFlow(place.id, flowId)} className={PRIMARY}>
              Choose a plan
            </Link>
          ) : null}
          <Link href={placeTabHref(place.id, "profile")} className={flowId ? SECONDARY : PRIMARY}>
            Open the profile
          </Link>
          {/* Offers' address: with `genesis_onboard` on, the onboarding
              gate sends a place that isn't onboarded to Onboard instead
              (onboardGateHref, MESITA-5683). */}
          <Link href={placeTabHref(place.id, "payments")} className={SECONDARY}>
            Set up payments
          </Link>
        </div>
      </Panel>
    );
  }

  if (outcome === "pending" || outcome === "already_pending") {
    return (
      <Panel icon={Clock} title={t("claim.pendingTitle")}>
        <p className="text-muted-foreground max-w-xs text-sm">{t("claim.pendingBody")}</p>
        <p className="text-muted-foreground max-w-xs text-sm">{t("claim.pendingMeanwhile")}</p>
        <Link href={PLACES} className={SECONDARY}>
          Back to Places
        </Link>
      </Panel>
    );
  }

  const show = (code: string | null | undefined, fallback: string) => setError(code && ERROR_KEY[code] ? t(ERROR_KEY[code]) : fallback);

  async function call() {
    setBusy(true);
    setError(null);
    const r = await attempt(callPlaceCode(place.id, flowId));
    setBusy(false);
    if (!r.ok) {
      if (r.code === "no_phone" || r.code === "call_failed") {
        setNoCall(r.code);
        setMode("manual");
        return;
      }
      if (r.code === "claimed") {
        setClaimedLate(true);
        setMode("claimed");
      }
      return show(r.code, r.error);
    }
    if (r.data.outcome === "already_owner") {
      setOutcome("already_owner");
      router.refresh();
      return;
    }
    setTest(r.data.test);
    setMode("code");
  }

  return (
    <div className="flex flex-col gap-3">
      {mode === "claimed" ? (
        <Panel icon={ShieldAlert} tone="warn" title={t("claim.claimedTitle")}>
          <p className="text-muted-foreground max-w-xs text-sm">
            {claimedBy ? t("claim.claimedBy", { who: claimedBy }) : t("claim.claimedUnknown")} {t("claim.claimedAsk")}
          </p>
          <button
            type="button"
            onClick={() => {
              setError(null);
              setFields((f) => ({ ...f, note: t("claim.reportNote") }));
              setMode("manual");
            }}
            className={PRIMARY}
          >
            Report to Mesita
          </button>
        </Panel>
      ) : null}

      {mode === "call" ? (
        <Panel icon={Phone} title={t("claim.callTitle")}>
          <p className="text-muted-foreground max-w-xs text-sm">{t("claim.callBody", { phone: place.masked_phone ?? t("claim.listingPhone") })}</p>
          <button type="button" disabled={busy} onClick={() => void call()} className={PRIMARY}>
            {busy ? "Calling…" : "Call the place"}
          </button>
        </Panel>
      ) : null}

      {mode === "code" ? (
        <CodeStep
          place={place}
          test={test}
          onVerified={() => {
            setOutcome("verified");
            router.refresh();
          }}
          onCallAgain={() => void call()}
          calling={busy}
        />
      ) : null}

      {mode === "manual" ? (
        <ManualStep
          canCall={canCall && !claimed && noCall !== "no_phone"}
          reason={claimed || !noCall ? null : t(NO_CALL_KEY[noCall])}
          fields={fields}
          onFields={setFields}
          onBack={() => {
            setError(null);
            setNoCall(null);
            setMode("call");
          }}
          onSent={setOutcome}
          placeId={place.id}
          flowId={flowId}
        />
      ) : null}

      {error ? (
        <p role="alert" className="text-destructive text-center text-sm">
          {error}
        </p>
      ) : null}

      {mode === "call" || mode === "code" ? (
        <button
          type="button"
          onClick={() => {
            setError(null);
            setMode("manual");
          }}
          className={cn(QUIET_LINK, "mx-auto py-1")}
        >
          {t("claim.cantAnswer")} <span className="text-foreground font-medium">Ask Mesita to check</span>
        </button>
      ) : null}
    </div>
  );
}

/** Six boxes over one real input, so paste and one-time-code autofill work. */
function CodeBoxes({ value, onChange, checking, ariaLabel }: { value: string; onChange: (v: string) => void; checking: boolean; ariaLabel: string }) {
  const input = useRef<HTMLInputElement | null>(null);
  const [focused, setFocused] = useState(true);
  return (
    <div className="relative mx-auto w-full max-w-xs" onClick={() => input.current?.focus()}>
      <input
        ref={input}
        value={value}
        onChange={(e) => onChange(e.target.value.replace(/\D/g, "").slice(0, CODE_LENGTH))}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        // readOnly, not disabled: a disabled input drops focus, and after a
        // wrong code the owner types the next one without tapping back in.
        readOnly={checking}
        aria-busy={checking}
        inputMode="numeric"
        autoComplete="one-time-code"
        autoFocus
        aria-label={ariaLabel}
        maxLength={CODE_LENGTH}
        className="absolute inset-0 z-10 h-full w-full cursor-text opacity-0"
      />
      <div className="grid grid-cols-6 gap-2" aria-hidden>
        {Array.from({ length: CODE_LENGTH }, (_, i) => {
          const current = focused && (i === value.length || (i === CODE_LENGTH - 1 && value.length === CODE_LENGTH));
          return (
            <span
              key={i}
              className={cn(
                "bg-card flex aspect-[4/5] items-center justify-center rounded-xl font-mono text-2xl font-semibold shadow-sm ring-1 transition",
                current ? "ring-foreground/40" : "ring-border",
              )}
            >
              {value[i] ?? ""}
            </span>
          );
        })}
      </div>
    </div>
  );
}

function CodeStep({
  place,
  test,
  onVerified,
  onCallAgain,
  calling,
}: {
  place: ClaimablePlace;
  test: boolean;
  onVerified: () => void;
  onCallAgain: () => void;
  calling: boolean;
}) {
  const t = useT();
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [wait, setWait] = useState(RECALL_SECONDS);

  // Count down to "Call again"; a new call restarts it.
  useEffect(() => {
    if (wait <= 0) return;
    const t = setTimeout(() => setWait((w) => w - 1), 1000);
    return () => clearTimeout(t);
  }, [wait]);

  async function check(value: string) {
    setBusy(true);
    setError(null);
    const r = await attempt(checkPlaceCode(place.id, value));
    setBusy(false);
    if (r.ok) return onVerified();
    setCode("");
    setError(r.error);
  }

  return (
    <Panel icon={test ? FlaskConical : Phone} title={test ? t("claim.codeTestTitle") : t("claim.codeTitle")}>
      {test ? (
        <p className="text-muted-foreground max-w-xs text-sm">
          {t("claim.codeTestBody")} <span className="text-foreground font-mono font-semibold">123456</span>
        </p>
      ) : (
        <p className="text-muted-foreground max-w-xs text-sm">{t("claim.codeBody", { phone: place.masked_phone ?? t("claim.thePlace") })}</p>
      )}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (code.length === CODE_LENGTH) void check(code);
        }}
        className="flex w-full flex-col gap-4"
      >
        <CodeBoxes
          value={code}
          checking={busy}
          ariaLabel={t("claim.codeAria")}
          onChange={(v) => {
            setCode(v);
            if (v.length === CODE_LENGTH && !busy) void check(v);
          }}
        />
        {error ? (
          <p role="alert" className="text-destructive text-sm">
            {error}
          </p>
        ) : null}
        <button type="submit" disabled={busy || code.length !== CODE_LENGTH} className={PRIMARY}>
          {busy ? "Checking…" : "Confirm"}
        </button>
      </form>
      {test ? null : (
        <button
          type="button"
          disabled={wait > 0 || calling}
          onClick={() => {
            setError(null);
            setWait(RECALL_SECONDS);
            onCallAgain();
          }}
          className={cn(QUIET_LINK, "disabled:opacity-50")}
        >
          {calling ? "Calling…" : wait > 0 ? `Call again in ${wait}s` : "Didn't get it? Call again"}
        </button>
      )}
    </Panel>
  );
}

function ManualStep({
  placeId,
  flowId,
  canCall,
  reason,
  fields,
  onFields,
  onBack,
  onSent,
}: {
  placeId: string;
  flowId: string | null;
  canCall: boolean;
  /** Why the place can't be called, when that is what brought the owner here. */
  reason: string | null;
  fields: ManualFields;
  onFields: (update: (f: ManualFields) => ManualFields) => void;
  onBack: () => void;
  onSent: (o: ClaimOutcome) => void;
}) {
  const t = useT();
  const router = useRouter();
  const { name, role, contact, note } = fields;
  const set = (key: keyof ManualFields) => (e: { target: { value: string } }) => {
    const value = e.target.value;
    onFields((f) => ({ ...f, [key]: value }));
  };
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const ready = !!name.trim() && !!role.trim() && contact.replace(/\D/g, "").length >= 7;

  async function send() {
    setBusy(true);
    setError(null);
    const r = await attempt(requestVerification({ placeId, name, role, contact, note, flowId }));
    setBusy(false);
    if (!r.ok) {
      setError(r.code && ERROR_KEY[r.code] ? t(ERROR_KEY[r.code]) : r.error);
      return;
    }
    onSent(r.data);
    if (r.data === "already_owner") router.refresh();
  }

  const field = `${INPUT_BASE} bg-card h-11 px-3`;
  return (
    <section className="bg-muted/50 flex flex-col gap-4 rounded-2xl px-5 py-6 sm:px-6">
      <div className="flex flex-col gap-1">
        <h3 className="text-base font-semibold tracking-tight">{t("claim.manualTitle")}</h3>
        <p className="text-muted-foreground text-sm">
          {reason ? `${reason} ` : ""}
          {t("claim.manualBody")}
        </p>
      </div>
      <label className="flex flex-col gap-1.5 text-sm font-medium">
        {t("claim.name")}
        <input value={name} onChange={set("name")} maxLength={80} autoComplete="name" placeholder={t("claim.namePlaceholder")} className={field} />
      </label>
      <label className="flex flex-col gap-1.5 text-sm font-medium">
        {t("claim.role")}
        <input value={role} onChange={set("role")} maxLength={80} placeholder={t("claim.rolePlaceholder")} className={field} />
      </label>
      <label className="flex flex-col gap-1.5 text-sm font-medium">
        {t("claim.contact")}
        <input
          value={contact}
          onChange={set("contact")}
          maxLength={40}
          type="tel"
          inputMode="tel"
          autoComplete="tel"
          placeholder="+52 55 1234 5678"
          className={field}
        />
      </label>
      <label className="flex flex-col gap-1.5 text-sm font-medium">
        <span>
          {t("claim.note")} <span className="text-muted-foreground font-normal">· {t("claim.optional")}</span>
        </span>
        <textarea
          value={note}
          onChange={set("note")}
          maxLength={500}
          rows={3}
          placeholder={t("claim.notePlaceholder")}
          className={`${INPUT_BASE} bg-card px-3 py-2`}
        />
      </label>
      {error ? (
        <p role="alert" className="text-destructive text-sm">
          {error}
        </p>
      ) : null}
      <button type="button" disabled={busy || !ready} onClick={() => void send()} className={PRIMARY}>
        {busy ? "Sending…" : "Send to Mesita"}
      </button>
      {canCall ? (
        <button type="button" onClick={onBack} className={cn(QUIET_LINK, "mx-auto")}>
          Get a call at the place instead
        </button>
      ) : null}
    </section>
  );
}
