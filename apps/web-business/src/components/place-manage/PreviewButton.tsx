"use client";

// Profile's Preview (Pato, MESITA-3136: "put preview as a button with a modal
// in profile"): the place as guests see it, in a native <dialog> over the
// editor. showModal() makes the page behind inert and Escape closes it.

import { useRef, useState } from "react";
import { EyeIcon } from "@phosphor-icons/react/dist/ssr";
import { X } from "lucide-react";
import { usePlaceTab } from "@/lib/place-tab";
import { FOCUS_RING_CLASS } from "@/lib/ui-classes";
import { useT } from "@/i18n/useT";
import { PlacePreview } from "./PlacePreview";
import { HeaderActions } from "@/components/shell/HeaderActions";
import { HEADER_BUTTON_CLASS } from "@/components/shell/Page";

export function PreviewButton() {
  const dialog = useRef<HTMLDialogElement | null>(null);
  // The guest view renders only while the modal is open.
  const [open, setOpen] = useState(false);
  const tab = usePlaceTab();
  const t = useT();
  if (tab !== "profile") return null;

  return (
    <>
      {/* In the header, as every page's action (MESITA-6781, Pato's canvas;
          the first box on Profile since MESITA-3144). */}
      <HeaderActions>
        <button
          type="button"
          onClick={() => {
            setOpen(true);
            dialog.current?.showModal();
          }}
          className={HEADER_BUTTON_CLASS}
        >
          <EyeIcon size={18} aria-hidden />{" "}{t("profile.label.preview")}
        </button>
      </HeaderActions>
      <dialog
        ref={dialog}
        aria-label={t("profile.label.preview")}
        onClose={() => setOpen(false)}
        onClick={(e) => {
          // p-0 + inner wrapper: a click on the <dialog> itself is the backdrop.
          if (e.target === e.currentTarget) dialog.current?.close();
        }}
        className="bg-background m-auto h-[min(56rem,calc(100dvh-2rem))] w-[min(30rem,calc(100vw-2rem))] rounded-3xl border-0 p-0 shadow-elev backdrop:bg-ds-dim max-sm:h-dvh max-sm:max-h-none max-sm:w-full max-sm:max-w-none max-sm:rounded-none"
      >
        {/* A phone: the whole screen, the phone frame edge to edge, clear of
            the notch and the home indicator. */}
        <div className="flex h-full flex-col gap-3 p-4 max-sm:px-3 max-sm:pt-[max(0.75rem,env(safe-area-inset-top))] max-sm:pb-[max(0.75rem,env(safe-area-inset-bottom))]">
          <div className="flex shrink-0 items-center justify-between gap-3">
            <p className="min-w-0 truncate font-semibold">{t("profile.previewHeading")}</p>
            <button
              type="button"
              onClick={() => dialog.current?.close()}
              aria-label={t("profile.label.closePreview")}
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
