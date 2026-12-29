"use client";

// Prepaid › Google (MESITA-7684, MESITA-8112; docs/business-app/google.md). Google has no
// voucher listing for a restaurant, so the place posts an Offer on its own
// Google Business Profile that links to its Mesita page. One column:
//   the title and what the page does
//   How it looks on Google   the Offer as Google draws it, in the language
//              picked beside it (the console's by default)
//   Post it yourself   three steps, then one row per field of Google's Offer
//              form, in Google's order, each with Copy
//   Opens from Google, last 30 days   views of the place's page that arrived
//              by this link (place_events.source); a count Mesita cannot
//              verify, and "could not be read" is never shown as 0
// No voucher On: one line and a button to Vouchers, nothing to post.
// THE WORDS OF THE OFFER are the server's (business-payments-get `google`,
// _shared/business/google-offer.ts): this page never composes them.
// Connecting Google so Mesita posts it is a later issue (Wave 2).

import { useRef, useState } from "react";
import Link from "next/link";
import { Card, CARD_TITLE_CLASS } from "@/components/shell/Page";
import type { GoogleOffer } from "@/lib/api/payments";
import { commerceHref } from "@/lib/routes";
import { useLanguage, useT } from "@/i18n/useT";
import { cn } from "@/lib/utils";
import { ACTION, LABEL, QUIET } from "./rows";

type Lang = "en" | "es-MX";
const LANGS: readonly { key: Lang; name: string }[] = [
  { key: "es-MX", name: "Español" },
  { key: "en", name: "English" },
];

/** A day in the place's own clock, written in the offer's language. */
function dayLabel(at: Date, timezone: string, lang: Lang): string {
  try {
    return new Intl.DateTimeFormat(lang, { timeZone: timezone, day: "numeric", month: "long", year: "numeric" }).format(at);
  } catch {
    return at.toISOString().slice(0, 10);
  }
}

function CopyRow({ label, text, hint, onCopied, copied }: { label: string; text: string; hint?: string; copied: boolean; onCopied: () => void }) {
  const t = useT();
  const value = useRef<HTMLParagraphElement>(null);
  return (
    <li className="grid grid-cols-1 gap-x-6 gap-y-2 px-4 py-4 text-ds-subhead sm:grid-cols-[11rem_minmax(0,1fr)_auto] sm:items-start sm:px-6">
      <span className={LABEL}>{label}</span>
      <span className="min-w-0">
        <p ref={value} className="break-words select-all">{text}</p>
        {hint ? <p className="text-muted-foreground mt-1 text-ds-footnote">{hint}</p> : null}
      </span>
      <button
        type="button"
        className={cn(ACTION, QUIET, "h-11 justify-center")}
        onClick={() => {
          void navigator.clipboard.writeText(text).then(onCopied, () => {
            // The clipboard refused: leave the text selected to copy by hand.
            if (value.current) window.getSelection()?.selectAllChildren(value.current);
          });
        }}
      >
        {copied ? t("commerce.google.copied") : t("commerce.google.copy")}
      </button>
    </li>
  );
}

export function GooglePanel({ placeId, google, timezone }: { placeId: string; google: GoogleOffer | null; timezone: string }) {
  const t = useT();
  const { language } = useLanguage();
  const [lang, setLang] = useState<Lang>(language === "es-MX" ? "es-MX" : "en");
  const [copied, setCopied] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // The day the page was drawn: the Offer's start, and its end 90 days on.
  const [now] = useState(() => new Date());
  const markCopied = (key: string) => {
    if (timer.current) clearTimeout(timer.current);
    setCopied(key);
    timer.current = setTimeout(() => setCopied(null), 2000);
  };

  const header = (
    <div className="px-1">
      <h2 className={CARD_TITLE_CLASS}>{t("commerce.google.title")}</h2>
      <p className="text-muted-foreground mt-0.5 text-ds-subhead">{t("commerce.google.sub")}</p>
    </div>
  );

  const texts = google?.texts ?? null;
  if (!google || !texts) {
    return (
      <>
        {header}
        <Card className="flex flex-col items-start gap-4">
          <p className="text-ds-subhead">{t("commerce.google.noVoucher")}</p>
          <Link href={commerceHref(placeId, "manage")} className={cn(ACTION, "h-11")}>
            {t("commerce.google.goToSell")}
          </Link>
        </Card>
      </>
    );
  }

  const offer = texts[lang];
  const end = new Date(now.getTime() + google.days * 86_400_000);
  const rows = [
    { key: "title", label: t("commerce.google.fieldTitle"), text: offer.title },
    { key: "start", label: t("commerce.google.fieldStart"), text: dayLabel(now, timezone, lang), hint: t("commerce.google.today") },
    { key: "end", label: t("commerce.google.fieldEnd"), text: dayLabel(end, timezone, lang), hint: t("commerce.google.endHint", { days: google.days }) },
    { key: "details", label: t("commerce.google.fieldDetails"), text: offer.details },
    { key: "link", label: t("commerce.google.fieldLink"), text: google.link },
  ];
  const profile = google.google_place_id ? `https://www.google.com/maps/place/?q=place_id:${encodeURIComponent(google.google_place_id)}` : null;

  return (
    <>
      {header}

      {/* THE OFFER AS GOOGLE DRAWS IT */}
      <Card className="flex flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h3 className="text-ds-headline font-semibold">{t("commerce.google.previewTitle")}</h3>
          <div role="group" aria-label={t("commerce.google.language")} className="flex gap-2">
            {LANGS.map((l) => (
              <button key={l.key} type="button" aria-pressed={lang === l.key} className={cn(ACTION, "h-11", lang === l.key ? "" : QUIET)} onClick={() => setLang(l.key)}>
                {l.name}
              </button>
            ))}
          </div>
        </div>
        <div className="border-hairline flex max-w-md flex-col gap-2 rounded-ds-lg border p-4" lang={lang}>
          <p className="text-ds-headline font-semibold">{offer.title}</p>
          <p className="text-muted-foreground text-ds-footnote">
            {dayLabel(now, timezone, lang)} – {dayLabel(end, timezone, lang)}
          </p>
          <p className="text-ds-subhead">{offer.details}</p>
          <span className="text-ds-subhead font-semibold underline underline-offset-4">{t("commerce.google.previewButton")}</span>
        </div>
      </Card>

      {/* THE KIT */}
      <Card className="flex flex-col overflow-hidden p-0 sm:p-0">
        <div className="px-4 pt-5 pb-4 sm:px-6">
          <h3 className="text-ds-headline font-semibold">{t("commerce.google.kitTitle")}</h3>
          <p className="text-muted-foreground mt-0.5 text-ds-subhead">{t("commerce.google.kitSub")}</p>
          <ol className="mt-4 flex list-decimal flex-col gap-3 pl-5 text-ds-subhead">
            <li>
              <span>{t("commerce.google.step1")}</span>
              {profile ? (
                <a href={profile} target="_blank" rel="noopener noreferrer" className="ml-2 font-semibold underline underline-offset-4">
                  {t("commerce.google.openGoogle")}
                </a>
              ) : null}
            </li>
            <li>{t("commerce.google.step2")}</li>
            <li>{t("commerce.google.step3")}</li>
          </ol>
        </div>
        <ul className="divide-hairline border-hairline divide-y border-t" lang={lang}>
          {rows.map((r) => (
            <CopyRow key={r.key} label={r.label} text={r.text} hint={r.hint} copied={copied === r.key} onCopied={() => markCopied(r.key)} />
          ))}
        </ul>
        {/* Copied, said once to a screen reader. */}
        <p className="sr-only" role="status" aria-live="polite">
          {copied ? t("commerce.google.copied") : ""}
        </p>
      </Card>

      {/* THE COUNT */}
      <Card className="flex flex-col gap-1">
        <h3 className="text-ds-headline font-semibold">{t("commerce.google.opensTitle")}</h3>
        {google.opens_30d === null ? (
          <p className="text-muted-foreground text-ds-subhead">{t("commerce.google.opensUnknown")}</p>
        ) : google.opens_30d === 0 ? (
          <p className="text-muted-foreground text-ds-subhead">{t("commerce.google.opensNone")}</p>
        ) : (
          <>
            <p className="text-ds-title-1 font-semibold tabular-nums">{google.opens_30d.toLocaleString("en-US")}</p>
            <p className="text-muted-foreground text-ds-subhead">{t("commerce.google.opensSub")}</p>
          </>
        )}
      </Card>
    </>
  );
}
