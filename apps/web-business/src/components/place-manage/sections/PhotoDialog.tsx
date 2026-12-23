"use client";

// One photo of the Photos box, opened: the picture, where it came from and what
// the photo analysis says of it.

import { useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { ArrowLeft, ArrowRight, X } from "lucide-react";
import { photoUrl } from "@mesita/place-profile";
import { type AdminPlace } from "../actions";
import { useT } from "@/i18n/useT";
import { useModalKeys, useReturnFocus } from "@/lib/use-modal-keys";
import { word } from "@/i18n/word";
import { readPhotoAnalysis } from "@/lib/photo-analysis";

/** Google's photo hosts: a Google photo kept at its source URL (a mirror
 *  that failed) still says Google. */
const GOOGLE_PHOTO_HOSTS = ["googleusercontent.com", "ggpht.com", "googleapis.com"];

function onHost(url: string, domains: readonly string[]): boolean {
  let host: string;
  try {
    host = new URL(url).hostname.toLowerCase();
  } catch {
    return false;
  }
  return domains.some((d) => host === d || host.endsWith(`.${d}`));
}

/** Where a photo came from, in words. What no record names and no host
 *  proves says so, never a guess (MESITA-6030). */
function sourceLabel(place: AdminPlace, url: string): string {
  const source = place.photo_source?.[url];
  if (source === "google") return "Google";
  if (source === "instagram") return "Instagram";
  if (url.includes("/place-images/business/")) return word("profile.label.uploadedHere");
  if (onHost(url, GOOGLE_PHOTO_HOSTS)) return "Google";
  return word("profile.label.unknownSource");
}

/**
 * The big view (MESITA-3519, Pato: "when you click an image it must be open
 * big and you must be able to see its metadata"). MESITA-7570 (Pato,
 * 2026-12-20: "make design of selected photo prettier"): the photo large on
 * dark with every photo in a row under it, and a white panel: Photo N of M ·
 * Cover, where it came from, what it shows in one sentence, then the rest of
 * Enrich's description as a short table (Shows, Quality of 5, Light, Shape,
 * how early Enrich puts it), and Make cover and Remove. Staff read how Enrich
 * picks in two lines; the prompts themselves live in Admin's Configurations.
 */
export function PhotoDialog({
  place,
  photos,
  index,
  staff,
  busy,
  onGo,
  onMakeCover,
  onRemove,
  onClose,
}: {
  place: AdminPlace;
  photos: string[];
  index: number;
  staff: boolean;
  busy: boolean;
  onGo: (to: number) => void;
  onMakeCover: () => void;
  onRemove: () => void;
  onClose: () => void;
}) {
  // MESITA-6029: Tab stays in the box and Escape closes it (useModalKeys);
  // focus starts on Close and goes back to the photo that opened it.
  const box = useRef<HTMLDivElement | null>(null);
  useModalKeys(box, true, onClose);
  useReturnFocus();
  const count = photos.length;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "ArrowLeft" && index > 0) onGo(index - 1);
      if (e.key === "ArrowRight" && index < count - 1) onGo(index + 1);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [index, count, onGo]);

  const t = useT();
  const url = photos[index];
  const a = readPhotoAnalysis(place.photo_analysis?.[url]);
  const tag = (v: string) => t(`profile.tag.${v}`, { defaultValue: v.charAt(0).toUpperCase() + v.slice(1) });
  const facts: { label: string; value: React.ReactNode }[] = [];
  if (a?.kind) facts.push({ label: t("profile.label.factShows"), value: tag(a.kind) });
  if (a?.quality)
    facts.push({
      label: t("profile.label.factQuality"),
      value: (
        <span className="inline-flex items-center gap-3">
          <span aria-hidden className="flex gap-1">
            {[1, 2, 3, 4, 5].map((k) => (
              <span key={k} className={`size-2.5 rounded-full ${k <= a.quality! ? "bg-foreground" : "bg-border"}`} />
            ))}
          </span>
          <span className="tabular-nums">{t("profile.qualityOf", { n: a.quality })}</span>
        </span>
      ),
    });
  if (a?.light) facts.push({ label: t("profile.label.factLight"), value: tag(a.light) });
  if (a?.shape) facts.push({ label: t("profile.label.factShape"), value: tag(a.shape) });
  if (a?.verdict)
    facts.push({
      label: t("profile.label.factEnrich"),
      value: (
        <span className={a.verdict === "white" ? "text-positive" : a.verdict === "black" ? "text-destructive" : undefined}>
          {t(`profile.verdict.${a.verdict}`)}
        </span>
      ),
    });
  const round = "inline-flex size-12 items-center justify-center rounded-full bg-ds-on-dark/15 text-ds-on-dark transition hover:bg-ds-on-dark/25 disabled:opacity-30";

  return createPortal(
    <div
      ref={box}
      role="dialog"
      aria-modal="true"
      aria-label={t("profile.label.photoOf", { number: index + 1, total: count })}
      className="fixed inset-0 z-50 flex flex-col bg-ds-ink lg:flex-row"
    >
      <section aria-label={t("profile.label.photo", { number: index + 1 })} className="flex min-h-0 min-w-0 flex-1 flex-col">
        <div className="flex h-14 shrink-0 items-center justify-between px-5 text-ds-subhead text-ds-on-dark-muted lg:h-16 lg:px-6">
          <span className="tabular-nums">
            {index + 1} / {count}
          </span>
          <span className="hidden lg:inline">{t("profile.photoKeys")}</span>
          <button type="button" aria-label={t("common.label.close")} onClick={onClose} className="-mr-2 inline-flex size-11 items-center justify-center rounded-full text-ds-on-dark lg:hidden">
            <X className="size-6" />
          </button>
        </div>
        <div className="relative flex min-h-0 flex-1 items-center justify-center px-4 lg:px-24">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            key={url}
            src={photoUrl(url, "full")}
            onError={(e) => {
              if (e.currentTarget.src !== url) e.currentTarget.src = url;
            }}
            alt={a?.shows || t("profile.label.photo", { number: index + 1 })}
            className="max-h-full max-w-full rounded-2xl object-contain"
          />
          <button type="button" aria-label={t("profile.label.previousPhoto")} disabled={index === 0} onClick={() => onGo(index - 1)} className={`${round} absolute top-1/2 left-3 -translate-y-1/2 lg:left-6`}>
            <ArrowLeft className="size-5" />
          </button>
          <button type="button" aria-label={t("profile.label.nextPhoto")} disabled={index === count - 1} onClick={() => onGo(index + 1)} className={`${round} absolute top-1/2 right-3 -translate-y-1/2 lg:right-6`}>
            <ArrowRight className="size-5" />
          </button>
        </div>
        <div aria-label={t("profile.label.everyPhoto")} className="flex h-24 shrink-0 items-center gap-3 overflow-x-auto px-5 lg:h-28 lg:justify-center lg:px-6">
          {photos.map((src, k) => (
            <button
              key={src}
              type="button"
              aria-label={t("profile.label.photoOf", { number: k + 1, total: count })}
              aria-current={k === index ? "true" : undefined}
              onClick={() => onGo(k)}
              className={`size-14 shrink-0 overflow-hidden rounded-lg transition lg:size-16 ${k === index ? "outline-2 outline-offset-3 outline-ds-on-dark" : "opacity-55 hover:opacity-90"}`}
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={photoUrl(src, "card")} alt="" className="h-full w-full object-cover" />
            </button>
          ))}
        </div>
      </section>

      <aside aria-label={t("profile.label.aboutThisPhoto")} className="bg-card text-foreground flex max-h-[45dvh] w-full shrink-0 flex-col overflow-y-auto lg:max-h-none lg:w-[26.25rem]">
        <div className="flex items-start justify-between gap-3 px-6 pt-6 lg:px-8 lg:pt-8">
          <div className="flex flex-col gap-2">
            <div className="flex items-center gap-2">
              <h2 className="text-ds-title-2 font-bold tracking-tight">{t("profile.label.photoOf", { number: index + 1, total: count })}</h2>
              {index === 0 ? <span className="bg-foreground text-background rounded-full px-3 py-0.5 text-ds-footnote font-semibold">{t("profile.label.cover")}</span> : null}
            </div>
            <p className="text-muted-foreground text-ds-subhead">{t("profile.fromSource", { source: sourceLabel(place, url) })}</p>
          </div>
          <button type="button" aria-label={t("common.label.close")} autoFocus onClick={onClose} className="hover:bg-muted -mt-2 -mr-3 hidden size-11 items-center justify-center rounded-full lg:inline-flex">
            <X className="size-[1.375rem]" />
          </button>
        </div>

        <p className="px-6 pt-5 text-ds-title-3 leading-snug lg:px-8 lg:pt-6">{a?.shows || <span className="text-muted-foreground text-ds-subhead">{t("profile.photoNoDescription")}</span>}</p>
        {a?.why ? <p className="text-muted-foreground px-6 pt-2 text-ds-subhead lg:px-8">{a.why}</p> : null}

        {facts.length > 0 ? (
          <dl className="border-hairline mx-6 mt-5 border-t lg:mx-8 lg:mt-6">
            {facts.map((f) => (
              <div key={f.label} className="border-hairline flex h-13 items-center justify-between border-b text-ds-subhead">
                <dt className="text-muted-foreground">{f.label}</dt>
                <dd className="font-semibold">{f.value}</dd>
              </div>
            ))}
          </dl>
        ) : null}

        <div className="flex gap-3 px-6 pt-6 lg:px-8">
          <button
            type="button"
            disabled={busy || index === 0}
            onClick={onMakeCover}
            className="bg-foreground text-background h-12 flex-1 rounded-full text-ds-callout font-semibold transition hover:opacity-90 disabled:opacity-35"
          >
            {t("profile.label.makeCover")}
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={onRemove}
            className="border-border hover:bg-muted h-12 flex-1 rounded-full border text-ds-callout font-semibold transition disabled:opacity-40"
          >
            {t("profile.label.remove")}
          </button>
        </div>
        <p className="text-muted-foreground px-6 pt-3 text-ds-subhead leading-snug lg:px-8">{t("profile.photoOrderNote")}</p>

        {staff ? (
          <details open className="border-hairline mx-6 mt-8 border-t pt-2 lg:mx-8">
            <summary className="flex h-11 cursor-pointer items-center text-ds-subhead font-semibold">{t("profile.label.howEnrichPicks")}</summary>
            <ol className="mt-1 flex list-decimal flex-col gap-3 pl-5 text-ds-subhead leading-relaxed">
              <li>{t("profile.howAnalysis")}</li>
              <li>{t("profile.howSorting")}</li>
            </ol>
            <p className="text-muted-foreground mt-3 text-ds-subhead">
              {t("profile.howWhere")}
              {place.photo_prompts && !place.photo_prompts.vision ? ` ${t("profile.label.visionIsOff")}` : ""}
            </p>
          </details>
        ) : null}
        <div className="h-7 shrink-0" />
      </aside>
    </div>,
    document.body,
  );
}
