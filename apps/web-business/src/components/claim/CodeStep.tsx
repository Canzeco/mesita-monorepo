"use client";

import { useEffect, useRef, useState } from "react";
import { FlaskConical, Phone } from "lucide-react";
import { checkPlaceCode, type ClaimablePlace } from "@/lib/api/claim";
import { useT } from "@/i18n/useT";
import { cn } from "@/lib/utils";
import { attempt } from "@/lib/attempt";
import { Panel, PRIMARY, QUIET_LINK } from "./claim-ui";

/** Seconds before "Call again" wakes up, so a ringing phone isn't called twice. */
const RECALL_SECONDS = 30;
const CODE_LENGTH = 6;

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
                "bg-card flex aspect-[4/5] items-center justify-center rounded-xl font-mono text-ds-title-2 font-semibold shadow-ds-card ring-1 transition",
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

export function CodeStep({
  place,
  test,
  onVerified,
  onCallAgain,
  calling,
}: {
  place: ClaimablePlace;
  test: boolean;
  onVerified: (outcome: "verified" | "asked") => void;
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
    if (r.ok) return onVerified(r.data);
    setCode("");
    setError(r.error);
  }

  return (
    <Panel icon={test ? FlaskConical : Phone} title={test ? t("claim.codeTestTitle") : t("claim.codeTitle")}>
      {test ? (
        <p className="text-muted-foreground max-w-xs text-ds-subhead">
          {t("claim.codeTestBody")} <span className="text-foreground font-mono font-semibold">123456</span>
        </p>
      ) : (
        <p className="text-muted-foreground max-w-xs text-ds-subhead">{t("claim.codeBody", { phone: place.masked_phone ?? t("claim.thePlace") })}</p>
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
          <p role="alert" className="text-destructive text-ds-subhead">
            {error}
          </p>
        ) : null}
        <button type="submit" disabled={busy || code.length !== CODE_LENGTH} className={PRIMARY}>
          {busy ? t("claim.label.checking") : t("claim.label.confirm")}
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
          {calling ? t("claim.label.calling") : wait > 0 ? t("claim.label.callAgainInS", { wait }) : t("claim.label.didntGetItCallAgain")}
        </button>
      )}
    </Panel>
  );
}
