"use client";

import { useEffect, useRef, useState } from "react";
import { CircleCheck, Loader2, Ticket } from "lucide-react";

import {
  checkAddCode,
  type AddCode,
  type AddPricing,
  type CodeAnswer,
  type Sentence,
} from "@/lib/api/add-place";
import { usdCents } from "@/lib/platform-prices";
import { browserSupabase } from "@/lib/supabase/browser";
import { cn } from "@/lib/utils";
import { useLocale, useT } from "@/i18n/useT";

// THE REFERRAL CODE on the pre-checkout (MESITA-6759): always open since
// MESITA-6923 (Pato: "make referral code clearer, more obvious"; MESITA-6809
// had hidden it behind a link): a bold "Have a referral code?" over one field
// with Apply inside it, then a green chip once the server took the code. Every price is
// the server's: the check answers each list total with its discount.

type ReferralCode = ReturnType<typeof useReferralCode>;

/** The code's state, shared by the field and Continue (which applies a typed
 *  code first and drops one the start refuses). */
export function useReferralCode(
  pricing: AddPricing | null,
  firstCode: string,
  /** Who checks the code: Add a place's door, or a place's Upgrade page's own
   *  (MESITA-6904). */
  check: (code: string, listCents: number[]) => Promise<CodeAnswer> = (
    code,
    lists,
  ) => checkAddCode(browserSupabase(), code, lists),
) {
  const t = useT();
  const es = useLocale().startsWith("es");
  const [typed, setTyped] = useState(firstCode);
  const [applied, setApplied] = useState<AddCode | null>(null);
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const say = (message: Sentence | null) =>
    setError((es ? message?.es : message?.en) ?? t("guest.create.code.failed"));

  const type = (value: string) => {
    setTyped(value.toUpperCase());
    setApplied(null);
    setError(null);
  };

  const apply = async () => {
    const code = typed.trim();
    if (!code || !pricing || checking) return;
    setChecking(true);
    setError(null);
    const lists = [pricing.priceCents];
    const answer = await check(code, lists);
    setChecking(false);
    if (answer.kind === "ok") setApplied(answer.code);
    else say(answer.message);
  };

  // A code a link brought is applied as soon as the price is read, so the
  // cards open already discounted (MESITA-6809).
  const tried = useRef(false);
  useEffect(() => {
    if (tried.current || !firstCode || !pricing?.codesOn) return;
    tried.current = true;
    void apply();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pricing, firstCode]);

  return {
    on: pricing?.codesOn === true,
    typed,
    applied,
    checking,
    error,
    /** A code typed but not applied yet: Continue applies it first. */
    pending: typed.trim() !== "" && applied === null,
    type,
    apply,
    remove: () => type(""),
    /** The start refused the code after all. */
    reject: (message: Sentence | null) => {
      setApplied(null);
      say(message);
    },
    charge: (cents: number) => applied?.prices[cents] ?? cents,
  };
}

export function CodeField({
  code,
  listCents,
  saved,
}: {
  code: ReferralCode;
  listCents: number | null;
  /** The saving as the box shows its prices; absent: US dollars. */
  saved?: string;
}) {
  const t = useT();

  if (code.applied) {
    return (
      <div
        className="rounded-ds-md bg-ds-status-green text-ds-status-green-ink flex items-center gap-3 px-4 py-3"
        role="status"
        data-create-code="applied"
      >
        <CircleCheck
          className="h-5 w-5 shrink-0"
          strokeWidth={2.2}
          aria-hidden
        />
        <p className="min-w-0 flex-1 text-[15px] leading-[1.35]">
          <span className="font-bold tracking-[0.06em]">
            {code.applied.code}
          </span>
          <span className="text-ds-status-green-ink/85">
            {" · "}
            {listCents !== null
              ? t("guest.create.code.saved", {
                  percent: code.applied.percent,
                  off: saved ?? usdCents(listCents - code.charge(listCents)),
                })
              : t("guest.create.code.percent", {
                  percent: code.applied.percent,
                })}
          </span>
        </p>
        <button
          type="button"
          onClick={() => {
            code.remove();
          }}
          className="rounded-ds-xs text-ds-ink shrink-0 text-[13px] font-semibold underline underline-offset-4 outline-none focus-visible:ring-2"
        >
          {t("guest.create.code.remove")}
        </button>
      </div>
    );
  }

  const ready = code.typed.trim() !== "" && !code.checking;
  return (
    <form
      className="flex flex-col gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        void code.apply();
      }}
      data-create-code="open"
    >
      <label
        htmlFor="create-code"
        className="text-ds-ink flex items-center gap-2 text-[15px] font-bold"
      >
        <Ticket className="text-ds-ink h-4 w-4" strokeWidth={2.2} aria-hidden />
        {t("guest.create.code.open")}
      </label>
      <div
        className={cn(
          "rounded-ds-md bg-ds-paper flex h-12 items-center gap-2 border pr-2 pl-4 transition-colors",
          code.error
            ? "border-ds-danger"
            : "border-ds-border focus-within:border-ds-ink",
        )}
      >
        <input
          id="create-code"
          type="text"
          value={code.typed}
          onChange={(e) => code.type(e.target.value)}
          maxLength={20}
          autoComplete="off"
          autoCapitalize="characters"
          spellCheck={false}
          placeholder={t("guest.create.code.placeholder")}
          aria-invalid={code.error !== null}
          aria-describedby={code.error ? "create-code-error" : undefined}
          className="placeholder:text-ds-faint h-full min-w-0 flex-1 bg-transparent text-base font-semibold tracking-[0.06em] outline-none placeholder:font-normal placeholder:tracking-normal md:text-[15px]"
        />
        <button
          type="submit"
          disabled={!ready}
          className={cn(
            "rounded-ds-sm inline-flex h-9 shrink-0 items-center justify-center gap-2 px-4 text-[15px] font-bold transition-colors outline-none focus-visible:ring-2",
            ready
              ? "bg-ds-ink text-ds-on-dark hover:opacity-90"
              : "text-ds-faint",
          )}
        >
          {code.checking ? (
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
          ) : null}
          {t("guest.create.code.apply")}
        </button>
      </div>
      {code.error ? (
        <p
          id="create-code-error"
          role="alert"
          className="text-ds-danger text-[13px] font-semibold"
        >
          {code.error}
        </p>
      ) : null}
    </form>
  );
}
