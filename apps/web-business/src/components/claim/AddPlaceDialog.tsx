"use client";

// Add a place (MESITA-3138): a Google listing Mesita doesn't hold opens this
// dialog before anything is added (MESITA-2941: no wrong places). One Details
// read when it opens (business-place-find's preview); nothing is stored, and
// a failed or photo-less read keeps the plum band: Add never waits on it.
//
// THE GUEST'S BOX (MESITA-7636, Pato: "the modal too add place from business
// console looks like shit", "use same as guest app"): this is a twin of the
// guest web's Add a place box, design B (apps/web-landing/src/components/
// guest/create/CreateDialog.tsx, MESITA-7463), in the same classes and
// tokens; the two apps cannot share a component, so change both together.
// The photo fills the top with the name over a dark fade, then the price
// (always US$, MESITA-7534), five lines with pink checks (four while
// reservations are off), the black button with the price, the Stripe line. No stars (MESITA-7463), and the pitch
// names no network (MESITA-5265); the photo's author credit stays. Only the
// wiring is Business's: the last line and what follows the payment, the
// place in Your places and its claim (ClaimSearch).
// While Add runs the button gives way to a status row: the create steps
// (free add), "Opening the payment…" (paid) or "Building the profile…"
// (MESITA-6926).

import { useEffect, useRef, useState } from "react";
import { Check, Loader2, MapPin, Sparkles, X } from "lucide-react";
import { moneyLabel } from "@mesita/place-profile/lib/money";
import { previewGooglePlace, type AddTiers, type FoundPlace, type GooglePreview } from "@/lib/api/claim";
import { AddCodeField, type AddCode } from "./AddCodeField";
import { GenerateSteps } from "@/components/place-manage/GenerateSteps";
import { attempt } from "@/lib/attempt";
import { useLanguage, useT } from "@/i18n/useT";
import { useCapabilities } from "@/lib/place-tab";

/** "US$20": dollars, never a bare "$" (it reads as pesos). */
export const addPrice = (cents: number): string => moneyLabel(cents, "USD");

/** The guest web's main action (modal/parts.tsx PRIMARY_INK): 52px, black, full width. */
const PRIMARY_INK =
  "flex h-[52px] w-full items-center justify-center gap-2 rounded-ds-md bg-ds-ink px-4 text-base font-bold text-ds-on-dark transition outline-none hover:opacity-90 active:scale-[0.99] focus-visible:ring-2 focus-visible:ring-ds-ink focus-visible:ring-offset-2 disabled:opacity-60";

const GETS = ["built", "facts", "map", "reserve", "claim"] as const;

export function AddPlaceDialog({
  place,
  tiers,
  code,
  adding,
  building = false,
  error,
  onConfirm,
  onClose,
}: {
  place: FoundPlace | null;
  /** What adding costs: undefined while it is read, null when adding is free. */
  tiers: AddTiers | null | undefined;
  code: AddCode;
  adding: boolean;
  /** The place was added and its first build runs (MESITA-6926). */
  building?: boolean;
  error: string | null;
  onConfirm: () => void;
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
      aria-label={t("add.dialogLabel")}
      onCancel={(e) => {
        if (adding) e.preventDefault();
      }}
      onClose={() => {
        if (!adding) onClose();
      }}
      onClick={(e) => {
        // p-0 + inner wrapper: a click on the <dialog> itself is the backdrop.
        if (!adding && e.target === e.currentTarget) onClose();
      }}
      // The guest web's LocalDialog panel: 520px, the xl corner, the float
      // shadow, a dim blurred backdrop.
      className="bg-ds-paper text-ds-ink shadow-ds-float rounded-ds-xl m-auto max-h-[calc(100dvh-2.5rem)] w-[min(520px,calc(100vw-2.5rem))] overflow-hidden border-0 p-0 backdrop:bg-[rgba(23,23,23,0.55)] backdrop:backdrop-blur-[6px] open:flex open:flex-col"
    >
      {place?.google_place_id ? (
        // A fresh body per listing: no preview carries over.
        <Body key={place.google_place_id} place={place} tiers={tiers} code={code} adding={adding} building={building} error={error} onConfirm={onConfirm} onClose={onClose} />
      ) : null}
    </dialog>
  );
}

function Body({
  place,
  tiers,
  code,
  adding,
  building,
  error,
  onConfirm,
  onClose,
}: {
  place: FoundPlace;
  tiers: AddTiers | null | undefined;
  code: AddCode;
  adding: boolean;
  building: boolean;
  error: string | null;
  onConfirm: () => void;
  onClose: () => void;
}) {
  const t = useT();
  const { language } = useLanguage();
  // undefined while the read runs, null when it failed.
  const [preview, setPreview] = useState<GooglePreview | null | undefined>(undefined);

  useEffect(() => {
    let live = true;
    // attempt(): a read that never answers ends as a failed read, not a spinner forever.
    attempt(previewGooglePlace(place.google_place_id!)).then((r) => {
      if (live) setPreview(r.ok ? r.data : null);
    });
    return () => {
      live = false;
    };
  }, [place.google_place_id]);

  // MESITA-7700: the pitch promises no reservations while they are off.
  const reservationsOn = useCapabilities().reservations;
  const name = preview?.name || place.name || t("places.unnamed");
  const where = [preview?.category, preview?.address || place.address].filter(Boolean).join(" · ");
  const pricePending = tiers === undefined;
  const listCents = tiers ? tiers.totalCents : null;
  const noRefund = tiers?.noRefund ? (language.startsWith("es") ? tiers.noRefund.es : tiers.noRefund.en) : null;

  return (
    <div className="flex min-h-0 flex-col overflow-y-auto text-left" data-add-preview>
      <div className="bg-ds-ink relative h-[190px] shrink-0 overflow-hidden md:h-[220px]">
        {preview?.photoUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={preview.photoUrl} alt="" className="absolute inset-0 h-full w-full object-cover" />
        ) : (
          <span className="text-ds-on-dark/50 absolute inset-0 flex items-center justify-center pb-10">
            {preview === undefined ? <Loader2 className="h-6 w-6 animate-spin" aria-hidden /> : <MapPin className="h-7 w-7" aria-hidden />}
          </span>
        )}
        <div className="from-ds-ink/0 to-ds-ink/85 absolute inset-0 bg-gradient-to-b from-30%" aria-hidden />
        {preview?.photoUrl && preview.photoAuthor ? (
          <span className="bg-ds-ink/55 text-ds-on-dark absolute top-4 left-4 max-w-[60%] truncate rounded-full px-2.5 py-1 text-[0.75rem] leading-4">
            {t("add.photoBy", { author: preview.photoAuthor })}
          </span>
        ) : null}
        <div className="absolute inset-x-5 bottom-4 flex flex-col gap-1 md:inset-x-6 md:bottom-[18px]">
          <h2 className="text-ds-on-dark text-[1.375rem] leading-[1.1] font-bold tracking-[-0.025em] md:text-[1.75rem]">{name}</h2>
          {where ? <p className="text-ds-on-dark-muted truncate text-[0.8125rem] md:text-[0.9375rem]/5">{where}</p> : null}
        </div>
        <button
          type="button"
          onClick={onClose}
          disabled={adding}
          aria-label={t("common.label.close")}
          className="bg-ds-paper text-ds-ink hover:bg-ds-fill focus-visible:ring-ds-ink absolute top-3 right-3 flex size-11 items-center justify-center rounded-full transition outline-none focus-visible:ring-2 disabled:opacity-50"
        >
          <X className="size-5" strokeWidth={2.2} aria-hidden />
        </button>
      </div>

      <div className="flex flex-col gap-4 p-5 pb-6 md:gap-5 md:p-6">
        <div className="flex flex-col gap-4 md:gap-5" data-add-price>
          {listCents !== null || pricePending ? (
            <div className="flex flex-col gap-1">
              <span className="flex min-w-0 flex-wrap items-baseline gap-x-3">
                {listCents === null ? (
                  <span
                    className="rounded-ds-sm bg-ds-fill animate-pulse text-[2.125rem] leading-[1.1] font-bold tracking-[-0.035em] text-transparent select-none motion-reduce:animate-none md:text-[2.75rem]"
                    aria-hidden
                  >
                    {addPrice(2000)}
                  </span>
                ) : (
                  <span className="text-[2.125rem] leading-[1.1] font-bold tracking-[-0.035em] whitespace-nowrap md:text-[2.75rem]">{addPrice(code.charge(listCents))}</span>
                )}
                {listCents !== null && code.charge(listCents) !== listCents ? (
                  <s className="text-ds-muted text-[1.0625rem] font-semibold">{addPrice(listCents)}</s>
                ) : null}
              </span>
              <span className="text-ds-muted text-[0.9375rem]/5 text-balance">{t("add.box.once")}</span>
            </div>
          ) : null}
          <ul className="flex flex-col gap-3 text-balance">
            {GETS.filter((k) => k !== "reserve" || reservationsOn).map((k) => (
              <li key={k} className="text-ds-muted flex gap-3 text-[0.9375rem] leading-[1.35]">
                <Check className="text-ds-tint mt-px size-[18px] shrink-0" strokeWidth={2.6} aria-hidden />
                <span>{t(`add.box.gets.${k}`)}</span>
              </li>
            ))}
          </ul>
        </div>

        {tiers ? <AddCodeField code={code} disabled={adding} /> : null}

        <div className="flex flex-col gap-3">
          {error ? (
            <p role="alert" className="text-ds-danger text-[0.9375rem] font-semibold">
              {error}
            </p>
          ) : null}
          {adding && building ? (
            <p role="status" className="rounded-ds-lg bg-ds-fill flex items-center gap-3 px-4 py-4 text-[0.9375rem] font-semibold">
              <Loader2 className="text-ds-ink size-4 shrink-0 animate-spin" aria-hidden />
              {t("add.building")}
            </p>
          ) : adding && tiers ? (
            <p role="status" className="rounded-ds-lg bg-ds-fill flex items-center gap-3 px-4 py-4 text-[0.9375rem] font-semibold">
              <Loader2 className="text-ds-ink size-4 shrink-0 animate-spin" aria-hidden />
              {t("add.tiers.opening")}
            </p>
          ) : adding ? (
            <div role="status" className="rounded-ds-lg bg-ds-fill flex flex-col items-center gap-2 px-4 py-4 text-center">
              <div className="flex h-10 items-center justify-center">
                <GenerateSteps />
              </div>
              <p className="text-ds-muted text-[0.9375rem]">{t("add.adding")}</p>
            </div>
          ) : (
            <button
              type="button"
              onClick={onConfirm}
              disabled={pricePending || code.blocking}
              className={PRIMARY_INK}
              data-add-pay
            >
              {pricePending ? <Loader2 className="h-5 w-5 animate-spin" aria-hidden /> : <Sparkles className="h-5 w-5" strokeWidth={2.2} aria-hidden />}
              {listCents !== null ? t("add.box.pay", { price: addPrice(code.charge(listCents)) }) : t("add.box.payFree")}
            </button>
          )}
          {tiers ? (
            <p className="text-ds-muted text-center text-[0.8125rem] leading-[1.45] text-balance">
              {t("add.box.stripe")}
              {noRefund ? ` ${noRefund}` : ""}
            </p>
          ) : null}
        </div>
      </div>
    </div>
  );
}
