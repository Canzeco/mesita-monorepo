"use client";

import { useEffect, useRef, useState } from "react";
import { CircleCheck, Loader2, Ticket } from "lucide-react";

import {
  checkAddCode,
  type AddCode,
  type AddPricing,
  type CodeAnswer,
} from "@/lib/api/add-place";
import { browserSupabase } from "@/lib/supabase/browser";
import { cn } from "@/lib/utils";
import { useLocale, useT } from "@/i18n/useT";

// THE REFERRAL CODE on the pre-checkout (MESITA-6759, quieter since
// MESITA-6809): a link until the guest wants it, then one field with Apply
// inside it, then a green chip once the server took the code. Every price is
// the server's: the check answers each list total with its discount.

type Sentence = { en: string | null; es: string | null } | null;

export type ReferralCode = ReturnType<typeof useReferralCode>;

/** The code's state, shared by the field and Continue (which applies a typed
 *  code first and drops one the start refuses). */
export function useReferralCode(
  pricing: AddPricing | null,
  firstCode: string,
  /** Who checks the code: Add a place's door, or a place's Upgrade page's own
   *  (MESITA-6904). */
  check: (code: string, listCents: number[]) => Promise<CodeAnswer> = (code, lists) =>
    checkAddCode(browserSupabase(), code, lists),
) {
  const t = useT();
  const es = useLocale().startsWith("es");
  const [typed, setTyped] = useState(firstCode);
  const [applied, setApplied] = useState<AddCode | null>(null);
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const say = (message: Sentence) =>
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
    const lists =
      pricing.options.length > 0
        ? pricing.options.map((o) => o.totalCents)
        : [pricing.priceCents];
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
    reject: (message: Sentence) => {
      setApplied(null);
      say(message);
    },
    charge: (cents: number) => applied?.prices[cents] ?? cents,
  };
}

export function CodeField({
  code,
  listCents,
  usd,
}: {
  code: ReferralCode;
  listCents: number | null;
  usd: (cents: number) => string;
}) {
  const t = useT();
  const [open, setOpen] = useState(code.typed !== "");

  if (code.applied) {
    return (
      <div
        className="flex items-center gap-3 rounded-[12px] bg-[#eaf6ef] px-3.5 py-3 text-[#0b6b39]"
        role="status"
        data-create-code="applied"
      >
        <CircleCheck
          className="h-5 w-5 shrink-0"
          strokeWidth={2.2}
          aria-hidden
        />
        <p className="min-w-0 flex-1 text-[14px] leading-[1.35]">
          <span className="font-bold tracking-[0.06em]">
            {code.applied.code}
          </span>
          <span className="text-[#0b6b39]/85">
            {" · "}
            {listCents !== null
              ? t("guest.create.code.saved", {
                  percent: code.applied.percent,
                  off: usd(listCents - code.charge(listCents)),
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
            setOpen(false);
          }}
          className="shrink-0 rounded-md text-[13px] font-semibold text-[#141414] underline underline-offset-4 outline-none focus-visible:ring-2"
        >
          {t("guest.create.code.remove")}
        </button>
      </div>
    );
  }

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="inline-flex items-center gap-2 self-start rounded-md text-[14px] font-semibold text-[#5d5d5d] underline-offset-4 outline-none hover:text-[#141414] hover:underline focus-visible:ring-2"
        data-create-code="closed"
      >
        <Ticket className="h-4 w-4" strokeWidth={2.2} aria-hidden />
        {t("guest.create.code.open")}
      </button>
    );
  }

  const ready = code.typed.trim() !== "" && !code.checking;
  return (
    <form
      className="flex flex-col gap-1.5"
      onSubmit={(e) => {
        e.preventDefault();
        void code.apply();
      }}
      data-create-code="open"
    >
      <div
        className={cn(
          "flex h-12 items-center gap-2 rounded-[12px] border bg-white pr-1.5 pl-3.5 transition-colors",
          code.error
            ? "border-[#b3131f]"
            : "border-[#d4d4d4] focus-within:border-[#141414]",
        )}
      >
        <Ticket
          className="h-4 w-4 shrink-0 text-[#767676]"
          strokeWidth={2.2}
          aria-hidden
        />
        <input
          type="text"
          value={code.typed}
          onChange={(e) => code.type(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Escape" && !code.typed) setOpen(false);
          }}
          // Opened by a tap on the link: the guest came to type.
          autoFocus={code.typed === ""}
          maxLength={20}
          autoComplete="off"
          autoCapitalize="characters"
          spellCheck={false}
          placeholder={t("guest.create.code.placeholder")}
          aria-label={t("guest.create.code.label")}
          aria-invalid={code.error !== null}
          aria-describedby={code.error ? "create-code-error" : undefined}
          className="h-full min-w-0 flex-1 bg-transparent text-base font-semibold tracking-[0.06em] outline-none placeholder:font-normal placeholder:tracking-normal placeholder:text-[#767676] md:text-[15px]"
        />
        <button
          type="submit"
          disabled={!ready}
          className={cn(
            "inline-flex h-9 shrink-0 items-center justify-center gap-1.5 rounded-[8px] px-3.5 text-[14px] font-bold transition-colors outline-none focus-visible:ring-2",
            ready
              ? "bg-[#141414] text-white hover:opacity-90"
              : "text-[#9a9a9a]",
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
          className="text-[13px] font-semibold text-[#b3131f]"
        >
          {code.error}
        </p>
      ) : null}
    </form>
  );
}
