"use client";

// "This is my place" (MESITA-3103). Two ways in:
//   1. Get a call at the place — when the listing has a phone. A Twilio call
//      to that phone says a 6-digit code; the right code makes you run the
//      place at once (business-place-code-call → -check-place-code).
//      Calls are live (MESITA-3400). Were they off, the server would answer
//      `test` and the code step would say 123456.
//   A place someone else already owns (MESITA-3155) says whose it is (their
//   email, masked) and offers Ask to join, the same call (MESITA-7447): the
//   right code asks the owner and opens nothing. Report to Mesita is the hand
//   check below with the note filled in. A place the server finds claimed
//   mid-claim goes the same way (MESITA-5871).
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
// two steps (the profile, then setting up how guests prepay: Payments, which
// shows the onboarding steps first); waiting on Mesita says
// what Mesita does, when, and that nothing else is needed, with Back to
// Places as a real button. Sentences come from the catalogs (claim.*);
// buttons stay English. No call, rule or Edge Function changed.
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { CheckCircle2, Clock, Phone, ShieldAlert } from "lucide-react";
import { callPlaceCode, type ClaimOutcome, type ClaimablePlace } from "@/lib/api/claim";
import type { JoinAsk } from "@/lib/api/identity";
import { useT } from "@/i18n/useT";
import { PLACES, placeTabHref, premierWithFlow } from "@/lib/routes";
import { useCapabilities } from "@/lib/place-tab";
import { cn } from "@/lib/utils";
import { attempt } from "@/lib/attempt";
import { CodeStep } from "./CodeStep";
import { ERROR_KEY, Panel, PRIMARY, QUIET_LINK, type ManualFields } from "./claim-ui";
import { ManualStep } from "./ManualStep";

/** Why the call can't happen, said above the request form the claim lands on
 *  by itself. The owner has nothing to fix, so it is not an error. */
const NO_CALL_KEY = {
  no_phone: "claim.noPhone",
  call_failed: "claim.callFailed",
} as const;
type NoCall = keyof typeof NO_CALL_KEY;

const SECONDARY =
  "border-border bg-card hover:bg-muted inline-flex h-12 w-full items-center justify-center gap-2 rounded-full border px-5 text-ds-subhead font-semibold transition-colors";

type Mode = "claimed" | "call" | "code" | "manual";

const NO_FIELDS: ManualFields = { name: "", role: "", contact: "", note: "" };

/** `flowId` (MESITA-6467): Upgrade started this claim. The call and the
 *  request carry it, and the verified panel continues to the place's Premier
 *  page with it, where the owner buys Premier. */
export function ClaimForm({ place, flowId = null, join = null }: { place: ClaimablePlace; flowId?: string | null; /** They asked its owner already (MESITA-7447). */ join?: JoinAsk | null }) {
  const t = useT();
  const router = useRouter();
  const capabilities = useCapabilities();
  const canCall = place.phone_on_listing;
  const [outcome, setOutcome] = useState<ClaimOutcome | null>(
    place.mine === "owner" ? "already_owner" : join?.status === "waiting" ? "asked" : place.mine === "pending" ? "already_pending" : null,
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

  function report() {
    setOutcome(null);
    setError(null);
    setFields((f) => ({ ...f, note: t("claim.reportNote") }));
    setMode("manual");
  }

  if (outcome === "verified" || outcome === "already_owner") {
    return (
      <Panel icon={CheckCircle2} tone="done" title={t("claim.verifiedTitle")}>
        <p className="text-muted-foreground max-w-xs text-ds-subhead">{t("claim.verifiedBody")}</p>
        <div className="flex w-full flex-col gap-2">
          {flowId ? (
            <Link href={premierWithFlow(place.id, flowId)} className={PRIMARY}>
              {t("claim.label.chooseAPlan")}
            </Link>
          ) : null}
          <Link href={placeTabHref(place.id, "profile")} className={flowId ? SECONDARY : PRIMARY}>
            {t("claim.label.openTheProfile")}
          </Link>
          {/* Commerce shows the onboarding steps until the place is
              onboarded (MESITA-6353). */}
          {capabilities.payments ? (
            <Link href={placeTabHref(place.id, "payments")} className={SECONDARY}>
              {t("claim.label.startSelling")}
            </Link>
          ) : null}
        </div>
      </Panel>
    );
  }

  if (outcome === "asked") {
    return (
      <Panel icon={Clock} title={t("claim.askedTitle")}>
        <p className="text-muted-foreground max-w-xs text-ds-subhead">
          {t("claim.askedBodyOwner")}
        </p>
        <div className="flex w-full flex-col gap-2">
          <Link href={PLACES} className={SECONDARY}>
            {t("claim.label.backToPlaces")}
          </Link>
          <button type="button" onClick={report} className={cn(QUIET_LINK, "mx-auto py-1")}>
            {t("claim.askedStuck")} <span className="text-foreground font-medium">{t("claim.label.askMesitaToCheck")}</span>
          </button>
        </div>
      </Panel>
    );
  }

  if (outcome === "pending" || outcome === "already_pending") {
    return (
      <Panel icon={Clock} title={t("claim.pendingTitle")}>
        <p className="text-muted-foreground max-w-xs text-ds-subhead">{t("claim.pendingBody")}</p>
        <p className="text-muted-foreground max-w-xs text-ds-subhead">{t("claim.pendingMeanwhile")}</p>
        <Link href={PLACES} className={SECONDARY}>
          {t("claim.label.backToPlaces")}
        </Link>
      </Panel>
    );
  }

  const show = (code: string | null | undefined, fallback: string) => setError(code && ERROR_KEY[code] ? t(ERROR_KEY[code]) : fallback);

  async function call() {
    setBusy(true);
    setError(null);
    const r = await attempt(callPlaceCode(place.id, flowId, claimed));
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
    if (r.data.outcome === "already_owner" || r.data.outcome === "asked") {
      setOutcome(r.data.outcome);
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
          <p className="text-muted-foreground max-w-xs text-ds-subhead">
            {claimedBy ? t("claim.claimedBy", { who: claimedBy }) : t("claim.claimedUnknown")} {t("claim.claimedAsk")}
          </p>
          {join && join.status !== "waiting" ? (
            <p className="text-muted-foreground max-w-xs text-ds-subhead">{t(join.status === "declined" ? "claim.joinDeclined" : "claim.joinExpired")}</p>
          ) : null}
          <div className="flex w-full flex-col gap-2">
            {canCall && noCall !== "no_phone" && join?.status !== "declined" ? (
              <button type="button" disabled={busy} onClick={() => void call()} className={PRIMARY}>
                {busy ? t("claim.label.calling") : t("claim.label.askToJoin")}
              </button>
            ) : null}
            <button type="button" onClick={report} className={SECONDARY}>
              {t("claim.label.reportToMesita")}
            </button>
          </div>
        </Panel>
      ) : null}

      {mode === "call" ? (
        <Panel icon={Phone} title={t("claim.callTitle")}>
          <p className="text-muted-foreground max-w-xs text-ds-subhead">{t("claim.callBody", { phone: place.masked_phone ?? t("claim.listingPhone") })}</p>
          <button type="button" disabled={busy} onClick={() => void call()} className={PRIMARY}>
            {busy ? t("claim.label.calling") : t("claim.label.callThePlace")}
          </button>
        </Panel>
      ) : null}

      {mode === "code" ? (
        <CodeStep
          place={place}
          test={test}
          onVerified={(done) => {
            setOutcome(done);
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
        <p role="alert" className="text-destructive text-center text-ds-subhead">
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
          {t("claim.cantAnswer")} <span className="text-foreground font-medium">{t("claim.label.askMesitaToCheck")}</span>
        </button>
      ) : null}
    </div>
  );
}
