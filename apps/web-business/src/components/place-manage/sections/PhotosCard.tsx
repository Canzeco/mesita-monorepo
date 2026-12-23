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

import { useRef, useState } from "react";
import { ArrowLeft, ArrowRight, GripVertical, ImagePlus, Loader2, X } from "lucide-react";
import { photoUrl } from "@mesita/place-profile";
import { PlainCard, ROW_ACTION_CLASS } from "../SettingsRows";
import { resizeImageFile } from "@/lib/image-resize";
import { type AdminPlace, updatePlace, uploadPlacePhoto } from "../actions";
import { usePlaceContext } from "../PlaceContext";
import { useSectionSaver } from "../useSectionDirty";
import { attempt } from "@/lib/attempt";
import { useT } from "@/i18n/useT";
import { PhotoDialog } from "./PhotoDialog";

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
    "inline-flex size-7 items-center justify-center rounded-full bg-ds-scrim text-ds-on-dark transition hover:bg-ds-ink disabled:opacity-40";

  return (
    <PlainCard
      title={
        <>
          {t("profile.label.photos")}{" "}<span className="text-muted-foreground ml-1 font-sans text-ds-subhead font-medium tabular-nums">{photos.length}{" "}{t("profile.label.of")}{" "}{max}</span>
        </>
      }
      sub={t("profile.photosLine", { max })}
      right={
        <span className="inline-flex flex-wrap items-center gap-3">
          {owned ? (
            <span className="inline-flex items-center gap-2">
              <span className="text-muted-foreground text-ds-caption-2">{t("profile.label.enrichKeepsIt")}</span>
              <button
                type="button"
                className="text-primary text-ds-caption-2 font-medium underline-offset-4 hover:underline disabled:opacity-50"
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
            <span className="pointer-events-none absolute bottom-2 left-1/2 -translate-x-1/2 rounded-full bg-ds-scrim px-2 py-0.5 type-label font-semibold text-ds-on-dark tabular-nums">
              {i + 1}
            </span>
            {i === 0 ? (
              <span className="absolute top-2 left-2 rounded-full bg-ds-scrim px-2 py-0.5 type-label font-semibold text-ds-on-dark">
                {t("profile.label.cover")}
              </span>
            ) : (
              <button
                type="button"
                onClick={() => makeHero(i)}
                disabled={busy}
                className="absolute top-2 left-2 rounded-full bg-ds-scrim px-2 py-0.5 type-label font-semibold text-ds-on-dark opacity-100 transition hover:bg-ds-ink disabled:opacity-40 sm:opacity-0 sm:group-hover:opacity-100 sm:focus-visible:opacity-100"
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
                className="pointer-events-none absolute top-2 left-1/2 hidden size-4 -translate-x-1/2 text-ds-on-dark opacity-0 drop-shadow group-hover:opacity-100 sm:block"
              />
            ) : null}
          </div>
        ))}

        {room > 0 || uploading > 0 ? (
          <button
            type="button"
            onClick={() => input.current?.click()}
            disabled={busy || room <= 0}
            className="border-border text-muted-foreground hover:bg-muted/60 flex aspect-square flex-col items-center justify-center gap-2 rounded-xl border border-dashed text-ds-subhead font-medium transition disabled:opacity-60"
          >
            {uploading > 0 ? <Loader2 className="size-5 animate-spin" /> : <ImagePlus className="size-5" />}
            {uploading > 0 ? t("profile.label.uploading") : t("profile.label.addPhotos")}
          </button>
        ) : null}
      </div>

      {photos.length === 0 && uploading === 0 ? (
        <p className="text-muted-foreground mt-3 text-ds-subhead">{t("profile.photosNone")}</p>
      ) : null}
      {error ? (
        <p role="alert" className="text-destructive mt-3 text-ds-subhead">
          {error}
        </p>
      ) : null}
      </div>
      {open !== null && photos[open] ? (
        <PhotoDialog
          place={place}
          photos={photos}
          index={open}
          staff={staff}
          busy={busy}
          onGo={setOpen}
          onMakeCover={() => {
            makeHero(open);
            setOpen(0);
          }}
          onRemove={() => {
            remove(open);
            setOpen(photos.length <= 1 ? null : Math.min(open, photos.length - 2));
          }}
          onClose={() => setOpen(null)}
        />
      ) : null}
    </PlainCard>
  );
}
