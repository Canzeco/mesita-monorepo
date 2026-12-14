"use client";

import { useState } from "react";
import { Check, Crown, Loader2, MapPin, Sparkles, X } from "lucide-react";

import { CodeField, useReferralCode } from "@/components/guest/create/CodeField";
import { startAdd, type AddOption, type AddPreview, type AddPricing, type AddSuggestion } from "@/lib/api/add-place";
import { openApp } from "@/lib/anonymous";
import { placeHref } from "@/lib/place-route";
import { browserSupabase } from "@/lib/supabase/browser";
import { cn } from "@/lib/utils";
import { useT } from "@/i18n/useT";

// THE PRE-CHECKOUT (MESITA-6759, design C2 "Two cards"): the place, then
// Create and Create + Premier side by side (stacked on a phone), a referral
// code that takes its percent off either one (CodeField), and Continue to Stripe with the
// total. Every number is the server's: the two options from the pricing read,
// the discounted totals from the code check; the start prices it again.

const usd = (cents: number) => `US$${(cents / 100).toFixed(cents % 100 ? 2 : 0)}`;

type Plan = AddOption["plan"];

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
  const alone = pricing?.options.find((o) => o.plan === 0) ?? null;
  const premier = pricing?.options.find((o) => o.plan === 1) ?? null;
  const [plan, setPlan] = useState<Plan>(1);
  const [paying, setPaying] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const code = useReferralCode(pricing, firstCode);

  const picked = plan === 1 && premier ? premier : alone;
  const listCents = picked?.totalCents ?? pricing?.priceCents ?? null;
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
      plan: picked?.plan ?? 0,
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
        <div className="relative size-20 shrink-0 overflow-hidden rounded-[14px] bg-[#f3f3f3] md:size-[120px]">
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
          className="flex size-11 shrink-0 items-center justify-center rounded-full bg-[#f2f2f2] outline-none focus-visible:ring-2"
        >
          <X className="h-5 w-5" strokeWidth={2.2} aria-hidden />
        </button>
      </div>

      {alone && premier ? (
        <div role="radiogroup" aria-label={t("guest.create.choice.label")} className="grid gap-3.5 md:grid-cols-2" data-create-choice>
          <PlanCard
            on={picked?.plan === 0}
            onPick={() => setPlan(0)}
            name={t("guest.create.choice.create")}
            listCents={alone.totalCents}
            chargeCents={charge(alone.totalCents)}
            sub={t("guest.create.choice.once")}
            items={["built", "facts", "map"].map((k) => t(`guest.create.choice.createGets.${k}`))}
          />
          <PlanCard
            premier
            on={picked?.plan === 1}
            onPick={() => setPlan(1)}
            name={t("guest.create.choice.premier")}
            listCents={premier.totalCents}
            chargeCents={charge(premier.totalCents)}
            sub={t("guest.create.choice.premierSum", { place: usd(premier.totalCents - premier.planCents), plan: usd(premier.planCents) })}
            items={["all", "first", premier.renews ? "renews" : "once"].map((k) => t(`guest.create.choice.premierGets.${k}`))}
          />
        </div>
      ) : null}

      {code.on ? <CodeField code={code} listCents={listCents} usd={usd} /> : null}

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
          className="inline-flex h-14 w-full shrink-0 items-center justify-center gap-2.5 rounded-full bg-[#141414] px-6 text-[17px] font-bold text-white transition outline-none hover:opacity-90 focus-visible:ring-2 disabled:opacity-50"
          data-create-pay
        >
          {paying ? <Loader2 className="h-5 w-5 animate-spin" aria-hidden /> : <Sparkles className="h-5 w-5" strokeWidth={2.2} aria-hidden />}
          {listCents !== null ? t("guest.addPlace.pay", { price: usd(charge(listCents)) }) : t("guest.addPlace.payNoPrice")}
        </button>
        <p className="text-center text-[14px] leading-[1.45] text-[#5d5d5d]">{t("guest.addPlace.stripe")}</p>
      </div>
    </div>
  );
}

/** One of the two cards: its name and radio, the price (the list price struck
 *  beside it with a code), one line under it, and what it gives. */
function PlanCard({
  on,
  onPick,
  name,
  listCents,
  chargeCents,
  sub,
  items,
  premier = false,
}: {
  on: boolean;
  onPick: () => void;
  name: string;
  listCents: number;
  chargeCents: number;
  sub: string;
  items: string[];
  premier?: boolean;
}) {
  return (
    <label
      className={cn(
        "flex cursor-pointer flex-col gap-3.5 rounded-[16px] border-2 p-4 transition has-[:focus-visible]:ring-2 md:p-5",
        on ? (premier ? "border-[#940543] bg-[#fdf5f8]" : "border-[#141414]") : "border-[#e5e5e5]",
      )}
    >
      <span className="flex items-center gap-2 text-[17px] font-bold">
        {premier ? <Crown className="h-[18px] w-[18px] shrink-0 text-[#940543]" strokeWidth={2.2} aria-hidden /> : null}
        <span className="flex-1">{name}</span>
        <input type="radio" name="create-plan" checked={on} onChange={onPick} className="size-5 shrink-0 accent-[#141414] outline-none" />
      </span>
      <span className="flex flex-col gap-0.5">
        <span className="flex items-baseline gap-2">
          <span className="text-[30px] leading-[1.1] font-extrabold tracking-[-0.03em] md:text-[36px]">{usd(chargeCents)}</span>
          {chargeCents !== listCents ? <s className="text-[17px] font-semibold text-[#5d5d5d]">{usd(listCents)}</s> : null}
        </span>
        <span className="text-[14px] text-[#5d5d5d]">{sub}</span>
      </span>
      <span role="list" className="flex flex-col gap-2">
        {items.map((line) => (
          <span role="listitem" key={line} className="flex gap-2 text-[15px] leading-[1.4]">
            <Check className={cn("mt-0.5 h-4 w-4 shrink-0", premier && "text-[#940543]")} strokeWidth={2.6} aria-hidden />
            <span>{line}</span>
          </span>
        ))}
      </span>
    </label>
  );
}
