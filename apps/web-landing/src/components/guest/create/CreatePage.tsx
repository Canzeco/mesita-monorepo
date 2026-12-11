"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { BadgeCheck, ChevronRight, Crown, Globe2, Loader2, MapPin, Search, Sparkles, Star, X } from "lucide-react";
import { LocalDialog } from "../home/LocalDialog";

import { addPricing, previewToAdd, startAdd, suggestToAdd, type AddPreview, type AddPricing, type AddSuggestion } from "@/lib/api/add-place";
import { openApp } from "@/lib/anonymous";
import { placeHref } from "@/lib/place-route";
import { browserSupabase } from "@/lib/supabase/browser";
import { useT } from "@/i18n/useT";

// THE CREATE PAGE (MESITA-6706): a "Built by AI" pill, "Add a place", one
// line, one big search field, what the AI gathers under it (MESITA-6711).
// MESITA-6712 (Pato: "fix this stupid ugly ass interface … only places from
// google"): no popup while searching. As the guest types, the places the map
// knows by that name (the suggest lane, places only, no addresses) list
// right under the field: a place Mesita has opens its page; a new one goes
// on to a preview of it in a modal (MESITA-6723, Pato: "show a preview of
// the place in a modal, the preview actually fetches the image"): the
// listing's photo, name, kind, rating and address, then its price and
// Continue. Back from Stripe, the shell's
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
  const [paying, setPaying] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [preview, setPreview] = useState<AddPreview | null | undefined>(undefined);
  // MESITA-6756: Create alone or Create + Premier (Pro or Max), no sign-in.
  const [withPremier, setWithPremier] = useState(false);
  const [tier, setTier] = useState<1 | 2>(1);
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
    setError(null);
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
    setError(null);
    setChosen(row);
    setPreview(undefined);
    wanted.current = row.placeId;
    void previewToAdd(browserSupabase(), row.placeId).then((p) => {
      if (wanted.current === row.placeId) setPreview(p);
    });
    const price = pricing ?? (await addPricing(browserSupabase()));
    setPricing(price);
    setWithPremier(false);
    setTier(1);
    // Charging off: the free add needs the guest's account, in the app.
    if (price && !price.paid) {
      setChosen(null);
      openApp();
    }
  };

  const pay = async (row: AddSuggestion) => {
    setPaying(true);
    setError(null);
    const answer = await startAdd(browserSupabase(), {
      googlePlaceId: row.placeId,
      name: row.mainText,
      returnUrl: `${window.location.origin}${window.location.pathname}`,
      plan: withPremier && premierOn ? (maxOn ? tier : 1) : 0,
    });
    if (answer.kind === "checkout") {
      window.location.assign(answer.url);
      return;
    }
    setPaying(false);
    if (answer.kind === "free") openApp();
    else if (answer.kind === "exists") router.push(placeHref(answer.slug || answer.id));
    else setError(answer.error ?? t("guest.addPlace.failed"));
  };

  const usd = (cents: number) => `US$${(cents / 100).toFixed(cents % 100 ? 2 : 0)}`;
  const optionFor = (plan: 0 | 1 | 2) => pricing?.options.find((o) => o.plan === plan) ?? null;
  // MESITA-6757: the server may offer Pro alone (MESITA-6697); the Pro · Max
  // pair shows only when Max is offered too.
  const premierOn = optionFor(1) !== null;
  const maxOn = optionFor(2) !== null;
  const picked = withPremier && premierOn ? optionFor(maxOn ? tier : 1) : optionFor(0);
  const price = picked ? usd(picked.totalCents) : pricing ? usd(pricing.priceCents) : null;
  const premierFrom = optionFor(1);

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
      <LocalDialog open={chosen !== null} onClose={() => setChosen(null)} ariaLabel={chosen?.mainText ?? ""} fit>
        {chosen ? (
          <div className="flex min-h-0 flex-col overflow-y-auto bg-white text-left text-[#141414]" data-create-preview>
            <div className="relative h-[220px] w-full shrink-0 bg-[#f3f3f3]">
              {preview?.photoUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={preview.photoUrl} alt="" className="absolute inset-0 h-full w-full object-cover" />
              ) : (
                <span className="absolute inset-0 flex items-center justify-center">
                  {preview === undefined ? (
                    <Loader2 className="h-6 w-6 animate-spin text-[#9a9a9a]" aria-hidden />
                  ) : (
                    <MapPin className="h-8 w-8 text-[#9a9a9a]" aria-hidden />
                  )}
                </span>
              )}
              <button
                type="button"
                onClick={() => setChosen(null)}
                aria-label={t("guest.addPlace.close")}
                className="absolute top-3 right-3 flex size-10 items-center justify-center rounded-full bg-white/95 text-[#141414] shadow outline-none focus-visible:ring-2"
              >
                <X className="h-5 w-5" strokeWidth={2.2} aria-hidden />
              </button>
            </div>
            <div className="flex flex-col gap-4 p-6">
              <div className="flex flex-col gap-1.5">
                <h2 className="text-[24px] leading-tight font-extrabold tracking-[-0.02em]">{preview?.name || chosen.mainText}</h2>
                {preview?.category || preview?.rating ? (
                  <p className="flex items-center gap-1.5 text-[15px] text-[#4a4a4a]">
                    {preview?.category ? <span>{preview.category}</span> : null}
                    {preview?.category && preview?.rating ? <span aria-hidden>·</span> : null}
                    {preview?.rating ? (
                      <span className="inline-flex items-center gap-1">
                        <Star className="h-4 w-4 fill-[#141414]" aria-hidden />
                        {preview.rating.toFixed(1)}
                        {preview.reviewCount ? ` (${preview.reviewCount.toLocaleString("en-US")})` : ""}
                      </span>
                    ) : null}
                  </p>
                ) : null}
                <p className="text-[15px] text-[#5d5d5d]">{preview?.address || chosen.secondaryText}</p>
              </div>
              <p className="flex items-center gap-2 rounded-[12px] bg-[#f3f0ff] px-4 py-3 text-[14px] font-semibold text-[#5b3fd6]">
                <Sparkles className="h-4 w-4 shrink-0" strokeWidth={2.2} aria-hidden />
                {t("guest.create.preview.ai")}
              </p>
              {premierOn ? (
                <div role="radiogroup" aria-label={t("guest.create.choice.label")} className="flex flex-col gap-2" data-create-choice>
                  {([false, true] as const).map((premier) => {
                    const on = withPremier === premier;
                    const cents = premier ? premierFrom?.totalCents : optionFor(0)?.totalCents;
                    return (
                      <div
                        key={String(premier)}
                        className={`rounded-[14px] border-2 transition ${on ? "border-[#141414]" : "border-[#ebebeb]"}`}
                      >
                        <button
                          type="button"
                          role="radio"
                          aria-checked={on}
                          onClick={() => setWithPremier(premier)}
                          className="flex w-full items-center gap-3 px-4 py-3 text-left outline-none"
                        >
                          <span
                            aria-hidden
                            className={`flex size-5 shrink-0 items-center justify-center rounded-full border-2 ${on ? "border-[#141414]" : "border-[#c4c4c4]"}`}
                          >
                            {on ? <span className="size-2.5 rounded-full bg-[#141414]" /> : null}
                          </span>
                          <span className="flex min-w-0 flex-1 flex-col">
                            <span className="flex items-center gap-1.5 text-[16px] font-bold">
                              {premier ? <Crown className="h-4 w-4 text-[#940543]" strokeWidth={2.2} aria-hidden /> : null}
                              {t(premier ? "guest.create.choice.premier" : "guest.create.choice.create")}
                            </span>
                            <span className="text-[13px] text-[#5d5d5d]">
                              {t(premier ? "guest.create.choice.premierLine" : "guest.create.choice.createLine")}
                            </span>
                          </span>
                          {cents ? (
                            <span className="shrink-0 text-[15px] font-bold">
                              {premier && maxOn ? t("guest.create.choice.from", { price: usd(cents) }) : usd(cents)}
                            </span>
                          ) : null}
                        </button>
                        {premier && on && maxOn ? (
                          <div className="flex gap-2 px-4 pb-3" data-create-tier>
                            {([1, 2] as const).map((n) => {
                              const o = optionFor(n);
                              return (
                                <button
                                  key={n}
                                  type="button"
                                  aria-pressed={tier === n}
                                  onClick={() => setTier(n)}
                                  className={`flex h-10 flex-1 items-center justify-center gap-1.5 rounded-full text-[14px] font-bold transition ${tier === n ? "bg-[#141414] text-white" : "bg-[#f3f3f3] text-[#141414]"}`}
                                >
                                  {t(n === 1 ? "guest.create.choice.pro" : "guest.create.choice.max")}
                                  {o ? <span className="font-semibold opacity-80">{usd(o.planCents)}</span> : null}
                                </button>
                              );
                            })}
                          </div>
                        ) : null}
                      </div>
                    );
                  })}
                  {withPremier && picked?.renews ? (
                    <p className="text-[13px] text-[#5d5d5d]">{t("guest.create.choice.renews")}</p>
                  ) : null}
                </div>
              ) : null}
              <p className="text-[14px] leading-[1.45] text-[#5d5d5d]">{t("guest.addPlace.stripe")}</p>
              {error ? <p className="text-[15px] font-semibold text-[#d61f2c]">{error}</p> : null}
              <button
                type="button"
                disabled={paying}
                onClick={() => void pay(chosen)}
                className="inline-flex h-13 items-center justify-center gap-2 rounded-full bg-[#141414] px-6 text-base font-bold text-white transition hover:opacity-90 disabled:opacity-50"
                data-create-pay
              >
                {paying ? <Loader2 className="h-5 w-5 animate-spin" aria-hidden /> : <Sparkles className="h-5 w-5" strokeWidth={2.2} aria-hidden />}
                {price ? t("guest.addPlace.pay", { price }) : t("guest.addPlace.payNoPrice")}
              </button>
            </div>
          </div>
        ) : null}
      </LocalDialog>
    </main>
  );
}
