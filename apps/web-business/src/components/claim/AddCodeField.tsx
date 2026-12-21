"use client";

// The referral code on Add and claim (MESITA-6759): one field under the two
// options. It takes its percent off either one, the place alone included.
// Checked after a pause in typing; every discounted total is the server's
// (business-partner-code-check), and the start checks the code again.

import { useEffect, useState } from "react";
import { addCodesOn, checkAddCode, type AddCodeAnswer } from "@/lib/api/claim";
import { attempt } from "@/lib/attempt";
import { INPUT_BASE } from "@/components/ui/manage";
import { cn } from "@/lib/utils";
import { useLanguage, useT } from "@/i18n/useT";

const CODE_PAUSE_MS = 450;
const CODE_MAX = 15;

export type AddCode = {
  on: boolean;
  text: string;
  setText: (text: string) => void;
  /** The answer for the text as typed now; null while it is being checked. */
  answer: AddCodeAnswer | null;
  applied: { code: string; percent: number } | null;
  /** A typed code is not good yet: Pay stays off. */
  blocking: boolean;
  /** What a list amount charges with the applied code. */
  charge: (listCents: number) => number;
};

/** `listCents`: every total the dialog can charge; null while it sells nothing. */
export function useAddCode(listCents: readonly number[] | null): AddCode {
  const [on, setOn] = useState(false);
  const [text, setTextRaw] = useState("");
  const [checked, setChecked] = useState<{ code: string; amounts: string; answer: AddCodeAnswer } | null>(null);
  const amounts = listCents ? listCents.join(",") : "";

  useEffect(() => {
    if (!amounts) return;
    let live = true;
    addCodesOn().then(
      (yes) => live && setOn(yes),
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, [amounts]);

  const answer = checked && checked.code === text && checked.amounts === amounts ? checked.answer : null;
  useEffect(() => {
    if (!on || !text || !amounts || answer) return;
    let live = true;
    const timer = setTimeout(async () => {
      const r = await attempt(checkAddCode(text, amounts.split(",").map(Number)).then((data) => ({ ok: true as const, data })));
      if (live) setChecked({ code: text, amounts, answer: r.ok ? r.data : { kind: "refused", message: null, error: "" } });
    }, CODE_PAUSE_MS);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [on, text, amounts, answer]);

  const ok = on && answer?.kind === "ok" ? answer : null;
  return {
    on: on && answer?.kind !== "off",
    text,
    setText: (next) => setTextRaw(next.replace(/\s/g, "").toUpperCase().slice(0, CODE_MAX)),
    answer,
    applied: ok ? { code: ok.code, percent: ok.percent } : null,
    blocking: on && text !== "" && !ok && answer?.kind !== "off",
    charge: (list) => ok?.prices[list] ?? list,
  };
}

export function AddCodeField({ code, disabled }: { code: AddCode; disabled: boolean }) {
  const t = useT();
  const { language } = useLanguage();
  if (!code.on) return null;
  const { answer } = code;
  const refused = answer?.kind === "refused" ? answer : null;
  const words = refused ? (refused.message?.[language.startsWith("es") ? "es" : "en"] ?? (refused.error || t("add.code.failed"))) : null;
  return (
    <div className="flex flex-col gap-2">
      <label htmlFor="add-code" className="text-ds-subhead font-medium">
        {t("add.code.label")} <span className="text-muted-foreground font-normal">{t("add.code.optional")}</span>
      </label>
      <input
        id="add-code"
        type="text"
        value={code.text}
        onChange={(e) => code.setText(e.target.value)}
        disabled={disabled}
        autoComplete="off"
        autoCapitalize="characters"
        autoCorrect="off"
        spellCheck={false}
        enterKeyHint="done"
        aria-invalid={refused ? true : undefined}
        aria-describedby="add-code-state"
        className={cn(INPUT_BASE, "h-11 px-4 font-mono text-ds-callout tracking-wider uppercase sm:text-ds-subhead", refused && "border-destructive/60")}
      />
      <p id="add-code-state" role="status" aria-live="polite" className="text-ds-subhead empty:hidden">
        {code.text && !answer ? <span className="text-muted-foreground">{t("add.code.checking")}</span> : null}
        {code.applied ? (
          <span className="text-status-green-foreground font-medium">
            <span aria-hidden>✓ </span>
            {t("add.code.off", { percent: code.applied.percent })}
          </span>
        ) : null}
        {words ? <span className="text-destructive">{words}</span> : null}
      </p>
    </div>
  );
}
