"use client";

// GENERATE, CONFIRMED, AWAITED (Pato, MESITA-2935: "before create, also show
// a confirmation modal … create the place, and after the place is created
// open the profile"). A Search row's Generate opens this dialog: the
// sparkles tile, "Generate a profile?", one line, the place's name and
// address, Cancel and Generate. The tap creates, never a render or an
// effect; landed, the parent opens the REAL profile. The opening route's
// generating screen never shows from Search. Landed, the card reads
// "Opening profile…" and stays up until the profile replaces it; the parent
// closes it when the address moves (MESITA-2957).
//
// ONE CARD, THREE STATES, ONE HEIGHT (design review, 2026-10-28). Confirm,
// generating and error share the tile, the title line, the body line and the
// place box; only the words change. The footer is a fixed slot (5.5rem)
// whose two layers cross-fade: the buttons (one full-width 48px primary, the
// Generate, Pay or Try again, with Cancel a quiet word under it) and the
// step line (GenerateSteps, about ten seconds, measured). Nothing jumps
// (D6); the icon stays still (D8). Focus moves with the state: Generate on
// open, the card while it runs (the status is announced), Try again on an
// error (D11). While the create runs a backdrop tap or Esc does nothing.
//
// GOOGLE'S PREVIEW FIRST (Pato, MESITA-2941: "i don't want false positives,
// people adding the wrong place"). The dialog opens with one Details read:
// Google's first photo as the hero, then the category, stars and full
// address in the place box, so two places with one name read apart before
// anything is created. A failed or photo-less read keeps the sparkles tile
// in the hero; Generate never waits for the preview.
//
// WHO MAY ADD IT (Pato, 2026-11-22, MESITA-4681). The preview also answers
// `addable`: the gates Create applies (signed in, Creation's minimum Google
// reviews, an Atlas category, the month's limit). A refusal keeps the place on
// screen, turns Generate off and says why in the body line; an allowed add
// shows the month ("You can add 10 places a month to Mesita · 7 left").
//
// A NEW PLACE COSTS A PRICE (MESITA-5180, Pato: "it costs one dollar to
// create or add new place"). With a price the same card reads "Add {name} to
// Mesita", the price, and "Pay {price}": the tap asks
// consumer-place-create-start and only its Checkout answer leaves for
// Stripe (lib/place-create.ts › paidConfirmStep). An existing place opens,
// free mode falls back to the free create, a refusal says why. A free create
// answered 402 never creates: the card turns paid with the 402's price.
// `GoogleAddPreview` is the Google-only screen's version (a 402 on open):
// the preview with "Add to Mesita · {price}", which opens this card.
//
// THREE PRODUCTS, ONE PAYMENT (Genesis H1, MESITA-5745). When the pricing
// read carries the server's three options (genesis_premier_plans on), the
// paid card lists them as three rows to pick one from: the place only, + a
// year of Premier Pro, + a year of Premier Max, each with what it includes
// and its total; Pro starts picked and wears "Recommended". The pay button
// carries the picked total, the start sends the picked plan (the server
// prices it), and under the button the configured no-refunds line
// (MESITA-5670), all in the guest's language. The rows take the perks'
// place and the hero runs shorter, so the card fits a 375px phone. One
// option or none (flag off): the card is the one-price card above.
//
// A PARTNER CODE (Genesis I2, MESITA-5761). While partner codes are on, a
// paid card carries the one PartnerCodeField under what it sells: a code
// the check answers ok turns every total and the pay button to the
// discounted amount (each row's list price struck through beside it); a
// typed code not yet good keeps Pay off. The start sends the code and checks
// it again; a code it refuses comes back to the field, and Stripe charges
// the start's amount.

import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { usePathname } from "next/navigation";
import { Camera, CreditCard, MapPin, Sparkles, Star, Users, type LucideIcon } from "lucide-react";

import {
  GenerateSteps,
  GenerateTile,
} from "@/components/consumer/GeneratingPlace";
import { Screen } from "@/components/consumer/nav/Screen";
import {
  PartnerCodeField,
  StruckPrice,
  usePartnerCode,
} from "@/components/consumer/PartnerCodeField";
import { LocalDialog } from "@/components/consumer/overlay/LocalOverlay";
import { useOpenPlaceHref } from "@/lib/use-open-place-href";
import { useBrowserSupabase } from "@/lib/supabase/browser";
import {
  apiPreviewGooglePlace,
  type GooglePlacePreview,
  verdictLine,
} from "@/lib/api/place-search";
import { EFError } from "@/lib/api/_invoke";
import {
  apiGetPlaceCreatePricing,
  apiStartPlaceCreate,
  paymentRequiredCents,
  type PlaceCreateOption,
  type PlaceCreatePlan,
  type PlaceCreatePricing,
} from "@/lib/api/place-create";
import { placeNoRefund } from "@/lib/api/boost";
import { partnerStartRefusal } from "@/lib/api/partner-code";
import { useLocale, useT } from "@/i18n/useT";
import {
  defaultPlaceCreatePlan,
  paidConfirmStep,
  pickedPlaceCreateOption,
  placeCreateCardWords,
  placeCreateOptionRow,
  placeCreatePrice,
  placeCreateReturnUrl,
  pricingForPaidCard,
} from "@/lib/place-create";
import {
  getOrCreateGooglePlace,
  type OpenedGooglePlace,
} from "@/lib/use-open-google-place";
import {
  PRIMARY_BUTTON_CLASS,
  SHEET_TITLE_CLASS,
} from "@/lib/ui-classes";
import { cn, errMsg } from "@/lib/utils";

export type GenerateTarget = {
  /** The Google Place ID get-or-create keys on. */
  gid: string;
  name: string;
  address?: string | null;
  /** Adding costs this much (MESITA-5180): the card asks to pay. */
  priceCents?: number | null;
  /** Google's preview, already read (the 402 screen): no second read. */
  preview?: GooglePlacePreview | null;
  /** The pricing read, already made (Add a place): no second read. Left
   *  out, a paid card reads it once for its options (MESITA-5745). */
  pricing?: PlaceCreatePricing | null;
};

// "opening": the create landed and the profile is on its way; the parent
// closes the dialog once the address moves (MESITA-2957). "paying": the
// start is out, or the browser is on its way to Checkout.
type Phase = "confirm" | "generating" | "paying" | "opening" | "error";

/** FLOATING, NOT A PAGE (Pato, 2026-11-22, MESITA-4665: "the modal to add
 *  new place must be floating, not its own subpage"): Search and Add a place
 *  open the confirm in the app's floating card over the screen they came
 *  from. While the create runs, the backdrop and Escape do nothing; landed,
 *  the profile opens and the card closes when the address moves
 *  (MESITA-2957). /search/generate stays a page for old links. */
export function useGenerateModal(): { openGenerate: (t: GenerateTarget) => void; modal: ReactNode } {
  const [target, setTarget] = useState<GenerateTarget | null>(null);
  const [busy, setBusy] = useState(false);
  const open = useOpenPlaceHref();
  const pathname = usePathname();
  const [openedAt, setOpenedAt] = useState<string | null>(null);
  // The address moved (the profile opened, or Back): the card closes.
  if (target && openedAt !== null && pathname !== openedAt) {
    setTarget(null);
    setOpenedAt(null);
    setBusy(false);
  }
  const close = () => {
    if (busy) return;
    setTarget(null);
    setOpenedAt(null);
  };
  const modal = (
    <LocalDialog open={target !== null} onClose={close} ariaLabel="Add a place" fit>
      {target ? (
        <div className="scrollbar-thin-dark min-h-0 flex-1 overflow-y-auto">
          <GenerateBody
            key={target.gid}
            target={target}
            onClose={close}
            onGenerated={(opened) => open(opened.href)}
            onBusy={setBusy}
          />
        </div>
      ) : null}
    </LocalDialog>
  );
  return {
    openGenerate: (t) => {
      setTarget(t);
      setOpenedAt(pathname ?? "");
    },
    modal,
  };
}

/** The confirm, on its own page (MESITA-4113). The tap creates; the page
 *  stays up until the real profile replaces it (MESITA-2957). */
export function GeneratePlaceScreen({
  target,
  onClose,
  onGenerated,
}: {
  target: GenerateTarget;
  onClose: () => void;
  onGenerated: (opened: OpenedGooglePlace) => void;
}) {
  const [busy, setBusy] = useState(false);
  return (
    <Screen
      title="Add"
      scrolls
      onBack={() => {
        if (!busy) onClose();
      }}
    >
      <GenerateBody
        target={target}
        onClose={onClose}
        onGenerated={onGenerated}
        onBusy={setBusy}
      />
    </Screen>
  );
}

function GenerateBody({
  target,
  onClose,
  onGenerated,
  onBusy,
}: {
  target: GenerateTarget;
  onClose: () => void;
  onGenerated: (opened: OpenedGooglePlace) => void;
  onBusy: (busy: boolean) => void;
}) {
  const t = useT();
  const supabase = useBrowserSupabase();
  const [phase, setPhase] = useState<Phase>("confirm");
  const phaseRef = useRef<Phase>(phase);
  useEffect(() => {
    phaseRef.current = phase;
  }, [phase]);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const run = useRef(0);
  const cardRef = useRef<HTMLDivElement | null>(null);
  const primaryRef = useRef<HTMLButtonElement | null>(null);
  // undefined while the read runs, null when it failed.
  const [preview, setPreview] = useState<GooglePlacePreview | null | undefined>(
    target.preview,
  );
  // The price when adding costs one: the card asks to pay (MESITA-5180).
  const [paidCents, setPaidCents] = useState<number | null>(
    target.priceCents ?? null,
  );
  // A refusal a second tap can't fix keeps Pay off.
  const [canRetry, setCanRetry] = useState(true);
  const handedPreview = target.preview !== undefined;
  // The pricing read (its three options and the no-refunds line): handed by
  // Add a place, else read once when the card turns paid. undefined: not
  // read yet; null: the read failed (the one-price card). A handed read that
  // said free (paid:false) is read again once the card is paid (MESITA-5879).
  const [pricing, setPricing] = useState<PlaceCreatePricing | null | undefined>(
    target.priceCents != null ? pricingForPaidCard(target.pricing) : target.pricing,
  );
  const [plan, setPlan] = useState<PlaceCreatePlan | null>(null);
  const locale = useLocale();
  // The partner code, on a paid card only (MESITA-5761). Every total the
  // card can charge is priced by the server's check (MESITA-5894).
  const partner = usePartnerCode({
    enabled: paidCents !== null,
    listCents:
      paidCents !== null
        ? [paidCents, ...(pricing?.options ?? []).map((o) => o.total_cents)]
        : [],
  });
  const needsPricing = paidCents !== null && pricing === undefined;
  useEffect(() => {
    if (!needsPricing) return;
    let live = true;
    apiGetPlaceCreatePricing(supabase).then(
      (p) => live && setPricing(p),
      () => live && setPricing(null),
    );
    return () => {
      live = false;
    };
  }, [supabase, needsPricing]);

  // One Details read per open; the body is keyed per place. A preview the
  // caller already read is not read again.
  useEffect(() => {
    if (handedPreview) return;
    let live = true;
    apiPreviewGooglePlace(supabase, target.gid).then(
      (p) => live && setPreview(p),
      () => live && setPreview(null),
    );
    return () => {
      live = false;
    };
  }, [supabase, target.gid, handedPreview]);

  // Focus follows the state (D11). The dialog fades in over a frame, so the
  // first focus waits one. A refused place turns the primary off: the card
  // takes focus then, so it never falls to the page behind.
  const noAdd = preview?.addable != null && !preview.addable.canAdd;
  useEffect(() => {
    const raf = requestAnimationFrame(() => {
      if (
        phase === "generating" ||
        phase === "paying" ||
        phase === "opening" ||
        (noAdd && phase !== "error")
      )
        cardRef.current?.focus();
      else primaryRef.current?.focus();
    });
    return () => cancelAnimationFrame(raf);
  }, [phase, noAdd]);

  // Back from Stripe restores this page from the browser's cache with the card
  // still on "Opening checkout…": show the confirm again.
  useEffect(() => {
    const onShow = (e: PageTransitionEvent) => {
      if (!e.persisted || phaseRef.current !== "paying") return;
      run.current += 1;
      setPhase("confirm");
      onBusy(false);
    };
    window.addEventListener("pageshow", onShow);
    return () => window.removeEventListener("pageshow", onShow);
  }, [onBusy]);

  const generate = async () => {
    const mine = ++run.current;
    setPhase("generating");
    setError(null);
    setCanRetry(true);
    setAttempt((n) => n + 1);
    onBusy(true);
    try {
      const opened = await getOrCreateGooglePlace(supabase, target.gid);
      // Still busy: the dialog holds the screen until the profile replaces
      // it (MESITA-2957).
      if (run.current === mine) {
        setPhase("opening");
        onGenerated(opened);
      }
    } catch (err) {
      if (run.current !== mine) return;
      // 402: this place is new and adding it costs a price. Nothing was
      // created; the card asks to pay instead (MESITA-5180).
      const cents = paymentRequiredCents(err);
      if (cents !== null) {
        setPaidCents(cents);
        // Charging turned on since the pricing read: read it again so the
        // card offers the options (MESITA-5879).
        setPricing(pricingForPaidCard);
        setPhase("confirm");
        onBusy(false);
        return;
      }
      // A refusal with its code and numbers (the month's limit, a Discovery
      // floor) reads in the guest's language (MESITA-5899).
      const said = errMsg(err, t("search.generate.failed"));
      setError(
        err instanceof EFError && err.code && err.body && typeof err.body.values === "object"
          ? verdictLine(t, { reason: err.code, values: err.body.values as Record<string, number>, message: said })
          : said,
      );
      setPhase("error");
      onBusy(false);
    }
  };

  // Pay: the start decides. Only its Checkout answer leaves for Stripe.
  const pay = async () => {
    const mine = ++run.current;
    setPhase("paying");
    setError(null);
    setCanRetry(true);
    onBusy(true);
    const answer = await apiStartPlaceCreate(supabase, {
      googlePlaceId: target.gid,
      name: preview?.name || target.name,
      returnUrl: placeCreateReturnUrl(window.location.origin),
      // The picked product; the server prices it (MESITA-5745).
      ...(picked ? { plan: picked.plan } : {}),
      // A code the check answered ok; the start checks it again.
      partnerCode: partner.applied?.code ?? null,
    });
    if (run.current !== mine) return;
    // The start refused the code itself: the field says why, Pay stays off.
    if (answer.kind === "refused") {
      const refusal = partnerStartRefusal(answer.code, answer.message);
      if (refusal) {
        partner.refuse(refusal.status, refusal.message);
        setPhase("confirm");
        onBusy(false);
        return;
      }
    }
    const step = paidConfirmStep(answer, locale);
    if (step.go === "checkout") {
      // The page leaves; the card holds "Opening checkout…" until it does.
      window.location.assign(step.url);
      return;
    }
    if (step.go === "open" && answer.kind === "exists") {
      setPhase("opening");
      onGenerated({
        href: step.href,
        created: false,
        id: answer.place.id,
        slug: answer.place.slug,
      });
      return;
    }
    if (step.go === "free") {
      // Charging is off: today's free create.
      setPaidCents(null);
      void generate();
      return;
    }
    if (step.go === "message") {
      setError(step.text);
      setCanRetry(step.retry);
    }
    setPhase("error");
    onBusy(false);
  };

  const primary = () => void (paidCents !== null ? pay() : generate());

  const cancel = () => {
    // A closed dialog drops a late answer; the create itself still lands
    // and the lists swap the card (lib/created-places.ts).
    run.current += 1;
    onBusy(false);
    onClose();
  };

  const opening = phase === "opening";
  const paying = phase === "paying";
  const running = phase === "generating" || paying || opening;
  const failed = phase === "error";
  const addable = preview?.addable ?? null;
  const refused = addable !== null && !addable.canAdd;
  const address = preview?.address || target.address;
  const rating = preview?.rating ? preview.rating.toFixed(1) : null;
  // The three products, only on a paid card whose read carries them.
  const options: PlaceCreateOption[] | null =
    paidCents !== null ? (pricing?.options ?? null) : null;
  const picked = options
    ? pickedPlaceCreateOption(options, plan ?? defaultPlaceCreatePlan(options))
    : null;
  // The card's buttons read the guest's language; the option words only on
  // the three-option card (MESITA-5879).
  const cardWords = placeCreateCardWords(locale);
  const words = options ? cardWords : null;
  // What the card sells, at its list price; a partner code charges less.
  const listCents = picked ? picked.total_cents : paidCents;
  const price =
    listCents !== null ? placeCreatePrice(partner.charge(listCents)) : null;
  const placeName = preview?.name || target.name;
  const openingCheckout = words ? words.opening : t("search.generate.openingCheckout");
  const title = price
    ? paying
      ? openingCheckout
      : opening
        ? t("search.generate.openingProfile")
        : failed
          ? t("search.generate.failedTitle")
          : refused
            ? t("search.generate.refusedTitle")
            : words
              ? words.title(placeName)
              : t("search.generate.addNamed", { name: placeName })
    : running
      ? t("search.generate.adding")
      : failed
        ? t("search.generate.failedTitle")
        : refused
          ? t("search.generate.refusedTitle")
          : // ADD, NOT GENERATE (Pato, 2026-11-29, MESITA-5189).
            t("search.generate.addThis");
  const line = failed
    ? error
    : refused
      ? verdictLine(t, addable)
      : words
        ? words.line
        : price
        ? t("search.generate.onePayment", { price })
        : t("search.generate.fromGoogle");

  return (
    <div
      ref={cardRef}
      tabIndex={-1}
      className="flex flex-col items-center text-center outline-none"
      data-generate-place={phase}
    >
      <PreviewHero preview={preview} muted={failed} short={options !== null} />
      <div className="flex w-full flex-col items-center px-6 pt-5 pb-6">
        <div role="status" aria-live="polite" aria-busy={running}>
          <h2 className={SHEET_TITLE_CLASS}>{title}</h2>
          <p
            className={cn(
              "mt-1.5 max-w-[280px] text-sm leading-relaxed",
              price && !failed && !refused
                ? "text-foreground font-semibold"
                : "text-muted-foreground",
            )}
            data-generate-place-price={price && !failed && !refused ? "" : undefined}
          >
            {line}
          </p>
          {/* The month's limit counts free adds only; a paid add has none. */}
          {addable?.canAdd && !failed && !price ? (
            <p className="text-foreground mt-1 max-w-[280px] text-xs font-semibold" data-generate-place-month>
              {verdictLine(t, addable)}
            </p>
          ) : null}
        </div>
        <div className="bg-muted mt-4 flex w-full items-center gap-3 rounded-xl px-3 py-3 text-left">
          <MapPin
            className="text-muted-foreground h-5 w-5 shrink-0"
            strokeWidth={2.25}
            aria-hidden
          />
          <span className="min-w-0 flex-1">
            <span className="text-foreground block truncate text-sm font-semibold">
              {preview?.name || target.name}
            </span>
            {preview?.category || rating ? (
              <span className="text-muted-foreground flex items-center gap-1.5 truncate text-xs">
                {preview?.category ? (
                  <span className="truncate">{preview.category}</span>
                ) : null}
                {preview?.category && rating ? (
                  <span aria-hidden>·</span>
                ) : null}
                {rating ? (
                  <span className="inline-flex shrink-0 items-center gap-1">
                    <Star
                      className="fill-fact-star text-fact-star h-3 w-3"
                      aria-hidden
                    />
                    {rating}
                    {preview?.reviewCount ? (
                      <span>({preview.reviewCount})</span>
                    ) : null}
                  </span>
                ) : null}
              </span>
            ) : null}
            {address ? (
              <span className="text-muted-foreground line-clamp-2 block text-xs">
                {address}
              </span>
            ) : null}
          </span>
        </div>

        {/* WHAT US$1 BUYS (Pato, 2026-11-30, MESITA-5258: "this must have a
            better publicity … mention all the enrichment process and google
            and instagram and facebook and be visible to all the users of
            mesita for 1 dollar"); then "more subtle … an AI generates your
            profile by searching data from the web … don't directly mention
            instagram and facebook and google" (MESITA-5265): no network
            names or logos, three plain marks. */}
        {options && words && picked && !refused ? (
          <PlaceCreateOptions
            options={options}
            picked={picked.plan}
            onPick={setPlan}
            disabled={running}
            label={words.options}
            recommended={words.recommended}
            locale={locale}
            charge={partner.charge}
          />
        ) : null}

        {price && !failed && !refused ? (
          <PartnerCodeField state={partner} disabled={running} className="mt-4" />
        ) : null}

        {!failed && !refused && !options ? (
          <ul className="mt-4 flex w-full flex-col gap-3 text-left" data-generate-place-perks>
            <Perk
              mark={<PerkMark Icon={Sparkles} />}
              title={t("search.generate.perkAiTitle")}
              line={t("search.generate.perkAiLine")}
            />
            <Perk
              mark={<PerkMark Icon={Camera} />}
              title={t("search.generate.perkPhotosTitle")}
              line={t("search.generate.perkPhotosLine")}
            />
            <Perk
              mark={<PerkMark Icon={Users} />}
              title={t("search.generate.perkSeenTitle")}
              line={t("search.generate.perkSeenLine")}
            />
          </ul>
        ) : null}

        {/* The fixed footer slot: buttons and steps cross-fade in place.
            ONE STRONG BUTTON (Pato, MESITA-5258: "the buttons cancel and
            pay x look like shit"): the black primary the full width, Cancel
            a quiet word under it, not a second box. */}
        <div className="relative mt-5 h-[5.5rem] w-full">
          <div
            className={cn(
              "absolute inset-0 flex flex-col gap-1 transition-opacity duration-200 motion-reduce:transition-none",
              running ? "pointer-events-none opacity-0" : "opacity-100",
            )}
            aria-hidden={running}
            inert={running}
          >
            <button
              ref={primaryRef}
              type="button"
              onClick={primary}
              disabled={
                (refused && !failed) ||
                (failed && !canRetry) ||
                needsPricing ||
                (price !== null && partner.blocking)
              }
              className={cn(
                PRIMARY_BUTTON_CLASS,
                "h-12 w-full rounded-xl disabled:pointer-events-none disabled:opacity-40",
              )}
              data-generate-place-confirm={price ? "pay" : "generate"}
            >
              {price && !failed ? (
                <CreditCard className="h-4 w-4" aria-hidden />
              ) : (
                <Sparkles className="h-4 w-4" aria-hidden />
              )}
              {failed
                ? cardWords.tryAgain
                : price
                  ? cardWords.pay(price)
                  : cardWords.add}
            </button>
            <button
              type="button"
              onClick={cancel}
              className="text-muted-foreground hover:text-foreground h-10 w-full rounded-xl text-sm font-semibold transition"
            >
              {cardWords.cancel}
            </button>
          </div>
          <div
            className={cn(
              "absolute inset-0 flex items-center justify-center transition-opacity duration-200 motion-reduce:transition-none",
              running ? "opacity-100" : "pointer-events-none opacity-0",
            )}
            aria-hidden={!running}
          >
            {opening || paying ? (
              <span className="text-foreground animate-in fade-in text-sm font-semibold duration-300 motion-reduce:animate-none">
                {paying ? openingCheckout : t("search.generate.openingProfile")}
              </span>
            ) : running ? (
              <GenerateSteps key={attempt} />
            ) : null}
          </div>
        </div>
        {/* NO REFUNDS, STATED (Genesis H1): the configured line under the
            button, in the guest's language (MESITA-5670). */}
        {options && !refused ? (
          <p
            className="text-muted-foreground mt-2 max-w-[300px] text-xs leading-snug"
            data-generate-place-no-refund
          >
            {placeNoRefund(pricing?.no_refund, locale)}
          </p>
        ) : null}
      </div>
    </div>
  );
}

/** The three products as one radio group (MESITA-5745): each row its name,
 *  what it includes in one line and its total; the recommended one wears
 *  the mark. Native radios, so arrows move the pick. */
function PlaceCreateOptions({
  options,
  picked,
  onPick,
  disabled,
  label,
  recommended,
  locale,
  charge,
}: {
  options: PlaceCreateOption[];
  picked: PlaceCreatePlan;
  onPick: (plan: PlaceCreatePlan) => void;
  disabled: boolean;
  label: string;
  recommended: string;
  locale: string;
  /** What a total charges with the partner code (MESITA-5761). */
  charge: (listCents: number) => number;
}) {
  const name = useId();
  return (
    <fieldset
      className="mt-4 flex w-full min-w-0 flex-col gap-2 text-left"
      disabled={disabled}
      data-generate-place-options
    >
      <legend className="sr-only">{label}</legend>
      {options.map((o) => {
        const row = placeCreateOptionRow(o, locale);
        const on = o.plan === picked;
        return (
          <label
            key={o.plan}
            className={cn(
              "flex cursor-pointer items-center gap-3 rounded-xl border px-3 py-2.5 transition",
              "has-[:focus-visible]:ring-ring has-[:focus-visible]:ring-2",
              on ? "border-foreground bg-muted" : "border-border hover:bg-muted/60",
            )}
            data-generate-place-option={o.plan}
            data-picked={on ? "" : undefined}
          >
            <input
              type="radio"
              name={name}
              value={o.plan}
              checked={on}
              onChange={() => onPick(o.plan)}
              className="sr-only"
            />
            <span
              aria-hidden
              className={cn(
                "flex h-4 w-4 shrink-0 items-center justify-center rounded-full border-2",
                on ? "border-foreground" : "border-muted-foreground/50",
              )}
            >
              {on ? <span className="bg-foreground h-2 w-2 rounded-full" /> : null}
            </span>
            <span className="min-w-0 flex-1">
              <span className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
                <span className="text-foreground text-sm font-semibold">{row.title}</span>
                {o.recommended ? (
                  <span
                    className="bg-foreground text-paper type-meta rounded-full px-1.5 py-px font-semibold"
                    data-generate-place-recommended
                  >
                    {recommended}
                  </span>
                ) : null}
              </span>
              <span className="text-muted-foreground block text-xs leading-snug">{row.line}</span>
            </span>
            <span className="text-foreground shrink-0 text-sm font-semibold tabular-nums">
              <StruckPrice
                list={row.total}
                now={placeCreatePrice(charge(o.total_cents))}
              />
            </span>
          </label>
        );
      })}
    </fieldset>
  );
}

/** A Google-only place that costs a price to add (MESITA-5180, gate d1a):
 *  the opening screen got a 402, so it shows Google's preview with "Add to
 *  Mesita · {price}" instead of creating. The button opens the paid confirm
 *  above with this preview, so Google is read once. */
export function GoogleAddPreview({
  gid,
  name,
  address,
  priceCents,
}: {
  gid: string;
  name: string;
  address?: string | null;
  priceCents: number;
}) {
  const t = useT();
  const supabase = useBrowserSupabase();
  const { openGenerate, modal } = useGenerateModal();
  const [preview, setPreview] = useState<GooglePlacePreview | null | undefined>(
    undefined,
  );
  useEffect(() => {
    let live = true;
    apiPreviewGooglePlace(supabase, gid).then(
      (p) => live && setPreview(p),
      () => live && setPreview(null),
    );
    return () => {
      live = false;
    };
  }, [supabase, gid]);

  const price = placeCreatePrice(priceCents);
  const addable = preview?.addable ?? null;
  const refused = addable !== null && !addable.canAdd;
  const shownName = preview?.name || name || t("search.generate.thisPlace");
  const shownAddress = preview?.address || address;
  const rating = preview?.rating ? preview.rating.toFixed(1) : null;

  return (
    <div
      className="mx-auto flex w-full max-w-md flex-col items-center text-center"
      data-google-add-preview
    >
      <PreviewHero preview={preview} muted={false} />
      <div className="flex w-full flex-col items-center px-6 pt-5 pb-6">
        <h2 className={SHEET_TITLE_CLASS}>{shownName}</h2>
        {preview?.category || rating ? (
          <p className="text-muted-foreground mt-1 flex items-center gap-1.5 text-sm">
            {preview?.category ? <span>{preview.category}</span> : null}
            {preview?.category && rating ? <span aria-hidden>·</span> : null}
            {rating ? (
              <span className="inline-flex items-center gap-1">
                <Star className="fill-fact-star text-fact-star h-3.5 w-3.5" aria-hidden />
                {rating}
                {preview?.reviewCount ? <span>({preview.reviewCount})</span> : null}
              </span>
            ) : null}
          </p>
        ) : null}
        {shownAddress ? (
          <p className="text-muted-foreground mt-0.5 line-clamp-2 max-w-[300px] text-xs">
            {shownAddress}
          </p>
        ) : null}
        <p className="text-muted-foreground mt-4 max-w-[280px] text-sm leading-relaxed">
          {refused ? verdictLine(t, addable) : t("search.generate.notOnMesita")}
        </p>
        <button
          type="button"
          onClick={() =>
            openGenerate({
              gid,
              name: shownName,
              address: shownAddress ?? null,
              priceCents,
              preview: preview ?? null,
            })
          }
          disabled={refused || preview === undefined}
          className={cn(
            PRIMARY_BUTTON_CLASS,
            "mt-5 h-auto max-w-xs py-3 disabled:pointer-events-none disabled:opacity-40",
          )}
          data-google-add-button
        >
          {`Add to Mesita · ${price}`}
        </button>
      </div>
      {modal}
    </div>
  );
}

/** Google's first photo, a fixed 16:10 slot so nothing jumps when it lands:
 *  a pulse while the read runs, the sparkles tile when there is no photo. */
function PreviewHero({
  preview,
  muted,
  short = false,
}: {
  preview: GooglePlacePreview | null | undefined;
  muted: boolean;
  /** The three-option card: a shorter 2:1 slot so the rows and the button
   *  fit a 375px phone (MESITA-5745). */
  short?: boolean;
}) {
  const t = useT();
  const photo = preview?.photoUrl;
  return (
    <div
      className={cn(
        "bg-muted relative flex w-full items-center justify-center overflow-hidden",
        short ? "aspect-[2/1]" : "aspect-[16/10]",
        preview === undefined && "animate-pulse motion-reduce:animate-none",
      )}
    >
      {photo ? (
        <>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={photo}
            alt=""
            className="absolute inset-0 h-full w-full object-cover"
            referrerPolicy="no-referrer"
          />
          {/* Google requires the photo's author next to it. */}
          {preview?.photoAuthor ? (
            <span className="type-label absolute bottom-2 left-2 max-w-[80%] truncate rounded-full bg-black/55 px-2 py-0.5 text-white">
              {t("search.generate.photoBy", { author: preview.photoAuthor })}
            </span>
          ) : null}
        </>
      ) : preview !== undefined ? (
        <GenerateTile muted={muted} />
      ) : null}
    </div>
  );
}

/** One line of what adding buys: its mark (PerkMark), its name, one fact. */
function Perk({ mark, title, line }: { mark: ReactNode; title: string; line: string }) {
  return (
    <li className="flex items-center gap-3">
      {mark}
      <span className="min-w-0">
        <span className="text-foreground block text-sm font-semibold">{title}</span>
        <span className="text-muted-foreground block text-xs">{line}</span>
      </span>
    </li>
  );
}

/** A perk's plain mark: a white glyph on an ink tile (MESITA-5265). */
function PerkMark({ Icon }: { Icon: LucideIcon }) {
  return (
    <span className="bg-foreground text-paper flex h-6 w-6 shrink-0 items-center justify-center rounded-lg">
      <Icon className="h-3.5 w-3.5" strokeWidth={2.25} aria-hidden />
    </span>
  );
}
