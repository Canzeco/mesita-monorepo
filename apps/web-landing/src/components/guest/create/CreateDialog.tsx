"use client";

import { useEffect, useRef, useState } from "react";
import {
  Check,
  FlaskConical,
  Loader2,
  MapPin,
  Sparkles,
  X,
} from "lucide-react";

import { BuilderRobot } from "@/components/guest/add/BuilderRobot";
import {
  CodeField,
  useReferralCode,
} from "@/components/guest/create/CodeField";
import {
  freeTestAdd,
  startAdd,
  type AddPreview,
  type AddPricing,
  type AddSuggestion,
} from "@/lib/api/add-place";
import { openApp } from "@/lib/anonymous";
import { placeHref } from "@/lib/place-route";
import { usdCents } from "@/lib/platform-prices";
import { browserSupabase } from "@/lib/supabase/browser";
import { useLocale, useT } from "@/i18n/useT";
import { inMexico, pesosAbout } from "@/lib/pesos";
import { cn } from "@/lib/utils";
import { PRIMARY_INK, PRIMARY_PINK } from "../modal/parts";

/** The free test (MESITA-8121, temporary): how often the box looks for the
 *  place, how long it waits for its page, and how many empty looks after a
 *  broken call mean it was never made. */
const TEST_POLL_MS = 3000;
const TEST_WAIT_MS = 5 * 60 * 1000;
const TEST_EMPTY_LOOKS = 10;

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
  const language = useLocale().startsWith("es") ? "es" : "en";
  const [paying, setPaying] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const code = useReferralCode(pricing ?? null, firstCode);

  const listCents = pricing?.priceCents ?? null;
  const charge = code.charge;
  const pricePending = pricing === undefined;

  // PESOS OR DOLLARS (MESITA-7534, Pato: "Build A", then "price is always
  // 20usd, whatever the conversion for pesos is"): the charge is always US$;
  // Stripe's own page offers pesos to a payer in Mexico, at its rate. So only
  // a visitor in Mexico gets the switch, Dollars first and selected (Pato,
  // MESITA-7541: "dollars first"), and the peso amount is said as about.
  const rate = pricing?.pesosPerUsd ?? null;
  const [mexico] = useState(inMexico);
  const canSwitch = rate !== null && mexico;
  const [wantsPesos, setWantsPesos] = useState(false);
  const pesos = canSwitch && wantsPesos;
  const show = (cents: number) =>
    pesos ? `MX$${pesosAbout(cents, rate)}` : usdCents(cents);
  const saved =
    listCents !== null && pesos
      ? `≈ MX$${pesosAbout(listCents, rate) - pesosAbout(charge(listCents), rate)}`
      : undefined;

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
      language,
    });
    if (answer.kind === "checkout") {
      window.location.assign(answer.url);
      return;
    }
    setPaying(false);
    if (answer.kind === "free") {
      onClose();
      openApp();
    } else if (answer.kind === "exists" && answer.building)
      setError(t("guest.addPlace.buildingSlow"));
    else if (answer.kind === "exists")
      onOpenPlace(placeHref(answer.slug || answer.id));
    else if (answer.kind === "code") code.reject(answer.message);
    else setError(answer.error ?? t("guest.addPlace.failed"));
  };

  // THE FREE TEST (MESITA-8121, temporary): add the place with no payment.
  // The server decides; once it takes the add, the box waits for the page.
  const [test, setTest] = useState<
    "idle" | "asking" | "building" | "unsure" | "slow"
  >("idle");
  const open = useRef<(href: string) => void>(() => {});
  useEffect(() => {
    open.current = (href) => {
      onClose();
      onOpenPlace(href);
    };
  });

  // Closed while the server answers: nothing opens on its own.
  const here = useRef(true);
  useEffect(() => {
    here.current = true;
    return () => {
      here.current = false;
    };
  }, []);

  const addFree = async () => {
    setTest("asking");
    setError(null);
    const answer = await freeTestAdd(browserSupabase(), place.placeId);
    if (!here.current) return;
    if (answer.kind === "place" && !answer.building) {
      open.current(placeHref(answer.slug || answer.id));
    } else if (answer.kind === "place") setTest("building");
    else if (answer.kind === "unsure") setTest("unsure");
    else {
      setTest("idle");
      setError(
        (answer.kind === "refused" ? answer.message?.[language] : null) ??
          t("guest.addPlace.failed"),
      );
    }
  };

  const waiting = test === "building" || test === "unsure";
  const failedText = t("guest.addPlace.failed");
  useEffect(() => {
    if (!waiting) return;
    let gone = false;
    let timer: ReturnType<typeof setTimeout>;
    let made = test === "building";
    let empty = 0;
    const until = Date.now() + TEST_WAIT_MS;
    const look = async () => {
      const answer = await freeTestAdd(browserSupabase(), place.placeId, true);
      if (gone) return;
      if (answer.kind === "place") {
        made = true;
        if (!answer.building) {
          open.current(placeHref(answer.slug || answer.id));
          return;
        }
      } else if (!made && ++empty >= TEST_EMPTY_LOOKS) {
        setTest("idle");
        setError(failedText);
        return;
      }
      if (Date.now() >= until) setTest("slow");
      else timer = setTimeout(() => void look(), TEST_POLL_MS);
    };
    timer = setTimeout(() => void look(), TEST_POLL_MS);
    return () => {
      gone = true;
      clearTimeout(timer);
    };
  }, [waiting, test, place.placeId, failedText]);

  const name = preview?.name || place.mainText;
  const where = [preview?.category, preview?.address || place.secondaryText]
    .filter(Boolean)
    .join(" · ");

  // DESIGN B (MESITA-7463, Pato: "better design for this box", "consider
  // mobile narrow design too", "Build B"): the place leads. Its photo fills
  // the top of the box with the name over it, on a dark fade so white words
  // read on any picture; with no photo the band is plum. Then the price on
  // one line, four short lines with pink checks, the button. One layout at
  // every width: the phone's sheet is the same box, a little shorter.
  return (
    <div
      className="bg-ds-paper text-ds-ink flex min-h-0 flex-col overflow-y-auto text-left"
      data-create-preview
    >
      <div className="bg-ds-ink relative h-[190px] shrink-0 overflow-hidden md:h-[220px]">
        {preview?.photoUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={preview.photoUrl}
            alt=""
            className="absolute inset-0 h-full w-full object-cover"
          />
        ) : (
          <span className="text-ds-on-dark/50 absolute inset-0 flex items-center justify-center pb-10">
            {preview === undefined ? (
              <Loader2 className="h-6 w-6 animate-spin" aria-hidden />
            ) : (
              <MapPin className="h-7 w-7" aria-hidden />
            )}
          </span>
        )}
        <div
          className="from-ds-ink/0 to-ds-ink/85 absolute inset-0 bg-gradient-to-b from-30%"
          aria-hidden
        />
        <div className="absolute inset-x-5 bottom-4 flex flex-col gap-1 md:inset-x-6 md:bottom-[18px]">
          <h2 className="text-ds-on-dark text-[22px] leading-[1.1] font-bold tracking-[-0.025em] md:text-[28px]">
            {name}
          </h2>
          {where ? (
            <p className="text-ds-on-dark-muted truncate text-[13px] md:text-[15px]/5">
              {where}
            </p>
          ) : null}
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label={t("guest.addPlace.close")}
          className="bg-ds-paper text-ds-ink hover:bg-ds-fill focus-visible:ring-ds-ink absolute top-3 right-3 flex size-11 items-center justify-center rounded-full transition outline-none focus-visible:ring-2"
        >
          <X className="size-5" strokeWidth={2.2} aria-hidden />
        </button>
      </div>

      {waiting || test === "slow" ? (
        <p
          role="status"
          className="text-ds-muted flex flex-col gap-4 p-5 pb-6 text-center text-[15px] leading-[1.35] md:p-6"
          data-create-free-test-wait
        >
          {waiting ? <BuilderRobot /> : null}
          {t(
            waiting ? "guest.addPlace.building" : "guest.addPlace.buildingSlow",
          )}
        </p>
      ) : (
        <div className="flex flex-col gap-4 p-5 pb-6 md:gap-5 md:p-6">
          {listCents !== null || pricePending ? (
            <div className="flex flex-col gap-4 md:gap-5" data-create-price>
              <div className="flex flex-col gap-1">
                <div className="flex items-center justify-between gap-3">
                  <span className="flex min-w-0 flex-wrap items-baseline gap-x-3">
                    {listCents === null ? (
                      <span
                        className="rounded-ds-sm bg-ds-fill animate-pulse text-[34px] leading-[1.1] font-bold tracking-[-0.035em] text-transparent select-none motion-reduce:animate-none md:text-[44px]"
                        aria-hidden
                      >
                        {usdCents(2000)}
                      </span>
                    ) : (
                      <span className="text-[34px] leading-[1.1] font-bold tracking-[-0.035em] whitespace-nowrap md:text-[44px]">
                        {show(charge(listCents))}
                      </span>
                    )}
                    {listCents !== null && charge(listCents) !== listCents ? (
                      <s className="text-ds-muted text-[17px] font-semibold">
                        {show(listCents)}
                      </s>
                    ) : null}
                  </span>
                  {canSwitch ? (
                    <div
                      role="group"
                      aria-label={t("guest.create.currency.label")}
                      className="bg-ds-fill flex h-11 shrink-0 items-center rounded-full px-1"
                      data-create-currency
                    >
                      {([false, true] as const).map((mx) => (
                        <button
                          key={String(mx)}
                          type="button"
                          aria-pressed={pesos === mx}
                          onClick={() => setWantsPesos(mx)}
                          className="group flex h-11 items-center outline-none"
                        >
                          <span
                            className={cn(
                              "group-focus-visible:ring-ds-ink flex h-9 items-center rounded-full px-3 text-[15px]/5 font-semibold transition-colors group-focus-visible:ring-2 md:px-4",
                              pesos === mx
                                ? "bg-ds-ink text-ds-on-dark"
                                : "text-ds-muted",
                            )}
                          >
                            {t(
                              mx
                                ? "guest.create.currency.pesos"
                                : "guest.create.currency.dollars",
                            )}
                          </span>
                        </button>
                      ))}
                    </div>
                  ) : null}
                </div>
                <span className="text-ds-muted text-[15px]/5 text-balance">
                  {pesos ? `${t("guest.create.currency.today")} · ` : ""}
                  {t("guest.create.choice.once")}
                </span>
              </div>
              <ul className="flex flex-col gap-3 text-balance md:gap-3">
                {["built", "facts", "map", "reserve", "claim"].map((k) => (
                  <li
                    key={k}
                    className="text-ds-muted flex gap-3 text-[15px] leading-[1.35] md:text-[15px]"
                  >
                    <Check
                      className="text-ds-tint mt-px size-[18px] shrink-0"
                      strokeWidth={2.6}
                      aria-hidden
                    />
                    <span>{t(`guest.create.choice.createGets.${k}`)}</span>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}

          {code.on ? (
            <CodeField code={code} listCents={listCents} saved={saved} />
          ) : null}

          <div className="flex flex-col gap-3">
            {error ? (
              <p
                role="alert"
                className="text-ds-danger text-[15px] font-semibold"
              >
                {error}
              </p>
            ) : null}
            <button
              type="button"
              disabled={
                paying || pricePending || code.checking || test === "asking"
              }
              onClick={() => void pay()}
              className={PRIMARY_INK}
              data-create-pay
            >
              {paying || pricePending ? (
                <Loader2 className="h-5 w-5 animate-spin" aria-hidden />
              ) : (
                <Sparkles className="h-5 w-5" strokeWidth={2.2} aria-hidden />
              )}
              {listCents !== null
                ? t("guest.addPlace.pay", {
                    price: `${pesos ? "≈\u00a0" : ""}${show(charge(listCents))}`,
                  })
                : t("guest.addPlace.payNoPrice")}
            </button>
            <p className="text-ds-muted text-center text-[13px] leading-[1.45] text-balance">
              {pesos && listCents !== null
                ? t("guest.create.currency.foot", {
                    price: usdCents(charge(listCents)),
                  })
                : t("guest.addPlace.stripe")}
            </p>
            {pricing?.paid && pricing.freeTest ? (
              <button
                type="button"
                disabled={paying || code.checking || test === "asking"}
                onClick={() => void addFree()}
                className={PRIMARY_PINK}
                data-create-free-test
              >
                {test === "asking" ? (
                  <Loader2 className="h-5 w-5 animate-spin" aria-hidden />
                ) : (
                  <FlaskConical
                    className="h-5 w-5"
                    strokeWidth={2.2}
                    aria-hidden
                  />
                )}
                {t("guest.addPlace.freeTest")}
              </button>
            ) : null}
          </div>
        </div>
      )}
    </div>
  );
}
