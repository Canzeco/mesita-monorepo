"use client";

// Profile's Photos box (MESITA-3504, Pato 2026-11-08: "where is the box to
// configure Photos? Return it."). The gallery a guest swipes, hero first:
// add, reorder, remove. An added photo is stored at once
// (business-place-photo-upload) but reaches the gallery only when the
// page's one Save sends `photos` (business-place-update), so Discard
// drops it like any other edit.
//
// A saved gallery sticks (MESITA-3513, Pato: "make them stick"): it is an
// operator field, so every Enrich and Google Update writes around it until
// the card's Reset hands it back to Enrich.

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ArrowLeft, ArrowRight, GripVertical, ImagePlus, Loader2, X } from "lucide-react";
import { photoUrl } from "@mesita/place-profile";
import { PlainCard, ROW_ACTION_CLASS } from "../SettingsRows";
import { resizeImageFile } from "@/lib/image-resize";
import { type AdminPlace, updatePlace, uploadPlacePhoto } from "../actions";
import { usePlaceContext } from "../PlaceContext";
import { useSectionSaver } from "../useSectionDirty";
import { attempt } from "@/lib/attempt";
import { useT } from "@/i18n/useT";
import { useModalKeys, useReturnFocus } from "@/lib/use-modal-keys";
import { word } from "@/i18n/word";

const ACCEPT = "image/jpeg,image/png,image/webp";
/** The server action's body cap is 4 MB; the shrunk JPEG is far below it. */
const MAX_SEND_BYTES = 3.8 * 1024 * 1024;
const MAX_EDGE = 2048;

const galleryOf = (place: AdminPlace): string[] =>
  (Array.isArray(place.photos) ? place.photos : []).filter(
    (u): u is string => typeof u === "string" && u.trim() !== "",
  );

/** `staff`: the dialog also shows the Images step's two prompts. */
export function PhotosCard({ place, staff = false }: { place: AdminPlace; staff?: boolean }) {
  const { savePending, profile, setPlace } = usePlaceContext();
  const t = useT();
  const owned = (place.operator_fields ?? []).includes("photos");
  const [resetting, setResetting] = useState(false);
  const reset = async () => {
    setResetting(true);
    const r = await attempt(updatePlace({ id: place.id, reset_fields: ["photos"] }));
    setResetting(false);
    if (r.ok) setPlace((prev) => ({ ...prev, operator_fields: r.data.place.operator_fields ?? [] }));
    else setError(r.error);
  };
  const max = profile.fieldLimits.photosMax;
  const [photos, setPhotos] = useState<string[]>(() => galleryOf(place));
  const [saved, setSaved] = useState<string[]>(photos);
  const [uploading, setUploading] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState<number | null>(null);
  const [dragFrom, setDragFrom] = useState<number | null>(null);
  const [dragOver, setDragOver] = useState<number | null>(null);

  const dirty = photos.join("\n") !== saved.join("\n");
  useSectionSaver(
    "photos",
    dirty,
    () => (dirty ? { kind: "patch" as const, patch: { id: place.id, photos } } : { kind: "clean" as const }),
    (fresh) => {
      const next = galleryOf(fresh);
      setPhotos(next);
      setSaved(next);
    },
    () => {
      setPhotos(saved);
      setError(null);
    },
  );

  const busy = savePending || uploading > 0;
  const room = max - photos.length;

  const add = async (files: File[]) => {
    setError(null);
    const take = files.slice(0, Math.max(0, room));
    if (files.length > take.length) setError(t("profile.galleryMax", { max }));
    for (const original of take) {
      setUploading((n) => n + 1);
      try {
        const file = await resizeImageFile(original, { maxEdge: MAX_EDGE });
        if (!ACCEPT.split(",").includes(file.type)) {
          setError(t("profile.photoType"));
          continue;
        }
        if (file.size > MAX_SEND_BYTES) {
          setError(t("profile.photoTooLarge"));
          continue;
        }
        const form = new FormData();
        form.set("place_id", place.id);
        form.set("file", file);
        const r = await attempt(uploadPlacePhoto(form));
        if (!r.ok) {
          setError(r.error);
          continue;
        }
        setPhotos((prev) => (prev.length < max && !prev.includes(r.data.url) ? [...prev, r.data.url] : prev));
      } catch {
        setError(t("profile.photoFailed"));
      } finally {
        setUploading((n) => n - 1);
      }
    }
  };

  const move = (from: number, dir: -1 | 1) =>
    setPhotos((prev) => {
      const to = from + dir;
      if (to < 0 || to >= prev.length) return prev;
      const next = [...prev];
      [next[from], next[to]] = [next[to], next[from]];
      return next;
    });
  /** Drag and drop: the dragged photo lands where it was dropped. */
  const moveTo = (from: number, to: number) =>
    setPhotos((prev) => {
      if (from === to || from < 0 || to < 0 || from >= prev.length || to >= prev.length) return prev;
      const next = [...prev];
      const [item] = next.splice(from, 1);
      next.splice(to, 0, item);
      return next;
    });
  const makeHero = (from: number) =>
    setPhotos((prev) => [prev[from], ...prev.filter((_, i) => i !== from)]);
  const remove = (at: number) => setPhotos((prev) => prev.filter((_, i) => i !== at));

  const iconButton =
    "inline-flex size-7 items-center justify-center rounded-full bg-black/60 text-white transition hover:bg-black/80 disabled:opacity-40";

  return (
    <PlainCard
      title={
        <>
          {t("profile.label.photos")}{" "}<span className="text-muted-foreground ml-1 font-sans text-sm font-medium tabular-nums">{photos.length}{" "}{t("profile.label.of")}{" "}{max}</span>
        </>
      }
      sub={t("profile.photosLine", { max })}
      right={
        <span className="inline-flex flex-wrap items-center gap-3">
          {owned ? (
            <span className="inline-flex items-center gap-2">
              <span className="text-muted-foreground type-meta">{t("profile.label.enrichKeepsIt")}</span>
              <button
                type="button"
                className="text-primary type-meta font-medium underline-offset-4 hover:underline disabled:opacity-50"
                disabled={busy || resetting || dirty}
                onClick={() => void reset()}
              >
                {resetting ? t("profile.label.resetting") : t("profile.label.reset")}
              </button>
            </span>
          ) : null}
          <button type="button" onClick={() => input.current?.click()} disabled={busy || room <= 0} className={ROW_ACTION_CLASS}>
            {uploading > 0 ? t("profile.label.uploading") : t("profile.label.addPhotos")}
          </button>
        </span>
      }
    >
      <input
        ref={input}
        type="file"
        accept={ACCEPT}
        multiple
        hidden
        disabled={busy || room <= 0}
        onChange={(e) => {
          const files = Array.from(e.target.files ?? []);
          e.target.value = "";
          if (files.length > 0) void add(files);
        }}
      />

      <div className="border-hairline border-t px-4 py-4 sm:px-6 sm:py-6">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 xl:grid-cols-4">
        {photos.map((src, i) => (
          <div
            key={src}
            draggable={!busy && photos.length > 1}
            onDragStart={(e) => {
              setDragFrom(i);
              e.dataTransfer.effectAllowed = "move";
            }}
            onDragOver={(e) => {
              if (dragFrom === null) return;
              e.preventDefault();
              if (dragOver !== i) setDragOver(i);
            }}
            onDrop={(e) => {
              e.preventDefault();
              if (dragFrom !== null) moveTo(dragFrom, i);
              setDragFrom(null);
              setDragOver(null);
            }}
            onDragEnd={() => {
              setDragFrom(null);
              setDragOver(null);
            }}
            className={
              "bg-muted group border-border/60 relative aspect-square overflow-hidden rounded-xl border transition " +
              (dragFrom === i ? "opacity-40 " : "") +
              (dragOver === i && dragFrom !== i ? "ring-foreground ring-2 " : "") +
              (photos.length > 1 ? "cursor-grab active:cursor-grabbing" : "")
            }
          >
            <button
              type="button"
              onClick={() => setOpen(i)}
              aria-label={t("profile.label.openPhoto", { number: i + 1 })}
              className="block h-full w-full cursor-zoom-in"
            >
              {/* Stored photos load their 640px size (MESITA-2966). */}
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={photoUrl(src, "card")}
                onError={(e) => {
                  if (e.currentTarget.src !== src) e.currentTarget.src = src;
                }}
                alt={t("profile.label.photo", { number: i + 1 })}
                draggable={false}
                className="h-full w-full object-cover"
              />
            </button>
            <span className="pointer-events-none absolute bottom-2 left-1/2 -translate-x-1/2 rounded-full bg-black/60 px-2 py-0.5 type-label font-semibold text-white tabular-nums">
              {i + 1}
            </span>
            {i === 0 ? (
              <span className="absolute top-2 left-2 rounded-full bg-black/70 px-2 py-0.5 type-label font-semibold text-white">
                {t("profile.label.cover")}
              </span>
            ) : (
              <button
                type="button"
                onClick={() => makeHero(i)}
                disabled={busy}
                className="absolute top-2 left-2 rounded-full bg-black/60 px-2 py-0.5 type-label font-semibold text-white opacity-100 transition hover:bg-black/80 disabled:opacity-40 sm:opacity-0 sm:group-hover:opacity-100 sm:focus-visible:opacity-100"
              >
                {t("profile.label.makeCover")}
              </button>
            )}
            <button
              type="button"
              onClick={() => remove(i)}
              disabled={busy}
              aria-label={t("profile.label.removePhoto", { number: i + 1 })}
              className={`${iconButton} absolute top-2 right-2`}
            >
              <X className="size-4" />
            </button>
            {photos.length > 1 ? (
            <div className="pointer-events-none absolute inset-x-2 bottom-2 flex justify-between [&>button]:pointer-events-auto">
              <button
                type="button"
                onClick={() => move(i, -1)}
                disabled={busy || i === 0}
                aria-label={t("profile.label.movePhotoEarlier", { number: i + 1 })}
                className={iconButton}
              >
                <ArrowLeft className="size-4" />
              </button>
              <button
                type="button"
                onClick={() => move(i, 1)}
                disabled={busy || i === photos.length - 1}
                aria-label={t("profile.label.movePhotoLater", { number: i + 1 })}
                className={iconButton}
              >
                <ArrowRight className="size-4" />
              </button>
            </div>
            ) : null}
            {photos.length > 1 ? (
              <GripVertical
                aria-hidden
                className="pointer-events-none absolute top-2 left-1/2 hidden size-4 -translate-x-1/2 text-white opacity-0 drop-shadow group-hover:opacity-100 sm:block"
              />
            ) : null}
          </div>
        ))}

        {room > 0 || uploading > 0 ? (
          <button
            type="button"
            onClick={() => input.current?.click()}
            disabled={busy || room <= 0}
            className="border-border text-muted-foreground hover:bg-muted/60 flex aspect-square flex-col items-center justify-center gap-2 rounded-xl border border-dashed text-sm font-medium transition disabled:opacity-60"
          >
            {uploading > 0 ? <Loader2 className="size-5 animate-spin" /> : <ImagePlus className="size-5" />}
            {uploading > 0 ? t("profile.label.uploading") : t("profile.label.addPhotos")}
          </button>
        ) : null}
      </div>

      {photos.length === 0 && uploading === 0 ? (
        <p className="text-muted-foreground mt-3 text-sm">{t("profile.photosNone")}</p>
      ) : null}
      {error ? (
        <p role="alert" className="text-destructive mt-3 text-sm">
          {error}
        </p>
      ) : null}
      </div>
      {open !== null && photos[open] ? (
        <PhotoDialog
          place={place}
          url={photos[open]}
          index={open}
          count={photos.length}
          staff={staff}
          onStep={(dir) => setOpen((o) => (o === null ? o : Math.min(photos.length - 1, Math.max(0, o + dir))))}
          onClose={() => setOpen(null)}
        />
      ) : null}
    </PlainCard>
  );
}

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
 * big and you must be able to see its metadata"). The photo at full size,
 * its place in the gallery, where it came from, and what the Images step's
 * Analysis prompt wrote about it. Staff also see both prompts: Enrich
 * describes every photo with the Analysis prompt, then one Sorting call reads
 * all the descriptions and returns the order.
 */
function PhotoDialog({
  place,
  url,
  index,
  count,
  staff,
  onStep,
  onClose,
}: {
  place: AdminPlace;
  url: string;
  index: number;
  count: number;
  staff: boolean;
  onStep: (dir: -1 | 1) => void;
  onClose: () => void;
}) {
  // MESITA-6029: Tab stays in the box and Escape closes it (useModalKeys);
  // focus starts on Close and goes back to the photo that opened it.
  const box = useRef<HTMLDivElement | null>(null);
  useModalKeys(box, true, onClose);
  useReturnFocus();
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "ArrowLeft") onStep(-1);
      if (e.key === "ArrowRight") onStep(1);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose, onStep]);

  const t = useT();
  const description = place.photo_analysis?.[url]?.trim() ?? "";
  const prompts = place.photo_prompts;
  const navButton =
    "inline-flex size-9 items-center justify-center rounded-full bg-black/60 text-white transition hover:bg-black/80 disabled:opacity-30";

  return createPortal(
    <div
      ref={box}
      role="dialog"
      aria-modal="true"
      aria-label={t("profile.label.photoOf", { number: index + 1, total: count })}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        className="border-border/70 bg-card shadow-elev flex max-h-[92dvh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl border lg:flex-row"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="relative flex min-h-0 flex-1 items-center justify-center bg-black">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={photoUrl(url, "full")}
            onError={(e) => {
              if (e.currentTarget.src !== url) e.currentTarget.src = url;
            }}
            alt={t("profile.label.photo", { number: index + 1 })}
            className="max-h-[60dvh] w-full object-contain lg:max-h-[92dvh]"
          />
          <button type="button" aria-label={t("profile.label.previousPhoto")} disabled={index === 0} onClick={() => onStep(-1)} className={`${navButton} absolute left-3 top-1/2 -translate-y-1/2`}>
            <ArrowLeft className="size-5" />
          </button>
          <button type="button" aria-label={t("profile.label.nextPhoto")} disabled={index === count - 1} onClick={() => onStep(1)} className={`${navButton} absolute right-3 top-1/2 -translate-y-1/2`}>
            <ArrowRight className="size-5" />
          </button>
        </div>
        <aside className="flex w-full shrink-0 flex-col gap-4 overflow-y-auto p-5 lg:w-96">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="font-display text-base font-semibold">
                {t("profile.label.photoOf", { number: index + 1, total: count })}
                {index === 0 ? ` · ${t("profile.label.cover")}` : ""}
              </p>
              <p className="text-muted-foreground text-sm">{sourceLabel(place, url)}</p>
            </div>
            <button type="button" aria-label={t("common.label.close")} autoFocus onClick={onClose} className="text-muted-foreground hover:text-foreground">
              <X className="size-5" />
            </button>
          </div>

          <section>
            <p className="text-muted-foreground type-eyebrow">{t("profile.label.whatEnrichSaw")}</p>
            <p className="mt-1.5 text-sm leading-relaxed whitespace-pre-line">
              {description || t("profile.photoNoDescription")}
            </p>
          </section>

          {staff && prompts ? (
            <>
              <section>
                <p className="text-muted-foreground type-eyebrow">{t("profile.label.analysisPromptDescribesEachPhoto")}</p>
                <p className="bg-muted/60 mt-1.5 rounded-lg p-3 text-xs leading-relaxed whitespace-pre-line">
                  {prompts.analysis}
                </p>
              </section>
              <section>
                <p className="text-muted-foreground type-eyebrow">{t("profile.label.sortingPromptReadsEveryDescriptionReturns")}</p>
                <p className="bg-muted/60 mt-1.5 rounded-lg p-3 text-xs leading-relaxed whitespace-pre-line">
                  {prompts.sorting}
                </p>
              </section>
              <p className="text-muted-foreground text-xs">
                {t("profile.label.todaysPromptsFromConfigurationsEnrichingImages")}{prompts.vision ? "" : ` ${t("profile.label.visionIsOff")}`}{t("profile.label.aDescriptionWasWrittenByThe")}
              </p>
            </>
          ) : null}
        </aside>
      </div>
    </div>,
    document.body,
  );
}
