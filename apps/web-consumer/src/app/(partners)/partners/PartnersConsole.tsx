"use client";

import { useEffect, useState } from "react";
import { Check, Copy } from "lucide-react";
import { Spinner } from "@/components/shared";
import { useBrowserSupabase } from "@/lib/supabase/browser";
import { EFError } from "@/lib/api/_invoke";
import {
  apiPartnerCodeCreate,
  apiPartnerGet,
  apiPartnerOnboardingStart,
  isPartnersOff,
  partnerSentence,
  type PartnerCode,
  type PartnerStanding,
  type PartnerStripeStatus,
} from "@/lib/api/partners";
import { useT } from "@/i18n/useT";
import { cn } from "@/lib/utils";
import { longDate, sentenceIn, usePartnersLanguage } from "./partners-language";

// THE PARTNER CONSOLE (MESITA-5772, Genesis I4). Two screens, one column:
//
//   1. Stripe: Connect (consumer-partner-onboarding-start, which makes the
//      guest a partner on the first tap) opens Stripe's hosted onboarding,
//      which returns here with ?stripe=return or ?stripe=refresh; the status
//      (Not started, In progress, Ready) is consumer-partner-get's, which
//      re-reads Stripe while the account is still onboarding.
//   2. The code: a field for the word, shown in capitals as typed, with the
//      rules stated; the server's refusal as its own sentence; then the code
//      large, Copy, and its expiry. An expired or turned-off code says so and
//      offers the field again. No second create while a code is live.
//
// While `genesis_partners` is off every call answers 404 not_available and
// the page says "Coming soon". The purchases and payouts come next.

type Load =
  | { kind: "loading" }
  | { kind: "off" }
  | { kind: "failed" }
  | { kind: "ready"; standing: PartnerStanding };

const CARD = "rounded-2xl border border-border bg-card p-5";

export function PartnersConsole() {
  const language = usePartnersLanguage();
  const t = useT();
  const supabase = useBrowserSupabase();
  const [load, setLoad] = useState<Load>({ kind: "loading" });

  // Bumped by Try again: each value is one read.
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let live = true;
    apiPartnerGet(supabase).then(
      (standing) => live && setLoad({ kind: "ready", standing }),
      (err) => live && setLoad({ kind: isPartnersOff(err) ? "off" : "failed" }),
    );
    return () => {
      live = false;
    };
  }, [supabase, attempt]);

  useEffect(() => {
    // Back from Stripe: the read already asked Stripe; drop the marker so a
    // reload is a plain visit.
    if (new URLSearchParams(window.location.search).has("stripe")) {
      window.history.replaceState(null, "", window.location.pathname);
    }
  }, []);

  const retry = () => {
    setLoad({ kind: "loading" });
    setAttempt((n) => n + 1);
  };

  const setCode = (code: PartnerCode) =>
    setLoad((prev) => (prev.kind === "ready" ? { kind: "ready", standing: { ...prev.standing, partner_code: code } } : prev));

  return (
    <main className="bg-background flex min-h-0 flex-1 flex-col overflow-y-auto px-5 pt-8 pb-10">
      <h1 className="text-foreground text-[2rem] leading-tight font-semibold tracking-[-0.02em]">{t("partners.title")}</h1>
      <p className="text-muted-foreground mt-1 text-base leading-snug">{t("partners.program")}</p>

      <div className="mt-6 flex flex-col gap-4">
        {load.kind === "loading" && (
          <div className="flex justify-center py-12">
            <Spinner />
          </div>
        )}
        {load.kind === "off" && (
          <section className={CARD}>
            <h2 className="text-foreground text-lg font-semibold">{t("partners.comingSoon")}</h2>
            <p className="text-muted-foreground mt-1 text-sm">{t("partners.comingSoonBody")}</p>
          </section>
        )}
        {load.kind === "failed" && (
          <section className={CARD}>
            <p className="text-foreground text-sm">{t("partners.loadFailed")}</p>
            <button
              type="button"
              onClick={retry}
              className="bg-foreground text-background mt-4 h-11 rounded-full px-5 text-sm font-semibold"
            >
              {t("partners.tryAgain")}
            </button>
          </section>
        )}
        {load.kind === "ready" && (
          <>
            <StripeCard status={load.standing.stripe_status} />
            <CodeCard
              partner={load.standing.partner}
              code={load.standing.partner_code}
              language={language}
              onCode={setCode}
            />
          </>
        )}
      </div>
    </main>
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
        <p className="text-foreground mt-4 text-sm">{t("partners.codeNeedsStripe")}</p>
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
      // A live code made elsewhere (another tab): show it.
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
        onChange={(e) => setWord(e.target.value.toUpperCase())}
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
