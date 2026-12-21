"use client";

// Claim, in a modal (Pato, MESITA-3139: "in order to access a place, you
// need to directly verify ownership with phone call, build the modal"). The
// search's Claim, and Add and claim once the place is added, open this over
// Places: the place, then the claim flow of /claim/<id> (ClaimForm) — a call
// to the listing's phone with a 6-digit code, or Mesita checks by hand.
// Native <dialog>: the page behind is inert, Escape closes.
// MESITA-5769: the dialog opens on the steps of the way in, at the third
// (prove it's yours), so the owner sees where they are and that this is the
// last step. Sentences come from the catalogs (claim.*).

import { useEffect, useRef } from "react";
import { MapPin, X } from "lucide-react";
import type { ClaimablePlace } from "@/lib/api/claim";
import { ClaimForm } from "./ClaimForm";
import { OnboardingSteps } from "./OnboardingSteps";
import { useT } from "@/i18n/useT";

export function ClaimDialog({
  place,
  added,
  onClose,
}: {
  place: ClaimablePlace | null;
  added: boolean;
  onClose: () => void;
}) {
  const t = useT();
  const dialog = useRef<HTMLDialogElement | null>(null);

  useEffect(() => {
    const d = dialog.current;
    if (place && d && !d.open) d.showModal();
    if (!place && d?.open) d.close();
  }, [place]);

  return (
    <dialog
      ref={dialog}
      aria-label={t("claim.dialogLabel")}
      onClose={onClose}
      onClick={(e) => {
        // p-0 + inner wrapper: a click on the <dialog> itself is the backdrop.
        if (e.target === e.currentTarget) dialog.current?.close();
      }}
      className="bg-card m-auto max-h-[calc(100dvh-2rem)] w-[min(28rem,calc(100vw-2rem))] overflow-y-auto rounded-3xl border-0 p-0 shadow-elev backdrop:bg-ds-dim backdrop:backdrop-blur-sm"
    >
      {place ? (
        // A fresh flow per place: no code or form carries over.
        <div key={place.id} className="relative flex flex-col gap-5 px-5 pt-14 pb-5 sm:px-6">
          <button
            type="button"
            onClick={() => dialog.current?.close()}
            aria-label={t("common.label.close")}
            className="bg-muted/70 hover:bg-muted text-muted-foreground absolute top-4 right-4 inline-flex size-8 items-center justify-center rounded-full transition-colors"
          >
            <X className="size-4" aria-hidden />
          </button>
          <OnboardingSteps current={3} />
          {/* The place, centred like a sheet's title (MESITA-3148). */}
          <div className="flex flex-col items-center gap-3 px-6 text-center">
            {place.photo ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={place.photo} alt="" className="size-16 rounded-2xl object-cover shadow-ds-card" />
            ) : (
              <span className="bg-muted flex size-16 items-center justify-center rounded-2xl">
                <MapPin className="text-muted-foreground size-6" aria-hidden />
              </span>
            )}
            <div className="flex min-w-0 flex-col items-center gap-1">
              <p className="text-muted-foreground flex items-center gap-2 text-ds-caption-1 font-medium">
                {t("claim.eyebrow")}
              </p>
              <h2 className="text-ds-title-3 font-semibold tracking-tight">{place.name ?? t("places.unnamed")}</h2>
              {place.address ? <p className="text-muted-foreground line-clamp-2 text-ds-subhead">{place.address}</p> : null}
            </div>
          </div>
          {added ? (
            <p className="text-muted-foreground text-center text-ds-subhead">
              {t("claim.added", { name: place.name ?? t("claim.yourPlace") })}
            </p>
          ) : null}
          <ClaimForm place={place} />
        </div>
      ) : null}
    </dialog>
  );
}
