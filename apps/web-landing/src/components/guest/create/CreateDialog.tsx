"use client";

import { useState } from "react";
import { Check, Loader2, MapPin, Sparkles, X } from "lucide-react";

import { CodeField, useReferralCode } from "@/components/guest/create/CodeField";
import { startAdd, type AddPreview, type AddPricing, type AddSuggestion } from "@/lib/api/add-place";
import { openApp } from "@/lib/anonymous";
import { placeHref } from "@/lib/place-route";
import { usdCents } from "@/lib/platform-prices";
import { browserSupabase } from "@/lib/supabase/browser";
import { useT } from "@/i18n/useT";
import { PRIMARY_INK } from "../modal/parts";

// THE PRE-CHECKOUT (MESITA-6759): the place, what adding it gives and costs,
// a referral code (CodeField) and Continue to Stripe with the total. It sells
// the place only (MESITA-7219, Pato: "mejor déjalo separado"); Premier is
// sold on the place's own Upgrade page. Every number is the server's: the
// price from the pricing read, the discounted total from the code check; the
// start prices it again.

export function CreateDialog({
  place,
  preview,
  pricing,
  firstCode,
  onClose,
  onOpenPlace,
}: {
  place: AddSuggestion;
  /** undefined while it loads, null when it could not be read. */
  preview: AddPreview | null | undefined;
  /** undefined while it loads: the box holds its place and the button waits
   *  (MESITA-7487). null when it could not be read: Continue still opens
   *  Checkout, which shows the price. */
  pricing: AddPricing | null | undefined;
  /** The code a referral link brought (/add?code=…). */
  firstCode: string;
  onClose: () => void;
  onOpenPlace: (href: string) => void;
}) {
  const t = useT();
  const [paying, setPaying] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const code = useReferralCode(pricing ?? null, firstCode);

  const listCents = pricing?.priceCents ?? null;
  const charge = code.charge;
  const pricePending = pricing === undefined;

  const pay = async () => {
    // A code typed and not applied yet: apply it, so the total on the button
    // is the one charged before the guest goes on.
    if (code.on && code.pending) return code.apply();
    setPaying(true);
    setError(null);
    const answer = await startAdd(browserSupabase(), {
      googlePlaceId: place.placeId,
      name: place.mainText,
      returnUrl: `${window.location.origin}${window.location.pathname}`,
      code: code.applied?.code ?? null,
    });
    if (answer.kind === "checkout") {
      window.location.assign(answer.url);
      return;
    }
    setPaying(false);
    if (answer.kind === "free") {
      onClose();
      openApp();
    } else if (answer.kind === "exists" && answer.building) setError(t("guest.addPlace.buildingSlow"));
    else if (answer.kind === "exists") onOpenPlace(placeHref(answer.slug || answer.id));
    else if (answer.kind === "code") code.reject(answer.message);
    else setError(answer.error ?? t("guest.addPlace.failed"));
  };

  const name = preview?.name || place.mainText;
  const where = [preview?.category, preview?.address || place.secondaryText].filter(Boolean).join(" · ");

  // DESIGN B (MESITA-7463, Pato: "better design for this box", "consider
  // mobile narrow design too", "Build B"): the place leads. Its photo fills
  // the top of the box with the name over it, on a dark fade so white words
  // read on any picture; with no photo the band is plum. Then the price on
  // one line, four short lines with pink checks, the button. One layout at
  // every width: the phone's sheet is the same box, a little shorter.
  return (
    <div className="flex min-h-0 flex-col overflow-y-auto bg-white text-left text-[#191116]" data-create-preview>
      <div className="relative h-[190px] shrink-0 overflow-hidden bg-[#191116] md:h-[220px]">
        {preview?.photoUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={preview.photoUrl} alt="" className="absolute inset-0 h-full w-full object-cover" />
        ) : (
          <span className="absolute inset-0 flex items-center justify-center pb-10 text-white/50">
            {preview === undefined ? <Loader2 className="h-6 w-6 animate-spin" aria-hidden /> : <MapPin className="h-7 w-7" aria-hidden />}
          </span>
        )}
        <div className="absolute inset-0 bg-gradient-to-b from-[#191116]/0 from-30% to-[#191116]/85" aria-hidden />
        <div className="absolute inset-x-5 bottom-4 flex flex-col gap-1 md:inset-x-6 md:bottom-[18px]">
          <h2 className="text-[22px] leading-[1.1] font-bold tracking-[-0.025em] text-white md:text-[26px]">{name}</h2>
          {where ? <p className="truncate text-[13px] text-[#f1e9ee] md:text-sm">{where}</p> : null}
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label={t("guest.addPlace.close")}
          className="absolute top-3 right-3 flex size-11 items-center justify-center rounded-full bg-white text-[#191116] transition outline-none hover:bg-[#f2f0f2] focus-visible:ring-2 focus-visible:ring-[#191116]"
        >
          <X className="size-5" strokeWidth={2.2} aria-hidden />
        </button>
      </div>

      <div className="flex flex-col gap-4 p-5 pb-6 md:gap-5 md:p-6">
      {listCents !== null || pricePending ? (
        <div className="flex flex-col gap-4 md:gap-5" data-create-price>
          <span className="flex flex-wrap items-baseline gap-x-2.5">
            {listCents === null ? (
              <span className="animate-pulse rounded-[10px] bg-[#f0edf0] text-[34px] leading-[1.1] font-bold tracking-[-0.035em] text-transparent select-none motion-reduce:animate-none md:text-[40px]" aria-hidden>
                {usdCents(2000)}
              </span>
            ) : (
              <span className="text-[34px] leading-[1.1] font-bold tracking-[-0.035em] md:text-[40px]">{usdCents(charge(listCents))}</span>
            )}
            {listCents !== null && charge(listCents) !== listCents ? <s className="text-[17px] font-semibold text-[#6b6068]">{usdCents(listCents)}</s> : null}
            <span className="text-sm text-[#6b6068] md:text-[15px]">{t("guest.create.choice.once")}</span>
          </span>
          <ul className="flex flex-col gap-2.5 md:gap-3">
            {["built", "facts", "map", "claim"].map((k) => (
              <li key={k} className="flex gap-2.5 text-sm leading-[1.35] text-[#3a3238] md:text-[15px]">
                <Check className="mt-px size-[18px] shrink-0 text-[#ff5c97]" strokeWidth={2.6} aria-hidden />
                <span>{t(`guest.create.choice.createGets.${k}`)}</span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {code.on ? <CodeField code={code} listCents={listCents} /> : null}

      <div className="flex flex-col gap-3">
        {error ? (
          <p role="alert" className="text-[15px] font-semibold text-[#b3131f]">
            {error}
          </p>
        ) : null}
        <button
          type="button"
          disabled={paying || pricePending || code.checking}
          onClick={() => void pay()}
          className={PRIMARY_INK}
          data-create-pay
        >
          {paying || pricePending ? <Loader2 className="h-5 w-5 animate-spin" aria-hidden /> : <Sparkles className="h-5 w-5" strokeWidth={2.2} aria-hidden />}
          {listCents !== null ? t("guest.addPlace.pay", { price: usdCents(charge(listCents)) }) : t("guest.addPlace.payNoPrice")}
        </button>
        <p className="text-center text-[12.5px] leading-[1.45] text-[#6b6068]">{t("guest.addPlace.stripe")}</p>
      </div>
      </div>
    </div>
  );
}
