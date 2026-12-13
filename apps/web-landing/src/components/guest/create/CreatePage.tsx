"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { BadgeCheck, ChevronRight, Globe2, Loader2, MapPin, Search, Sparkles } from "lucide-react";
import { LocalDialog } from "../home/LocalDialog";
import { CreateDialog } from "./CreateDialog";

import { addPricing, previewToAdd, suggestToAdd, type AddPreview, type AddPricing, type AddSuggestion } from "@/lib/api/add-place";
import { openApp } from "@/lib/anonymous";
import { placeHref } from "@/lib/place-route";
import { browserSupabase } from "@/lib/supabase/browser";
import { useT } from "@/i18n/useT";
import { codeFromLink } from "@/lib/referral-code";

// THE CREATE PAGE (MESITA-6706): a "Built by AI" pill, "Add a place", one
// line, one big search field, what the AI gathers under it (MESITA-6711).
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
const GATHERS = ["photos", "hours", "location", "reviews", "prices", "contact"] as const;
const UVPS = [
  { key: "ai", Icon: Sparkles, bg: "#f3f0ff", fg: "#5b3fd6" },
  { key: "seen", Icon: Globe2, bg: "#e8f0ff", fg: "#2f5fb3" },
  { key: "claim", Icon: BadgeCheck, bg: "#e6f9ef", fg: "#0f8a4b" },
] as const;

// The page is a faint Mesita pink, its tiles white (MESITA-6745, Pato:
// "pure white looks too dead, just a bit").
export function CreatePage() {
  const t = useT();
  const router = useRouter();
  const [term, setTerm] = useState("");
  const [rows, setRows] = useState<AddSuggestion[]>([]);
  const [busy, setBusy] = useState(false);
  const [asked, setAsked] = useState("");
  const token = useRef("");
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const deepTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const seq = useRef(0);
  const [chosen, setChosen] = useState<AddSuggestion | null>(null);
  const [pricing, setPricing] = useState<AddPricing | null>(null);
  const [preview, setPreview] = useState<AddPreview | null | undefined>(undefined);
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
    <main className="guest-web flex min-h-dvh w-full flex-col items-center bg-[#fdf5f8] px-5 pt-[14vh] pb-16 text-[#141414]">
      <div className="flex w-full max-w-[760px] flex-col items-center text-center">
        <span className="mb-6 inline-flex h-9 items-center gap-2 rounded-full bg-[#f3f0ff] px-4 text-sm font-bold text-[#5b3fd6]">
          <Sparkles className="h-4 w-4" strokeWidth={2.2} aria-hidden />
          {t("guest.create.aiPill")}
        </span>
        <h1 className="text-[40px] leading-none font-extrabold tracking-[-0.04em] md:text-[56px]">
          {t("guest.create.title")}
        </h1>
        <p className="mt-5 max-w-[540px] text-lg leading-[1.45] text-[#5d5d5d]">{t("guest.create.lede")}</p>
        <form
          className="mt-10 flex w-full items-center gap-2 rounded-full border border-[#e5e5e5] bg-white p-2 pl-6 shadow-[0_8px_30px_rgba(0,0,0,0.08)] focus-within:border-[#141414]"
          onSubmit={(e) => {
            e.preventDefault();
            if (rows[0]) void pick(rows[0]);
          }}
          data-create-search
        >
          <Search className="h-6 w-6 shrink-0 text-[#5d5d5d]" strokeWidth={2} aria-hidden />
          <input
            type="text"
            enterKeyHint="search"
            value={term}
            onChange={(e) => look(e.target.value)}
            placeholder={t("guest.create.placeholder")}
            aria-label={t("guest.create.placeholder")}
            autoComplete="off"
            autoFocus
            className="h-14 min-w-0 flex-1 bg-transparent text-xl outline-none placeholder:text-[#9a9a9a]"
          />
          <button
            type="submit"
            disabled={rows.length === 0}
            className="inline-flex h-14 shrink-0 items-center gap-2 rounded-full bg-[#141414] px-7 text-lg font-bold text-white transition hover:opacity-90 active:scale-[0.98] disabled:opacity-40"
          >
            <Sparkles className="h-5 w-5" strokeWidth={2.2} aria-hidden />
            {t("guest.create.go")}
          </button>
        </form>
        {showList ? (
          <div
            className="mt-3 w-full overflow-hidden rounded-[20px] border border-[#ebebeb] bg-white text-left shadow-[0_8px_30px_rgba(0,0,0,0.06)]"
            data-create-results
          >
            {busy && rows.length === 0 ? (
              <p className="flex items-center gap-2 px-6 py-5 text-[15px] text-[#5d5d5d]">
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
                {t("guest.create.results.searching")}
              </p>
            ) : rows.length === 0 && asked ? (
              <p className="px-6 py-5 text-[15px] text-[#5d5d5d]">{t("guest.create.results.none")}</p>
            ) : (
              <ul role="list" className="divide-y divide-[#f0f0f0]">
                {rows.map((row) => (
                  <li key={row.placeId}>
                    <button
                      type="button"
                      onClick={() => void pick(row)}
                      className="flex w-full items-center gap-4 px-5 py-4 text-left transition outline-none hover:bg-[#f7f7f7] focus-visible:bg-[#f7f7f7]"
                    >
                      <span aria-hidden className="flex size-11 shrink-0 items-center justify-center rounded-[12px] bg-[#f3f3f3]">
                        <MapPin className="h-5 w-5 text-[#141414]" strokeWidth={2} />
                      </span>
                      <span className="flex min-w-0 flex-1 flex-col">
                        <span className="truncate text-[17px] font-bold">{row.mainText}</span>
                        {row.secondaryText ? (
                          <span className="truncate text-sm text-[#5d5d5d]">{row.secondaryText}</span>
                        ) : null}
                      </span>
                      {row.mesita ? (
                        <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-[#e6f9ef] px-3 py-1.5 text-[13px] font-bold text-[#0f8a4b]">
                          {t("guest.create.results.onMesita")}
                          <ChevronRight className="h-4 w-4" aria-hidden />
                        </span>
                      ) : (
                        <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-[#141414] px-4 py-2 text-[13px] font-bold text-white">
                          <Sparkles className="h-3.5 w-3.5" strokeWidth={2.2} aria-hidden />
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
          <ul className="mt-6 flex flex-wrap justify-center gap-2" aria-label={t("guest.create.gathersLabel")}>
            {GATHERS.map((k) => (
              <li key={k} className="inline-flex h-9 items-center rounded-full bg-white px-4 text-sm font-semibold text-[#141414]">
                {t(`guest.create.gathers.${k}`)}
              </li>
            ))}
          </ul>
        )}
        <section className="mt-16 grid w-full gap-3 text-left md:grid-cols-3" data-create-uvps>
          {UVPS.map(({ key, Icon, bg, fg }) => (
            <div key={key} className="flex flex-col gap-4 rounded-[16px] bg-white p-6">
              <span aria-hidden className="flex size-12 items-center justify-center rounded-[14px]" style={{ background: bg, color: fg }}>
                <Icon className="h-6 w-6" strokeWidth={2} />
              </span>
              <span className="flex flex-col gap-1.5">
                <span className="text-lg font-extrabold tracking-[-0.02em]">{t(`guest.create.uvps.${key}.name`)}</span>
                <span className="text-[15px] leading-[1.45] text-[#4a4a4a]">{t(`guest.create.uvps.${key}.line`)}</span>
              </span>
            </div>
          ))}
        </section>
      </div>
      <LocalDialog open={chosen !== null} onClose={() => setChosen(null)} ariaLabel={chosen?.mainText ?? ""} fit wide>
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
