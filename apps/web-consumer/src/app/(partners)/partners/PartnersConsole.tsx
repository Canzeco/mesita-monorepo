"use client";

import { useCallback, useEffect, useState } from "react";
import { Check, Copy } from "lucide-react";
import { Spinner } from "@/components/shared";
import { useBrowserSupabase } from "@/lib/supabase/browser";
import { EFError } from "@/lib/api/_invoke";
import {
  apiPartnerCodeCreate,
  apiPartnerGet,
  apiPartnerOnboardingStart,
  partnerSentence,
  type PartnerCode,
  type PartnerStripeStatus,
} from "@/lib/api/partners";
import Link from "next/link";
import { useLocale, useT } from "@/i18n/useT";
import { cn } from "@/lib/utils";
import { longDate, sentenceIn } from "./partners-language";
import { CARD, ConsoleReadState, PartnersFrame, useConsoleRead } from "./PartnersFrame";

// THE PARTNER CONSOLE'S FIRST TWO ENTRIES (MESITA-5772, Genesis I4):
//
//   1. Stripe (`/`): Connect (consumer-partner-onboarding-start, which makes
//      the guest a partner on the first tap) opens Stripe's hosted
//      onboarding, which returns here with ?stripe=return or ?stripe=refresh;
//      the status (Not started, In progress, Ready) is consumer-partner-get's,
//      which re-reads Stripe while the account is still onboarding.
//   2. Code (`/code`): a field for the word, shown in capitals as typed, with
//      the rules stated; the server's refusal as its own sentence; then the
//      code large, Copy, and its expiry. An expired or turned-off code says so
//      and offers the field again. No second create while a code is live.
//
// A partner who left the program (or was removed) reads that they left on
// both entries (consumer-partner-get's `deactivated`, MESITA-5894): no
// Connect button and no code field, their purchases and payouts still read.
//
// Purchases and Payouts are PartnersPurchases and PartnersPayouts. While
// `genesis_partners` is off every call answers 404 not_available and each
// screen says "Coming soon".

export function PartnersStripe() {
  const supabase = useBrowserSupabase();
  const read = useCallback(() => apiPartnerGet(supabase), [supabase]);
  const { state, retry } = useConsoleRead(read);

  useEffect(() => {
    // Back from Stripe: the read already asked Stripe; drop the marker so a
    // reload is a plain visit.
    if (new URLSearchParams(window.location.search).has("stripe")) {
      window.history.replaceState(null, "", window.location.pathname);
    }
  }, []);

  return (
    <PartnersFrame entry="stripe">
      {state.kind === "ready" ? (
        state.data.deactivated ? (
          <LeftCard />
        ) : (
          <StripeCard status={state.data.stripe_status} />
        )
      ) : (
        <ConsoleReadState state={state} retry={retry} />
      )}
    </PartnersFrame>
  );
}

export function PartnersCode() {
  const supabase = useBrowserSupabase();
  const language = useLocale();
  const read = useCallback(() => apiPartnerGet(supabase), [supabase]);
  const { state, setState, retry } = useConsoleRead(read);

  const setCode = (code: PartnerCode) =>
    setState((prev) => (prev.kind === "ready" ? { kind: "ready", data: { ...prev.data, partner_code: code } } : prev));

  return (
    <PartnersFrame entry="code">
      {state.kind === "ready" ? (
        state.data.deactivated ? (
          <LeftCard />
        ) : (
          <CodeCard partner={state.data.partner} code={state.data.partner_code} language={language} onCode={setCode} />
        )
      ) : (
        <ConsoleReadState state={state} retry={retry} />
      )}
    </PartnersFrame>
  );
}

/** A partner who left the program: said once, plainly, on Stripe and Code. */
function LeftCard() {
  const t = useT();
  return (
    <section className={CARD} aria-labelledby="partners-left" data-partners-left>
      <h2 id="partners-left" className="text-foreground text-lg font-semibold">
        {t("partners.leftTitle")}
      </h2>
      <p className="text-muted-foreground mt-1 text-sm">{t("partners.leftBody")}</p>
    </section>
  );
}

const STATUS_KEY: Record<PartnerStripeStatus, string> = {
  none: "partners.statusNone",
  onboarding: "partners.statusOnboarding",
  ready: "partners.statusReady",
};

const STATUS_TONE: Record<PartnerStripeStatus, string> = {
  none: "bg-muted text-muted-foreground",
  onboarding: "bg-amber-100 text-amber-800",
  ready: "bg-green-100 text-green-800",
};

function StripeCard({ status }: { status: PartnerStripeStatus }) {
  const t = useT();
  const supabase = useBrowserSupabase();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const start = async () => {
    setPending(true);
    setError(null);
    try {
      const { url } = await apiPartnerOnboardingStart(supabase, `${window.location.origin}/`);
      window.location.assign(url);
    } catch (err) {
      const code = err instanceof EFError ? err.code : null;
      setError(
        t(
          code === "partner_deactivated"
            ? "partners.deactivated"
            : code === "no_profile"
              ? "partners.noProfile"
              : code === "stripe_off"
              ? "partners.stripeOff"
              : code === "stripe"
                ? "partners.stripeFailed"
                : "partners.failed",
        ),
      );
      setPending(false);
    }
  };

  return (
    <section className={CARD} aria-labelledby="partners-stripe">
      <div className="flex items-center justify-between gap-3">
        <h2 id="partners-stripe" className="text-foreground text-lg font-semibold">
          {t("partners.stripeTitle")}
        </h2>
        <span className={cn("rounded-full px-2.5 py-1 text-xs font-semibold", STATUS_TONE[status])}>
          {t(STATUS_KEY[status])}
        </span>
      </div>
      <p className="text-muted-foreground mt-1 text-sm">
        {status === "ready" ? t("partners.stripeReadyBody") : t("partners.stripeBody")}
      </p>
      {status !== "ready" && (
        <button
          type="button"
          onClick={() => void start()}
          disabled={pending}
          className="bg-foreground text-background mt-4 inline-flex h-12 w-full items-center justify-center gap-2 rounded-full text-base font-semibold disabled:opacity-60"
        >
          {pending && <Spinner size="sm" className="border-background/40 border-t-background" />}
          {status === "none" ? t("partners.connect") : t("partners.continueStripe")}
        </button>
      )}
      {error && (
        <p role="alert" className="text-destructive mt-3 text-sm">
          {error}
        </p>
      )}
    </section>
  );
}

function CodeCard({
  partner,
  code,
  language,
  onCode,
}: {
  partner: boolean;
  code: PartnerCode | null;
  language: string;
  onCode: (code: PartnerCode) => void;
}) {
  const t = useT();
  const live = code?.status === "active" ? code : null;

  return (
    <section className={CARD} aria-labelledby="partners-code">
      <h2 id="partners-code" className="text-foreground text-lg font-semibold">
        {t("partners.codeTitle")}
      </h2>
      <p className="text-muted-foreground mt-1 text-sm">{t("partners.codeBody")}</p>
      {live ? (
        <LiveCode code={live} language={language} />
      ) : !partner ? (
        <>
          <p className="text-foreground mt-4 text-sm">{t("partners.codeNeedsStripe")}</p>
          <Link
            href="/"
            className="bg-foreground text-background mt-4 inline-flex h-12 w-full items-center justify-center rounded-full text-base font-semibold"
          >
            {t("partners.connect")}
          </Link>
        </>
      ) : (
        <>
          {code && (
            <p className="text-foreground mt-4 text-sm">
              {t(code.status === "deactivated" ? "partners.turnedOff" : "partners.expired", {
                code: code.code,
                date: longDate(language, code.ended_at ?? code.expires_at),
              })}
            </p>
          )}
          <CodeForm language={language} onCode={onCode} />
        </>
      )}
    </section>
  );
}

function LiveCode({ code, language }: { code: PartnerCode; language: string }) {
  const t = useT();
  const [copied, setCopied] = useState(false);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(code.code);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  };

  return (
    <div className="mt-4">
      <p className="text-foreground font-mono text-4xl font-semibold tracking-[0.06em] break-all">{code.code}</p>
      <p className="text-muted-foreground mt-1 text-sm">
        {t("partners.expires", { date: longDate(language, code.expires_at) })}
      </p>
      <button
        type="button"
        onClick={() => void copy()}
        className="border-border text-foreground mt-4 inline-flex h-12 w-full items-center justify-center gap-2 rounded-full border text-base font-semibold"
      >
        {copied ? <Check className="h-4 w-4" aria-hidden /> : <Copy className="h-4 w-4" aria-hidden />}
        {copied ? t("partners.copied") : t("partners.copy")}
      </button>
    </div>
  );
}

function CodeForm({ language, onCode }: { language: string; onCode: (code: PartnerCode) => void }) {
  const t = useT();
  const supabase = useBrowserSupabase();
  const [word, setWord] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!word.trim() || pending) return;
    setPending(true);
    setError(null);
    try {
      const { partner_code } = await apiPartnerCodeCreate(supabase, word);
      onCode(partner_code);
    } catch (err) {
      // A live code made elsewhere (another tab): show it. The server sends
      // has_active_code only with the code; a code still ending on its clock
      // answers try_again with its own sentence (MESITA-5894).
      const held = err instanceof EFError && err.code === "has_active_code" ? err.body?.partner_code : null;
      if (held && typeof held === "object") {
        onCode(held as PartnerCode);
        return;
      }
      const sentence = partnerSentence(err);
      setError(sentence ? sentenceIn(language, sentence) : t("partners.failed"));
      setPending(false);
    }
  };

  return (
    <form onSubmit={(e) => void submit(e)} className="mt-4 flex flex-col gap-2">
      <label htmlFor="partners-code-word" className="text-foreground text-sm font-semibold">
        {t("partners.codeLabel")}
      </label>
      <input
        id="partners-code-word"
        value={word}
        // Only ASCII letters change case: "ß" must reach the server as typed,
        // so it is refused rather than turned into "SS" (MESITA-5894).
        onChange={(e) => setWord(e.target.value.replace(/[a-z]/g, (c) => c.toUpperCase()))}
        maxLength={15}
        autoCapitalize="characters"
        autoComplete="off"
        autoCorrect="off"
        spellCheck={false}
        placeholder="MESA2026"
        aria-describedby="partners-code-rules"
        className="border-border bg-background text-foreground h-12 rounded-xl border px-4 font-mono text-lg tracking-[0.06em] uppercase"
      />
      <p id="partners-code-rules" className="text-muted-foreground text-xs">
        {t("partners.codeRules")}
      </p>
      {error && (
        <p role="alert" className="text-destructive text-sm">
          {error}
        </p>
      )}
      <button
        type="submit"
        disabled={pending || !word.trim()}
        className="bg-foreground text-background mt-2 inline-flex h-12 w-full items-center justify-center gap-2 rounded-full text-base font-semibold disabled:opacity-60"
      >
        {pending && <Spinner size="sm" className="border-background/40 border-t-background" />}
        {t("partners.create")}
      </button>
    </form>
  );
}
