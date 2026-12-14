"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Check, ChevronRight, Loader2, MapPin, Search, Sparkles } from "lucide-react";
import Image from "next/image";
import { PhoneMesitaHeader } from "../BrandHeader";
import { cn } from "@/lib/utils";
import { LocalDialog } from "../home/LocalDialog";
import { CreateDialog } from "./CreateDialog";
import { ReferralsCard } from "./ReferralsCard";

import {
  addPricing,
  previewToAdd,
  suggestToAdd,
  type AddPreview,
  type AddPricing,
  type AddSuggestion,
} from "@/lib/api/add-place";
import { openApp } from "@/lib/anonymous";
import { placeHref } from "@/lib/place-route";
import { browserSupabase } from "@/lib/supabase/browser";
import { useT } from "@/i18n/useT";
import { codeFromLink } from "@/lib/referral-code";

// THE CREATE PAGE (MESITA-6706): a photo page since MESITA-6836, the title,
// one line, one big search field, what the AI gathers under it (MESITA-6711).
// MESITA-6712 (Pato: "fix this stupid ugly ass interface … only places from
// google"): no popup while searching. As the guest types, the places the map
// knows by that name (the suggest lane, places only, no addresses) list
// right under the field: a place Mesita has opens its page; a new one goes
// on to a preview of it in a modal (MESITA-6723, Pato: "show a preview of
// the place in a modal, the preview actually fetches the image"): the
// listing's photo, name, kind and address, then the two ways to
// create it, a referral code and Continue (CreateDialog, MESITA-6759). Back from Stripe, the shell's
// AddPlaceDialog waits for the place and opens it. Under it, three reasons (Pato: "write great
// uvps … built by ai, instantly seen by everyone on Mesita").
const LOOKUP_REST_MS = 250;
// A second after the last key the deep search runs on its own (MESITA-6745,
// Pato: "call text search every second without typing … also autocomplete,
// to show more possible results"): autocomplete plus text search, one list.
const DEEP_REST_MS = 1000;
const GATHERS = [
  "photos",
  "hours",
  "location",
  "reviews",
  "prices",
  "contact",
] as const;
const STEPS = ["ai", "seen", "claim"] as const;
const WINE = "#940543";

export function CreatePage() {
  const t = useT();
  const router = useRouter();
  const [term, setTerm] = useState("");
  const [rows, setRows] = useState<AddSuggestion[]>([]);
  const [busy, setBusy] = useState(false);
  const [asked, setAsked] = useState("");
  const token = useRef("");
  // THE FIELD FOCUSES ITSELF FROM md ONLY (MESITA-6865, Pato: "sometimes the
  // menu break"): on a phone a focused field reads as an open keyboard
  // (use-keyboard-open.ts), which hid the bottom bar on arrival.
  const field = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (window.matchMedia("(min-width: 48rem)").matches) field.current?.focus();
  }, []);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const deepTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const seq = useRef(0);
  const [chosen, setChosen] = useState<AddSuggestion | null>(null);
  const [pricing, setPricing] = useState<AddPricing | null>(null);
  const [preview, setPreview] = useState<AddPreview | null | undefined>(
    undefined,
  );
  // MESITA-6759: the code a referral link brought, /create?code=… or kept from /r/<CODE> (MESITA-6809).
  const [linkCode, setLinkCode] = useState("");
  const wanted = useRef("");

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
    if (row.mesita) {
      router.push(placeHref(row.mesita.slug || row.mesita.id));
      return;
    }
    setLinkCode(codeFromLink());
    setChosen(row);
    setPreview(undefined);
    wanted.current = row.placeId;
    void previewToAdd(browserSupabase(), row.placeId).then((p) => {
      if (wanted.current === row.placeId) setPreview(p);
    });
    const price = pricing ?? (await addPricing(browserSupabase()));
    setPricing(price);
    // Charging off: the free add needs the guest's account, in the app.
    if (price && !price.paid) {
      setChosen(null);
      openApp();
    }
  };

  const showList = term.trim().length >= 2;
  return (
    <main
      className="guest-web relative isolate flex min-h-[calc(100dvh-4.5rem-env(safe-area-inset-bottom))] w-full flex-col justify-end overflow-hidden bg-[#141414] md:min-h-[calc(100dvh-72px)] md:justify-center"
      data-create-page
    >
      {/* The photo page (MESITA-6836, Pato 2026-12-13: "make a better design
          for this. responsive too"): Create looks like Consumers, Businesses
          and Referrals. A street of small restaurants, cafés and bars at
          dusk (a generated picture) fills the window and falls to black at
          the foot, where the words and the field sit in white. */}
      <Image
        src="/guest/create.webp"
        alt=""
        fill
        priority
        sizes="100vw"
        className="-z-20 object-cover object-[22%_50%] md:object-[50%_40%]"
      />
      <div
        aria-hidden
        className="absolute inset-0 -z-10 bg-[linear-gradient(to_top,rgba(0,0,0,0.92),rgba(0,0,0,0.78)_32%,rgba(0,0,0,0.2)_62%,rgba(0,0,0,0)_76%)] md:bg-[radial-gradient(ellipse_at_center,rgba(0,0,0,0.72),rgba(0,0,0,0.42)_70%)]"
      />
      {/* The phone's Mesita header, as on Discover (MESITA-6847, Pato
          2026-12-13: "same for create"), laid over the photo's top. */}
      <PhoneMesitaHeader className="absolute inset-x-0 top-0" />
      {/* White lives here, not on <main>: .guest-web sets ink on its own
          element and wins there (MESITA-6838). From md the words, the bar
          and the chips sit centred on the photo, the steps one row under
          them (MESITA-6841, Pato 2026-12-13: "keep the bar centered"). */}
      <div className="flex flex-1 flex-col gap-10 px-3.5 pt-[70px] pb-6 text-white md:flex-none md:items-center md:p-10 md:text-center lg:gap-12 lg:p-14">
        {/* Referrals on top (MESITA-6888): at the photo's top on a phone
            (mb-auto pushes the rest to the foot), centred above the title
            from md. */}
        <div className="mb-auto flex w-full justify-center md:mb-0">
          <ReferralsCard />
        </div>
        <div className="flex w-full max-w-[820px] min-w-0 flex-col gap-3 md:items-center md:gap-5">
          <h1 className="text-[44px] leading-[0.98] font-extrabold tracking-[-0.045em] text-balance md:text-[52px] md:leading-none md:tracking-[-0.04em] lg:text-[72px] xl:text-[80px]">
            {t("guest.create.title")}
          </h1>
          <p className="max-w-[640px] text-[17px] leading-[1.45] text-pretty text-white/80 md:text-lg md:leading-[1.4] md:text-white lg:text-[22px]">
            {t("guest.create.lede")}
          </p>
          <form
            className="mt-2 flex w-full flex-col gap-2.5 text-[#141414] md:mt-1 md:flex-row md:items-center md:gap-2 md:rounded-full md:bg-white md:p-2 md:pl-6"
            onSubmit={(e) => {
              e.preventDefault();
              if (rows[0]) void pick(rows[0]);
            }}
            data-create-search
          >
            <div className="flex h-14 min-w-0 flex-1 items-center gap-3 rounded-full bg-white px-5 md:h-auto md:bg-transparent md:px-0">
              <Search
                className="h-6 w-6 shrink-0 text-[#5d5d5d]"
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
                className="h-14 min-w-0 flex-1 bg-transparent text-[17px] outline-none placeholder:text-[#8a8a8a] md:text-xl"
              />
            </div>
            <button
              type="submit"
              disabled={rows.length === 0}
              className="inline-flex h-13 shrink-0 items-center justify-center gap-2 rounded-full px-7 text-base font-bold text-white transition hover:opacity-90 active:scale-[0.98] disabled:opacity-60 md:h-14 md:text-lg"
              style={{ background: WINE }}
            >
              <Sparkles className="h-5 w-5" strokeWidth={2.2} aria-hidden />
              {t("guest.create.go")}
            </button>
          </form>
          {showList ? (
            <div
              className="w-full overflow-hidden rounded-[20px] bg-white text-left text-[#141414] shadow-[0_8px_30px_rgba(0,0,0,0.3)]"
              data-create-results
            >
              {busy && rows.length === 0 ? (
                <p className="flex items-center gap-2 px-6 py-5 text-[15px] text-[#5d5d5d]">
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
                  {t("guest.create.results.searching")}
                </p>
              ) : rows.length === 0 && asked ? (
                <p className="px-6 py-5 text-[15px] text-[#5d5d5d]">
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
                        className="flex w-full items-center gap-4 px-5 py-4 text-left transition outline-none hover:bg-[#f7f7f7] focus-visible:bg-[#f7f7f7]"
                      >
                        <span
                          aria-hidden
                          className="flex size-11 shrink-0 items-center justify-center rounded-[12px] bg-[#f3f3f3]"
                        >
                          <MapPin
                            className="h-5 w-5 text-[#141414]"
                            strokeWidth={2}
                          />
                        </span>
                        <span className="flex min-w-0 flex-1 flex-col">
                          <span className="truncate text-[17px] font-bold">
                            {row.mainText}
                          </span>
                          {row.secondaryText ? (
                            <span className="truncate text-sm text-[#5d5d5d]">
                              {row.secondaryText}
                            </span>
                          ) : null}
                        </span>
                        {row.mesita ? (
                          <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-[#e6f9ef] px-3 py-1.5 text-[13px] font-bold text-[#0f8a4b]">
                            {t("guest.create.results.onMesita")}
                            <ChevronRight className="h-4 w-4" aria-hidden />
                          </span>
                        ) : (
                          <span
                            className="inline-flex shrink-0 items-center gap-1.5 rounded-full px-4 py-2 text-[13px] font-bold text-white"
                            style={{ background: WINE }}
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
          ) : (
            <ul
              className="flex flex-wrap gap-x-4 gap-y-1.5 md:justify-center"
              aria-label={t("guest.create.gathersLabel")}
            >
              {GATHERS.map((k) => (
                <li
                  key={k}
                  className="inline-flex items-center gap-1.5 text-[13px] font-semibold text-white/90 md:text-sm"
                >
                  {/* Words, not buttons (MESITA-6864, Pato: "looks like
                      buttons"): a small check, no border or fill. */}
                  <Check aria-hidden className="size-3.5 shrink-0" strokeWidth={3} />
                  {t(`guest.create.gathers.${k}`)}
                </li>
              ))}
            </ul>
          )}
        </div>
        {/* From lg the three steps are one row under the bar. */}
        <ol
          className="hidden w-full max-w-[960px] grid-cols-3 rounded-[16px] border border-white/20 bg-black/45 text-left backdrop-blur-md lg:grid"
          data-create-uvps
        >
          {STEPS.map((key, i) => (
            <li
              key={key}
              className={cn(
                "flex gap-3.5 px-6 py-5",
                i > 0 && "border-l border-white/15",
              )}
            >
              <span className="w-6 shrink-0 text-[13px] font-bold text-[#ff9ecb]">
                0{i + 1}
              </span>
              <span className="flex flex-col gap-0.5">
                <span className="text-[15px] font-bold">
                  {t(`guest.create.uvps.${key}.name`)}
                </span>
                <span className="text-sm leading-5 text-white/75">
                  {t(`guest.create.uvps.${key}.line`)}
                </span>
              </span>
            </li>
          ))}
        </ol>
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
