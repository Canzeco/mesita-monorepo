"use client";

import { useEffect, useId, useRef, useState } from "react";
import {
  Check,
  ChevronDown,
  Copy,
  ExternalLink,
  Loader2,
  Lock,
} from "lucide-react";
import {
  COUNTRIES,
  COUNTRY_BY_CODE,
  combinePhoneE164,
  splitStoredPhone,
} from "@/lib/phone-countries";
import { useT } from "@/i18n/useT";

// Shared admin manage/records kit — `@/components/ui/manage`.
// On the design system (MESITA-7626): SectionCard is the system's
// SectionCard (22px white card, 40px tint-soft icon chip, 17px semibold
// title), fields are the system's Field (12px corner, 1px border, white).

/** SectionCard's surface: the system's white card on the grey page, a 22px
 *  corner, no border and no shadow (the white is the edge), with no padding
 *  (the Admin tab's disclosures pad their summary and body, and their
 *  skeletons stand on this). */
const CARD_SURFACE_CLASS = "bg-ds-paper rounded-ds-xl";
/** SectionCard's box: the surface, 20px in. */
const SECTION_CARD_CLASS = `${CARD_SURFACE_CLASS} p-ds-xl`;
export function SectionCard({
  id,
  icon,
  title,
  subtitle,
  action,
  children,
}: {
  /** Optional scroll/focus target (e.g. completeness Menu → Menus). */
  id?: string;
  icon?: React.ReactNode;
  title: string;
  subtitle?: string;
  action?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <section id={id} className={SECTION_CARD_CLASS}>
      <div className="flex flex-wrap items-center justify-between gap-ds-md">
        <div className="flex min-w-0 items-center gap-ds-md">
          {icon != null && (
            <span className="bg-ds-tint-soft text-ds-tint-soft-text inline-flex size-10 shrink-0 items-center justify-center rounded-ds-md">
              {icon}
            </span>
          )}
          <div className="min-w-0">
            <h2 className="text-ds-headline text-ds-ink font-semibold">{title}</h2>
            {subtitle && (
              <p className="text-ds-muted text-ds-footnote max-w-2xl">
                {subtitle}
              </p>
            )}
          </div>
        </div>
        {action ? <div className="shrink-0">{action}</div> : null}
      </div>
      {children}
    </section>
  );
}

// Filled fields with a visible resting edge — a hairline border on the gray
// well makes fields read as fields on the white card (the old transparent
// border left them as faint smudges at a glance).
// The system's Field (MESITA-7626): white, a 1px `border`, a 12px corner,
// 17px words; focus rings it in the tint.
export const INPUT_BASE =
  "w-full rounded-ds-md border border-ds-border bg-ds-paper text-ds-body outline-none transition " +
  "placeholder:text-ds-faint focus:border-ds-tint focus:ring-2 " +
  "focus:ring-ds-tint/20 disabled:opacity-ds-disabled";

// Phone input with a dial-code + flag picker, ported from the consumer app's
// PhoneInputWithCountry and restyled to the admin filled-input language. The
// left chip is a styled "button" with a transparent native <select> overlaid,
// so desktop gets click-to-open and any touch device its proper picker.
//
// `value` is the FULL stored phone ("+527221234567" or legacy "+1 703-858-1102");
// onChange always emits strict E.164 (+<dial><digits>) — the update EF rejects
// phones without a country code, and the picker makes the +CC unforgettable.
export function PhoneField({
  label,
  icon,
  labelRight,
  value,
  onChange,
  placeholder = "55 1234 5678",
  disabled,
  bare = false,
}: {
  label: string;
  /** In a settings row, which draws the label itself. */
  bare?: boolean;
  /** Optional leading mark next to the label (brand SVG or lucide). */
  icon?: React.ReactNode;
  /** Optional trailing accessory in the label row (e.g. a tel: link). */
  labelRight?: React.ReactNode;
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  disabled?: boolean;
}) {
  const t = useT();
  const inputId = useId();
  // Draft = the country + local text as last typed/picked, kept only while it
  // still matches the stored value's digits. Typing keeps the user's spacing
  // and an empty local keeps the picked flag; an EXTERNAL value change (form
  // reset, place switch) mismatches and the derived split takes over. Pure
  // derivation — no sync effects.
  const [draft, setDraft] = useState<{
    code: string;
    local: string;
    digits: string;
  } | null>(null);
  const storedDigits = value.replace(/\D/g, "");
  const derived = splitStoredPhone(value);
  const active = draft && draft.digits === storedDigits ? draft : null;
  const code = active ? active.code : derived.countryCode;
  const local = active ? active.local : derived.local;
  const country = COUNTRY_BY_CODE[code] ?? COUNTRY_BY_CODE.MX;

  const update = (nextCode: string, nextLocal: string) => {
    const full = combinePhoneE164(nextCode, nextLocal);
    setDraft({ code: nextCode, local: nextLocal, digits: full.replace(/\D/g, "") });
    onChange(full);
  };

  return (
    <label htmlFor={inputId} className="flex flex-col gap-ds-sm">
      <span className={bare ? "hidden" : "flex min-h-4 items-center justify-between gap-ds-sm"}>
        <span className="text-ds-ink flex items-center gap-ds-sm text-ds-footnote font-semibold">
          {icon}
          {label}
        </span>
        {labelRight}
      </span>
      <span
        className={
          "bg-ds-paper border-ds-border focus-within:border-ds-tint " +
          "focus-within:ring-ds-tint/20 relative flex min-h-12 w-full items-stretch overflow-hidden " +
          "rounded-ds-md border transition focus-within:ring-2" +
          (disabled ? " opacity-ds-disabled" : "")
        }
      >
        <span className="border-ds-border flex shrink-0 items-center gap-ds-sm border-r pr-ds-md pl-ds-md">
          <span className="text-base leading-none" aria-hidden>
            {country.flag}
          </span>
          <span className="text-ds-body tabular-nums">+{country.dial}</span>
          <ChevronDown className="text-ds-muted h-3 w-3" aria-hidden />
        </span>
        <select
          value={code}
          disabled={disabled}
          onChange={(e) => update(e.target.value, local)}
          aria-label={t("common.label.countryDialCode")}
          className="absolute inset-y-0 left-0 w-[5.5rem] cursor-pointer appearance-none bg-transparent text-transparent opacity-0 disabled:cursor-default"
        >
          {COUNTRIES.map((c) => (
            <option key={c.code} value={c.code}>
              {c.flag} +{c.dial} {c.name}
            </option>
          ))}
        </select>
        <input
          id={inputId}
          aria-label={label}
          type="tel"
          inputMode="tel"
          value={local}
          disabled={disabled}
          onChange={(e) => update(code, e.target.value)}
          placeholder={placeholder}
          autoComplete="tel-national"
          className="placeholder:text-ds-faint h-full flex-1 bg-transparent px-ds-lg text-ds-body outline-none"
        />
      </span>
    </label>
  );
}

/** Shared confirm modal — native <dialog>: showModal() renders the page
 *  behind inert and handles Escape (fired as `cancel`, blocked while `busy`
 *  so a mid-write confirm can't be dismissed — the old `Escape && !busy`
 *  guard, preserved). Focus returns to the trigger on unmount; React
 *  unmounting skips the `close` event, so restore runs in effect cleanup.
 *  `error` renders as an in-dialog alert for pessimistic writes. */
export function ConfirmDialog({
  open,
  title,
  body,
  confirmLabel: confirmGiven,
  cancelLabel: cancelGiven,
  danger,
  busy,
  error,
  onConfirm,
  onCancel,
}: {
  open: boolean;
  title: string;
  body: React.ReactNode;
  confirmLabel?: string;
  cancelLabel?: string;
  danger?: boolean;
  busy?: boolean;
  error?: string | null;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const t = useT();
  const confirmLabel = confirmGiven ?? t("common.label.confirm");
  const cancelLabel = cancelGiven ?? t("common.label.cancel");
  const titleId = useId();
  const dialogRef = useRef<HTMLDialogElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const opener =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    const d = dialogRef.current;
    if (d && !d.open) d.showModal();
    return () => opener?.focus();
  }, [open]);

  if (!open) return null;

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      onCancel={(e) => {
        if (busy) e.preventDefault();
      }}
      onClose={() => {
        if (!busy) onCancel();
      }}
      onClick={(e) => {
        // p-0 + inner padded wrapper: a click targeting the <dialog> element
        // itself can only be the ::backdrop.
        if (!busy && e.target === e.currentTarget) onCancel();
      }}
      // The system's Window (MESITA-7626): a 22px white card with
      // shadow-float over the `dim` screen.
      className="bg-ds-paper m-auto hidden w-[min(28rem,calc(100vw-2.5rem))] rounded-ds-xl border-0 p-0 shadow-ds-float backdrop:bg-ds-dim open:block"
    >
      <div className="p-ds-xl">
        <h2 id={titleId} className="text-ds-headline text-ds-ink font-semibold">
          {title}
        </h2>
        <div className="text-ds-muted mt-ds-sm text-ds-subhead">{body}</div>
        {error ? (
          <p role="alert" className="text-ds-danger mt-ds-md text-ds-footnote font-semibold">
            {error}
          </p>
        ) : null}
        <div className="mt-ds-xl flex flex-col-reverse gap-ds-sm sm:flex-row sm:justify-end">
          <button
            type="button"
            disabled={busy}
            onClick={onCancel}
            className="bg-ds-fill text-ds-ink hover:bg-ds-fill-strong inline-flex h-11 items-center justify-center rounded-ds-full px-ds-xl text-ds-subhead font-semibold transition disabled:opacity-ds-disabled"
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={onConfirm}
            className={
              "inline-flex h-11 items-center justify-center gap-ds-sm rounded-ds-full px-ds-xl text-ds-subhead font-semibold transition disabled:opacity-ds-disabled " +
              (danger
                ? "bg-ds-danger text-ds-on-dark hover:opacity-90"
                // The main action: the system's dark capsule (MESITA-5673).
                : "bg-ds-ink text-ds-on-dark hover:opacity-90")
            }
          >
            {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
            {confirmLabel}
          </button>
        </div>
      </div>
    </dialog>
  );
}

// ── Read-only display primitives (shared by Place + Settings cards) ──────

// Labelled read-only value used inside editable cards (Price, Category). The
// `auto` pill signals the value is Enricher-owned and not hand-edited.
export function ReadField({
  label,
  icon,
  auto,
  boxed,
  labelRight,
  trailing,
  children,
}: {
  label: string;
  /** Optional leading mark next to the label (brand SVG or lucide). */
  icon?: React.ReactNode;
  auto?: boolean;
  /** Render label + value like a (disabled) filled input, so the field sits
   *  flush with the editable TextFields around it instead of as bare text. */
  boxed?: boolean;
  /** Optional trailing accessory in the label row (e.g. an "Open ↗" link) —
   *  same slot as TextField's, so a read-only field's affordances line up with
   *  the editable fields stacked beside it instead of sitting in the box. */
  labelRight?: React.ReactNode;
  /** Optional read-out to the right of the value box, same row (MESITA-3401). */
  trailing?: React.ReactNode;
  children: React.ReactNode;
}) {
  const t = useT();
  return (
    <div className="flex min-w-0 flex-col gap-ds-sm">
      <span className="flex min-h-4 items-center justify-between gap-ds-sm">
        <span
          className={
            boxed
              ? "text-ds-ink flex items-center gap-ds-sm text-ds-footnote font-semibold"
              // The system's eyebrow: 13px semibold, uppercase, muted.
              : "text-ds-muted flex items-center gap-ds-sm text-ds-eyebrow font-semibold uppercase"
          }
        >
          {icon}
          {label}
          {auto ? (
            <span className="text-ds-faint inline-flex items-center gap-0.5 text-ds-caption-2 font-normal tracking-normal normal-case">
              <Lock className="h-3 w-3" />
              {t("common.label.auto")}
            </span>
          ) : null}
        </span>
        {labelRight}
      </span>
      <div className="flex min-w-0 items-center gap-ds-md">
        <div
          className={
            (boxed
              ? "bg-ds-fill border-ds-border flex min-h-12 min-w-0 items-center rounded-ds-md border px-ds-lg text-ds-body"
              : "flex min-h-9 min-w-0 items-center text-ds-subhead") + " flex-1"
          }
        >
          {children}
        </div>
        {trailing}
      </div>
    </div>
  );
}

// Small "Open ↗" affordance shown in a link field's label when it has a value.
export function OpenLink({ href }: { href: string }) {
  const t = useT();
  const trimmed = href.trim();
  const url = /^(https?|tel|mailto|sms):/i.test(trimmed)
    ? trimmed
    : `https://${trimmed}`;
  const external = /^https?:/i.test(url);
  return (
    <a
      href={url}
      {...(external ? { target: "_blank", rel: "noopener noreferrer" } : {})}
      onClick={(e) => e.stopPropagation()}
      className="bg-ds-fill text-ds-ink hover:bg-ds-fill-strong inline-flex h-10 shrink-0 items-center justify-center gap-ds-sm rounded-ds-full px-ds-lg text-ds-subhead font-semibold whitespace-nowrap transition-colors"
    >
      {t("common.label.open")}
      <ExternalLink className="h-3 w-3" />
    </a>
  );
}

export function CopyIdButton({ id }: { id: string }) {
  const t = useT();
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(id);
          setCopied(true);
          window.setTimeout(() => setCopied(false), 1200);
        } catch {
          /* clipboard unavailable — ignore */
        }
      }}
      className="hover:text-ds-ink inline-flex items-center gap-ds-xs transition"
    >
      {copied ? (
        <>
          <Check className="text-ds-status-green-ink h-3.5 w-3.5" />{" "}{t("common.label.copied")}
        </>
      ) : (
        <>
          <Copy className="h-3.5 w-3.5" />{" "}{t("common.label.copy")}
        </>
      )}
    </button>
  );
}
