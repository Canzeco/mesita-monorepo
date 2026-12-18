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
  /** null when the price could not be read: Continue still opens Checkout. */
  pricing: AddPricing | null;
  /** The code a referral link brought (/add?code=…). */
  firstCode: string;
  onClose: () => void;
  onOpenPlace: (href: string) => void;
}) {
  const t = useT();
  const [paying, setPaying] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const code = useReferralCode(pricing, firstCode);

  const listCents = pricing?.priceCents ?? null;
  const charge = code.charge;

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

  return (
    <div className="flex min-h-0 flex-col gap-5 overflow-y-auto bg-white p-5 text-left text-[#141414] md:gap-[22px] md:p-7" data-create-preview>
      <div className="flex items-start gap-4 md:gap-[18px]">
        <div className="relative size-16 shrink-0 overflow-hidden rounded-[14px] bg-[#f3f3f3] md:size-[96px]">
          {preview?.photoUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={preview.photoUrl} alt="" className="absolute inset-0 h-full w-full object-cover" />
          ) : (
            <span className="absolute inset-0 flex items-center justify-center text-[#9a9a9a]">
              {preview === undefined ? <Loader2 className="h-6 w-6 animate-spin" aria-hidden /> : <MapPin className="h-7 w-7" aria-hidden />}
            </span>
          )}
        </div>
        <div className="flex min-w-0 flex-1 flex-col gap-1.5">
          <h2 className="text-[20px] leading-[1.2] font-extrabold tracking-[-0.02em] md:text-[24px]">{preview?.name || place.mainText}</h2>
          {preview?.category ? <p className="text-[15px] text-[#4a4a4a]">{preview.category}</p> : null}
          <p className="text-[15px] text-[#5d5d5d]">{preview?.address || place.secondaryText}</p>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label={t("guest.addPlace.close")}
          className="flex size-9 shrink-0 items-center justify-center rounded-full bg-[#f2f2f0] text-[#171717] transition outline-none hover:bg-[#e8e8e5] focus-visible:ring-2"
        >
          <X className="size-[18px]" strokeWidth={2.2} aria-hidden />
        </button>
      </div>

      {listCents !== null ? (
        <div className="flex flex-col gap-3.5 rounded-[18px] border-2 border-[#ececea] p-4 md:p-5" data-create-price>
          <span className="flex flex-col gap-0.5">
            <span className="flex items-baseline gap-2">
              <span className="text-[30px] leading-[1.1] font-extrabold tracking-[-0.03em] md:text-[36px]">{usdCents(charge(listCents))}</span>
              {charge(listCents) !== listCents ? <s className="text-[17px] font-semibold text-[#5d5d5d]">{usdCents(listCents)}</s> : null}
            </span>
            <span className="text-[14px] text-[#5d5d5d]">{t("guest.create.choice.once")}</span>
          </span>
          <ul className="flex flex-col gap-2">
            {["built", "facts", "map", "claim"].map((k) => (
              <li key={k} className="flex gap-2 text-[15px] leading-[1.4]">
                <Check className="mt-0.5 h-4 w-4 shrink-0 text-[#171717]" strokeWidth={2.6} aria-hidden />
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
          disabled={paying || code.checking}
          onClick={() => void pay()}
          className={PRIMARY_INK}
          data-create-pay
        >
          {paying ? <Loader2 className="h-5 w-5 animate-spin" aria-hidden /> : <Sparkles className="h-5 w-5" strokeWidth={2.2} aria-hidden />}
          {listCents !== null ? t("guest.addPlace.pay", { price: usdCents(charge(listCents)) }) : t("guest.addPlace.payNoPrice")}
        </button>
        <p className="text-center text-[12.5px] leading-[1.45] text-[#5c5c5c]">{t("guest.addPlace.stripe")}</p>
      </div>
    </div>
  );
}
