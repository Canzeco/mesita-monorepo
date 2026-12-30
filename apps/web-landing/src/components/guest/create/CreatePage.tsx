"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { ChevronRight, Loader2, MapPin, Search, Sparkles } from "lucide-react";
import Image from "next/image";
import { PhoneMesitaHeader } from "../BrandHeader";
import { LocalDialog } from "../home/LocalDialog";
import { openWait, useWaits } from "../add/build-wait";
import { CreateDialog } from "./CreateDialog";
import { useAddPrice } from "./useAddPrice";
import { ReferralsCard } from "./ReferralsCard";

import {
  previewToAdd,
  suggestToAdd,
  type AddPreview,
  type AddSuggestion,
} from "@/lib/api/add-place";
import { openApp } from "@/lib/anonymous";
import { placeHref } from "@/lib/place-route";
import { browserSupabase } from "@/lib/supabase/browser";
import { useT } from "@/i18n/useT";
import { usdCents } from "@/lib/platform-prices";
import { codeFromLink } from "@/lib/referral-code";
import { routeHref } from "../routes";

// THE CREATE PAGE (MESITA-6706): a photo page (MESITA-6836), the title,
// three steps and one big search field (MESITA-6941).
// MESITA-6712 (Pato: "fix this stupid ugly ass interface … only places from
// google"): no popup while searching. As the guest types, the places the map
// knows by that name (the suggest lane, places only, no addresses) list
// right under the field: a place Mesita has opens its page; a new one goes
// on to a preview of it in a modal (MESITA-6723, Pato: "show a preview of
// the place in a modal, the preview actually fetches the image"): the
// listing's photo, name, kind and address, then the two ways to
// create it, a referral code and Continue (CreateDialog, MESITA-6759). Back from Stripe, the shell's
// add/PlaceWait waits for the place.
const LOOKUP_REST_MS = 250;
// A second after the last key the deep search runs on its own (MESITA-6745,
// Pato: "call text search every second without typing … also autocomplete,
// to show more possible results"): autocomplete plus text search, one list.
const DEEP_REST_MS = 1000;
// Three steps, plain lines with no number discs (MESITA-8126, Pato
// 2026-12-29: "remove the three icons"), in place of the long line and the six "what the AI
// gathers" words (MESITA-6941, Pato 2026-12-14, the Design canvas's "Add ·
// centered": "remove photos hours location reviews prices, contact and all
// that"; "order and mention visible to everyone").
const STEPS = ["name", "build", "find"] as const;
// ONE ACCENT ON THE GUEST WEB (MESITA-7454, Pato 2026-12-18: "standarize
// colors. why wine and pink colors??? kill wine"): pink, with ink on it.
const PINK = "var(--ds-tint)";

export function CreatePage() {
  const t = useT();
  const router = useRouter();
  const [term, setTerm] = useState("");
  const [rows, setRows] = useState<AddSuggestion[]>([]);
  const [busy, setBusy] = useState(false);
  const [asked, setAsked] = useState("");
  const token = useRef("");
  // THE FIELD FOCUSES ITSELF FROM lg ONLY (MESITA-6865, Pato: "sometimes the
  // menu break"): below lg a focused field reads as an open keyboard
  // (use-keyboard-open.ts), which opened the keyboard on arrival.
  const field = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (window.matchMedia("(min-width: 64rem)").matches) field.current?.focus();
  }, []);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const deepTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const seq = useRef(0);
  const [chosen, setChosen] = useState<AddSuggestion | null>(null);
  const { price: pricing, ask: askPrice } = useAddPrice(true);
  const [preview, setPreview] = useState<AddPreview | null | undefined>(
    undefined,
  );
  // MESITA-6759: the code a referral link brought, /add?code=… or kept from /r/<CODE> (MESITA-6809).
  const [linkCode, setLinkCode] = useState("");
  const wanted = useRef("");
  // The list was read before the add, so it asks the waits too (MESITA-8149,
  // Pato: "update background too"): a place added in this tab is On Mesita,
  // and one on its way opens its wait and is never sold twice.
  const { waits, added } = useWaits();
  const pageOf = (row: AddSuggestion) =>
    row.mesita
      ? placeHref(row.mesita.slug || row.mesita.id)
      : (added[row.placeId] ?? null);
  const waitFor = (row: AddSuggestion) =>
    waits.find((w) => w.googlePlaceId === row.placeId && w.state !== "failed");

  // /referrals was a permanent redirect to /add?referrals for a day
  // (MESITA-6900), which a browser may still hold: go on to the page.
  useEffect(() => {
    if (new URLSearchParams(window.location.search).has("referrals"))
      router.replace(routeHref("referrals"));
  }, [router]);

  useEffect(() => {
    token.current = crypto.randomUUID();
    return () => {
      if (timer.current) clearTimeout(timer.current);
      if (deepTimer.current) clearTimeout(deepTimer.current);
    };
  }, []);

  const look = (value: string) => {
    setTerm(value);
    setChosen(null);
    if (timer.current) clearTimeout(timer.current);
    if (deepTimer.current) clearTimeout(deepTimer.current);
    const n = ++seq.current;
    const q = value.trim();
    if (q.length < 2) {
      setRows([]);
      setBusy(false);
      setAsked("");
      return;
    }
    setBusy(true);
    timer.current = setTimeout(() => {
      void suggestToAdd(browserSupabase(), q, token.current, null)
        .catch(() => [])
        .then((found) => {
          if (n !== seq.current) return;
          setRows(found);
          setBusy(false);
          setAsked(q);
        });
    }, LOOKUP_REST_MS);
    deepTimer.current = setTimeout(() => {
      void suggestToAdd(browserSupabase(), q, token.current, null, "deep")
        .catch(() => null)
        .then((found) => {
          // Keep the fast list when the deep one fails or finds less.
          if (n !== seq.current || !found) return;
          setRows((now) => (found.length >= now.length ? found : now));
          setBusy(false);
          setAsked(q);
        });
    }, DEEP_REST_MS);
  };

  const pick = async (row: AddSuggestion) => {
    const page = pageOf(row);
    if (page) {
      router.push(page);
      return;
    }
    const wait = waitFor(row);
    if (wait) {
      openWait(wait.key);
      return;
    }
    setLinkCode(codeFromLink());
    setChosen(row);
    setPreview(undefined);
    wanted.current = row.placeId;
    void previewToAdd(browserSupabase(), row.placeId).then((p) => {
      if (wanted.current === row.placeId) setPreview(p);
    });
    const price = await askPrice();
    // Charging off: the free add needs the guest's account, in the app.
    if (price && !price.paid) {
      setChosen(null);
      openApp();
    }
  };

  const showList = term.trim().length >= 2;
  return (
    <main
      className="guest-web bg-ds-paper relative isolate flex min-h-dvh w-full flex-col overflow-hidden md:justify-center lg:min-h-[calc(100dvh-4rem)]"
      data-create-page
    >
      {/* The photo page (MESITA-6836, Pato 2026-12-13: "make a better design
          for this. responsive too"): Create looks like Consumers, Businesses
          and Referrals. A street of small restaurants, cafés and bars at
          dusk (a generated picture) fills the window UNDER A WHITE VEIL
          (MESITA-7450, Pato 2026-12-18: "clearer and more minimalistic,
          maybe a lighter background … more white/transparent on top"):
          nearly solid white at the top, clearing toward the foot, where the
          street shows. The words are ink, not white. */}
      <Image
        src="/guest/create.webp"
        alt=""
        fill
        priority
        sizes="100vw"
        className="-z-20 object-cover object-[22%_80%] md:object-[50%_85%]"
      />
      <div
        aria-hidden
        className="absolute inset-0 -z-10 bg-[linear-gradient(to_bottom,rgba(255,255,255,0.97),rgba(255,255,255,0.93)_55%,rgba(255,255,255,0.6)_80%,rgba(255,255,255,0.15))]"
      />
      {/* The phone's Mesita header, as on Discover (MESITA-6847, Pato
          2026-12-13: "same for create"), laid over the photo's top. */}
      <PhoneMesitaHeader className="absolute inset-x-0 top-0" />
      {/* From md one rhythm (MESITA-6943, Pato: "this spacing doesn't look
          great"): pill → title 32px, title → steps 28px, steps → field 36px. */}
      {/* Ink on the veil (MESITA-7450; the words were white on the dark
          photo, MESITA-6838). From md the words, the steps
          and the bar sit centred on the photo (MESITA-6841, Pato 2026-12-13: "keep the bar centered"). */}
      <div className="text-ds-ink flex flex-1 flex-col px-5 pt-[70px] pb-6 md:flex-none md:items-center md:gap-8 md:p-10 md:pt-24 md:text-center lg:p-14">
        {/* Referrals on top (MESITA-6888): at the photo's top on a phone,
            centred above the title from md. */}
        <div className="flex w-full justify-center">
          <ReferralsCard />
        </div>
        {/* On a phone the title, the steps and the field sit as one block in
            the photo's middle (MESITA-6941, Pato: "vertically centered … it's
            better"), a little above true centre to balance the pill: the
            spacer under it is the pill's height taller than the one above. */}
        <div aria-hidden className="flex-1 md:hidden" />
        <div className="flex w-full max-w-[820px] min-w-0 flex-col gap-4 md:items-center md:gap-8">
          <h1 className="text-[44px] leading-[0.98] font-extrabold tracking-[-0.045em] text-balance md:text-[56px] md:leading-none md:tracking-[-0.04em] lg:text-[56px] xl:text-[56px]">
            {t("guest.create.title")}
          </h1>
          <ol className="flex flex-col gap-3">
            {STEPS.map((k) => (
              <li
                key={k}
                className="text-ds-ink text-[17px] leading-6 font-semibold tracking-[-0.01em] lg:text-xl"
              >
                {t(`guest.create.steps.${k}`)}
              </li>
            ))}
          </ol>
          {/* One white pill at every width (MESITA-6941): the field and Add
              no longer stack on a phone. */}
          <form
            className="bg-ds-paper text-ds-ink shadow-ds-card mt-2 flex w-full items-center gap-2 rounded-full border border-black/15 p-2 pl-5 md:mt-2 md:p-2 md:pl-6"
            onSubmit={(e) => {
              e.preventDefault();
              if (rows[0]) void pick(rows[0]);
            }}
            data-create-search
          >
            <div className="flex min-w-0 flex-1 items-center gap-3">
              <Search
                className="text-ds-muted hidden h-6 w-6 shrink-0 md:block"
                strokeWidth={2}
                aria-hidden
              />
              <input
                type="text"
                enterKeyHint="search"
                value={term}
                onChange={(e) => look(e.target.value)}
                placeholder={t("guest.create.placeholder")}
                aria-label={t("guest.create.placeholder")}
                autoComplete="off"
                ref={field}
                className="placeholder:text-ds-muted h-11 min-w-0 flex-1 bg-transparent text-base text-ellipsis outline-none md:h-14 md:text-xl"
              />
            </div>
            <button
              type="submit"
              disabled={rows.length === 0}
              className="text-ds-ink inline-flex h-11 shrink-0 items-center justify-center gap-2 rounded-full px-4 text-[15px] font-bold transition hover:opacity-90 active:scale-[0.98] md:h-14 md:text-[17px]/[22px]"
              style={{ background: PINK }}
            >
              <Sparkles
                className="h-4 w-4 md:h-5 md:w-5"
                strokeWidth={2.2}
                aria-hidden
              />
              {t("guest.create.go")}
            </button>
          </form>
          {/* THE PRICE (MESITA-8168): the server's, right under the field, in
              sight while someone types. Its height is held while the read is
              out; it stays empty when the read fails or adding is free. */}
          <p className="text-ds-ink -mt-1 min-h-6 w-full pl-5 text-[17px] leading-6 md:-mt-4 md:pl-0">
            {pricing?.paid ? (
              <>
                <strong className="font-bold">
                  {t("guest.create.price.once", {
                    price: usdCents(pricing.priceCents),
                  })}
                </strong>{" "}
                {t("guest.create.price.line")}
              </>
            ) : null}
          </p>
          {showList ? (
            <div
              className="rounded-ds-xl bg-ds-paper text-ds-ink shadow-ds-card w-full overflow-hidden border border-black/15 text-left"
              data-create-results
            >
              {busy && rows.length === 0 ? (
                <p className="text-ds-muted flex items-center gap-2 px-6 py-5 text-[15px]">
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
                  {t("guest.create.results.searching")}
                </p>
              ) : rows.length === 0 && asked ? (
                <p className="text-ds-muted px-6 py-5 text-[15px]">
                  {t("guest.create.results.none")}
                </p>
              ) : (
                <ul
                  role="list"
                  className="max-h-[50dvh] divide-y divide-[#f0f0f0] overflow-y-auto"
                >
                  {rows.map((row) => (
                    <li key={row.placeId}>
                      <button
                        type="button"
                        onClick={() => void pick(row)}
                        className="hover:bg-ds-fill focus-visible:bg-ds-fill flex w-full items-center gap-4 px-5 py-4 text-left transition outline-none"
                      >
                        <span
                          aria-hidden
                          className="rounded-ds-md bg-ds-fill flex size-11 shrink-0 items-center justify-center"
                        >
                          <MapPin
                            className="text-ds-ink h-5 w-5"
                            strokeWidth={2}
                          />
                        </span>
                        <span className="flex min-w-0 flex-1 flex-col">
                          <span className="truncate text-[17px] font-bold">
                            {row.mainText}
                          </span>
                          {row.secondaryText ? (
                            <span className="text-ds-muted truncate text-[15px]/5">
                              {row.secondaryText}
                            </span>
                          ) : null}
                        </span>
                        {pageOf(row) ? (
                          <span className="bg-ds-status-green text-ds-status-green-ink inline-flex shrink-0 items-center gap-1 rounded-full px-3 py-2 text-[13px] font-bold">
                            {t("guest.create.results.onMesita")}
                            <ChevronRight className="h-4 w-4" aria-hidden />
                          </span>
                        ) : waitFor(row) ? (
                          <span className="bg-ds-fill text-ds-ink inline-flex shrink-0 items-center gap-2 rounded-full px-3 py-2 text-[13px] font-bold">
                            <Loader2
                              className="h-3.5 w-3.5 animate-spin motion-reduce:animate-none"
                              aria-hidden
                            />
                            {t("guest.create.results.adding")}
                          </span>
                        ) : (
                          <span
                            className="text-ds-ink inline-flex shrink-0 items-center gap-2 rounded-full px-4 py-2 text-[13px] font-bold"
                            style={{ background: PINK }}
                          >
                            <Sparkles
                              className="h-3.5 w-3.5"
                              strokeWidth={2.2}
                              aria-hidden
                            />
                            {t("guest.create.results.add")}
                          </span>
                        )}
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          ) : null}
        </div>
        <div aria-hidden className="flex-1 md:hidden" />
        <div aria-hidden className="h-11 shrink-0 md:hidden" />
      </div>
      <LocalDialog
        open={chosen !== null}
        onClose={() => setChosen(null)}
        ariaLabel={chosen?.mainText ?? ""}
        fit
        wide
      >
        {chosen ? (
          <CreateDialog
            key={chosen.placeId}
            place={chosen}
            preview={preview}
            pricing={pricing}
            firstCode={linkCode}
            onClose={() => setChosen(null)}
            onOpenPlace={(href) => router.push(href)}
          />
        ) : null}
      </LocalDialog>
    </main>
  );
}
