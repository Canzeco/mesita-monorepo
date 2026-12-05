"use client";

// Profile's Preview (Pato, MESITA-3136: "put preview as a button with a modal
// in profile"; the first box on Profile since MESITA-3144): the place as guests see it, in a native <dialog> over the
// editor. showModal() makes the page behind inert and Escape closes it.

import { useRef, useState } from "react";
import { EyeIcon } from "@phosphor-icons/react/dist/ssr";
import { X } from "lucide-react";
import { usePlaceTab } from "@/lib/place-tab";
import { FOCUS_RING_CLASS } from "@/lib/ui-classes";
import { useT } from "@/i18n/useT";
import { PlacePreview } from "./PlacePreview";
import { Card } from "@/components/shell/Page";

export function PreviewButton() {
  const dialog = useRef<HTMLDialogElement | null>(null);
  // The guest view renders only while the modal is open.
  const [open, setOpen] = useState(false);
  const tab = usePlaceTab();
  const t = useT();
  if (tab !== "profile") return null;

  return (
    <>
      {/* The first box on Profile, not a corner button (Pato, MESITA-3144:
          "must not be hidden at top right, but maybe the first box with the
          button"). */}
      {/* A phone: the glyph and the two lines, then Preview full width
          under them, so a long Spanish line never squeezes the button. */}
      <Card className="flex flex-col gap-4 sm:flex-row sm:items-center sm:p-5">
        <div className="flex min-w-0 flex-1 items-center gap-4">
          <span className="bg-muted text-foreground flex size-10 shrink-0 items-center justify-center rounded-xl">
            <EyeIcon size={20} aria-hidden />
          </span>
          <div className="min-w-0 flex-1">
            <p className="font-semibold">{t("profile.previewTitle")}</p>
            <p className="text-muted-foreground text-sm">{t("profile.previewLine")}</p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => {
            setOpen(true);
            dialog.current?.showModal();
          }}
          className={`bg-action-business text-action-business-foreground inline-flex h-11 w-full shrink-0 items-center justify-center gap-2 rounded-full px-5 text-sm font-semibold transition hover:opacity-90 sm:w-auto ${FOCUS_RING_CLASS}`}
        >
          <EyeIcon size={16} aria-hidden /> Preview
        </button>
      </Card>
      <dialog
        ref={dialog}
        aria-label="Preview"
        onClose={() => setOpen(false)}
        onClick={(e) => {
          // p-0 + inner wrapper: a click on the <dialog> itself is the backdrop.
          if (e.target === e.currentTarget) dialog.current?.close();
        }}
        className="bg-background m-auto h-[min(56rem,calc(100dvh-2rem))] w-[min(30rem,calc(100vw-2rem))] rounded-3xl border-0 p-0 shadow-elev backdrop:bg-black/40 max-sm:h-dvh max-sm:max-h-none max-sm:w-full max-sm:max-w-none max-sm:rounded-none"
      >
        {/* A phone: the whole screen, the phone frame edge to edge, clear of
            the notch and the home indicator. */}
        <div className="flex h-full flex-col gap-3 p-4 max-sm:px-3 max-sm:pt-[max(0.75rem,env(safe-area-inset-top))] max-sm:pb-[max(0.75rem,env(safe-area-inset-bottom))]">
          <div className="flex shrink-0 items-center justify-between gap-3">
            <p className="min-w-0 truncate font-semibold">{t("profile.previewHeading")}</p>
            <button
              type="button"
              onClick={() => dialog.current?.close()}
              aria-label="Close preview"
              className={`text-muted-foreground hover:bg-muted hover:text-foreground -mr-2 inline-flex size-11 shrink-0 items-center justify-center rounded-full ${FOCUS_RING_CLASS}`}
            >
              <X className="size-4" aria-hidden />
            </button>
          </div>
          <div className="min-h-0 flex-1">
            {open ? <PlacePreview /> : null}
          </div>
        </div>
      </dialog>
    </>
  );
}
