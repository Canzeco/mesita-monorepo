"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { Check, Copy, Share2 } from "lucide-react";
import { Spinner } from "@/components/shared";
import { Panel } from "@/components/shared/Panel";
import { EFError } from "@/lib/api/_invoke";
import {
  apiPartnerCodeCreate,
  displayPartnerCode,
  type PartnerCode,
  type PartnerStanding,
} from "@/lib/api/partners";
import { useLazyBrowserSupabase } from "@/lib/supabase/browser";
import { useLocale, useT } from "@/i18n/useT";
import { longDate } from "./partners-language";

// ME › PARTNERS › YOUR CODE (MESITA-6280: "the code is inherent to the user,
// a random word of 8 characters"). No code: one Generate button; Mesita
// draws the code and the guest joins the program on the way, no Stripe
// first. Then the code (a drawn one grouped XXXX-XXXX), Copy, Share and how
// long it works. An expired or turned-off code says so and offers Generate
// again. A guest who left the program reads that they left, with no button.
// Every refusal reads in the app's own words, never the server's sentence.

type Props = {
  standing: PartnerStanding;
  /** A code was made, or the guest turned out to have left: read again. */
  onChanged: () => void;
  /** The program was switched off mid-session (404 not_available). */
  onOff: () => void;
};

export function CodePanel({ standing, onChanged, onOff }: Props) {
  const t = useT();
  const language = useLocale();
  const [made, setMade] = useState<PartnerCode | null>(null);
  const [left, setLeft] = useState(false);
  const code = made ?? standing.partner_code;
  const live = code?.status === "active" ? code : null;

  if (left || standing.deactivated) {
    return (
      <Panel title={t("mePartners.leftTitle")} data-partners-left>
        <p className="text-muted-foreground px-4 pt-1 pb-4 text-sm">{t("mePartners.leftBody")}</p>
      </Panel>
    );
  }

  return (
    <Panel title={t("mePartners.yourCode")} data-partners-your-code>
      {live ? (
        <LiveCode code={live} />
      ) : (
        <div className="px-4 pt-1 pb-4">
          <p className="text-muted-foreground text-sm">{t("mePartners.codeBody")}</p>
          {code ? (
            <p className="text-foreground mt-3 text-sm">
              {t(code.status === "deactivated" ? "mePartners.turnedOff" : "mePartners.expired", {
                code: code.code,
                date: longDate(language, code.ended_at ?? code.expires_at),
              })}
            </p>
          ) : null}
          <GenerateButton
            again={code != null}
            onMade={(c) => {
              setMade(c);
              onChanged();
            }}
            onLeft={() => {
              setLeft(true);
              onChanged();
            }}
            onOff={onOff}
          />
        </div>
      )}
    </Panel>
  );
}

/** The refusal a Generate answer maps to, in the app's own keys. Pure. */
export function generateRefusalKey(code: string | null): string {
  switch (code) {
    case "busy":
      return "mePartners.busy";
    case "try_again":
      return "mePartners.tryAgainSoon";
    case "no_profile":
      return "mePartners.noProfile";
    default:
      // Anything else, the old function's 400 invalid and 403 not_partner
      // in the minutes a deploy takes included.
      return "mePartners.generateFailed";
  }
}

function GenerateButton({
  again,
  onMade,
  onLeft,
  onOff,
}: {
  again: boolean;
  onMade: (code: PartnerCode) => void;
  onLeft: () => void;
  onOff: () => void;
}) {
  const t = useT();
  const getSupabase = useLazyBrowserSupabase();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const generate = async () => {
    if (pending) return;
    setPending(true);
    setError(null);
    try {
      const { partner_code } = await apiPartnerCodeCreate(getSupabase());
      onMade(partner_code);
    } catch (err) {
      const code = err instanceof EFError ? err.code : null;
      // A live code made elsewhere (another tab): show it.
      const held = code === "has_active_code" && err instanceof EFError ? err.body?.partner_code : null;
      if (held && typeof held === "object") return onMade(held as PartnerCode);
      if (code === "partner_deactivated") return onLeft();
      if (code === "not_available") return onOff();
      setError(t(generateRefusalKey(code)));
    } finally {
      setPending(false);
    }
  };

  return (
    <>
      <button
        type="button"
        onClick={() => void generate()}
        disabled={pending}
        className="bg-foreground text-paper mt-4 flex min-h-12 w-full items-center justify-center gap-2 rounded-2xl px-4 text-sm font-bold transition active:scale-[0.98] disabled:opacity-60"
        data-partners-generate
      >
        {pending ? <Spinner size="sm" className="border-paper/40 border-t-paper" /> : null}
        {again ? t("mePartners.generateAgain") : t("mePartners.generate")}
      </button>
      {error ? (
        <p role="alert" className="text-destructive mt-3 text-sm">
          {error}
        </p>
      ) : null}
    </>
  );
}

const noSubscribe = () => () => {};
const canShareNow = () => typeof navigator !== "undefined" && typeof navigator.share === "function";

/** The live code, large, with Copy, Share and how long it works. */
function LiveCode({ code }: { code: PartnerCode }) {
  const t = useT();
  const language = useLocale();
  const [copied, setCopied] = useState(false);
  // Read once when the code shows: the page is not left open across an expiry.
  const [shownAt] = useState(() => Date.now());
  // Share only where the browser has a share sheet; the server render has none.
  const canShare = useSyncExternalStore(noSubscribe, canShareNow, () => false);
  useEffect(() => {
    if (!copied) return;
    const id = setTimeout(() => setCopied(false), 2000);
    return () => clearTimeout(id);
  }, [copied]);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(code.code);
      setCopied(true);
    } catch {
      // No clipboard (an old browser or a denied permission): the code is on
      // screen to select by hand.
    }
  };
  const share = async () => {
    try {
      await navigator.share({ text: t("mePartners.shareText", { code: code.code }) });
    } catch {
      // A closed share sheet (AbortError) is the guest's choice: silent.
    }
  };
  // In its renewal grace a code still works, but its old end is past: no date.
  const showExpiry = Date.parse(code.expires_at) > shownAt;

  return (
    <div className="px-4 pt-2 pb-4">
      <p className="text-foreground text-2xl font-bold tracking-wider tabular-nums break-all" data-partners-code>
        {displayPartnerCode(code.code)}
      </p>
      {showExpiry ? (
        <p className="text-muted-foreground mt-1 text-sm">
          {t("mePartners.validUntil", { date: longDate(language, code.expires_at) })}
        </p>
      ) : null}
      <div className="mt-4 flex gap-2">
        <button
          type="button"
          onClick={() => void copy()}
          className="border-border text-foreground flex min-h-11 flex-1 items-center justify-center gap-1.5 rounded-full border px-3 text-sm font-semibold"
          aria-live="polite"
        >
          {copied ? <Check className="h-4 w-4" aria-hidden /> : <Copy className="h-4 w-4" aria-hidden />}
          {copied ? t("mePartners.copied") : t("mePartners.copy")}
        </button>
        {canShare ? (
          <button
            type="button"
            onClick={() => void share()}
            className="border-border text-foreground flex min-h-11 flex-1 items-center justify-center gap-1.5 rounded-full border px-3 text-sm font-semibold"
          >
            <Share2 className="h-4 w-4" aria-hidden />
            {t("mePartners.share")}
          </button>
        ) : null}
      </div>
    </div>
  );
}
