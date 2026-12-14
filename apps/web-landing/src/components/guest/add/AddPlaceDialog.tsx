"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { AlertCircle, Check, Loader2, MapPin, Sparkles, X } from "lucide-react";

import { openApp } from "@/lib/anonymous";
import {
  addPayment,
  addPricing,
  type AddPricing,
  type AddSuggestion,
  startAdd,
  suggestToAdd,
} from "@/lib/api/add-place";
import { placeHref } from "@/lib/place-route";
import { browserSupabase } from "@/lib/supabase/browser";
import { cn } from "@/lib/utils";
import { useT } from "@/i18n/useT";

import { GHOST, IconTile, PRIMARY_WINE } from "../modal/parts";
import { ADD_PLACE_EVENT } from "./open-add-place";

// ADD A PLACE ON THE WEB (MESITA-6500's dialog, the design canvas's
// AddPlaceWide and AddPlaceSteps), WITH NO SIGN-IN (MESITA-6612, Pato
// 2026-12-10: "Primero agregas el negocio y luego lo reclamas"): find the
// place; one Mesita has opens; a new one shows the server's price and Pay
// opens Stripe Checkout (consumer-place-create-anonymous-start). Charging
// off, the add is free in the app, so the app page opens. Back from Stripe
// (`?place_create=<row>`), the dialog waits for the place, made with no
// owner, and opens it; it is claimed later. Mounted once in the shell;
// opened by openAddPlace().
// MESITA-6926: a new place is building until its first build ends (about two
// minutes): the dialog says "Building the profile…" and keeps asking every
// 3 s; after 5 minutes it says the place will appear shortly.

const LOOKUP_REST_MS = 250;
const POLL_MS = 3000;
const BUILD_WAIT_MS = 5 * 60_000;

type Step =
  | { kind: "closed" }
  | { kind: "find" }
  | { kind: "onMesita"; row: AddSuggestion }
  | { kind: "pay"; row: AddSuggestion }
  | { kind: "back"; rowId: string; name: string | null; failed: boolean; building?: boolean; slow?: boolean };

// 16px on a phone (MESITA-6848): iOS zooms the page into any field under it.
const FIELD =
  "h-[52px] w-full rounded-[14px] border-2 border-[#dcdcd8] bg-white px-4 text-base text-[#171717] outline-none transition focus:border-[#940543] md:text-[15px]";
// The modal parts' buttons (MESITA-6950): wine for the step forward, grey
// for back or close.
const PRIMARY = PRIMARY_WINE;
const SECONDARY = GHOST;

export function AddPlaceDialog() {
  const t = useT();
  const router = useRouter();
  const [step, setStep] = useState<Step>({ kind: "closed" });
  const [term, setTerm] = useState("");
  const [rows, setRows] = useState<AddSuggestion[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pricing, setPricing] = useState<AddPricing | null>(null);
  const token = useRef("");
  const asked = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const close = useCallback(() => {
    setStep({ kind: "closed" });
    setError(null);
    setBusy(false);
  }, []);

  // Open: from any Add a place on the page, with what the guest typed.
  useEffect(() => {
    const onOpen = (e: Event) => {
      const initial = (e as CustomEvent<{ term?: string }>).detail?.term ?? "";
      token.current = crypto.randomUUID();
      setTerm(initial);
      setRows([]);
      setError(null);
      setStep({ kind: "find" });
    };
    window.addEventListener(ADD_PLACE_EVENT, onOpen);
    return () => window.removeEventListener(ADD_PLACE_EVENT, onOpen);
  }, []);

  // Back from Stripe: the row rides in the address.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const rowId = params.get("place_create");
    if (!rowId) return;
    const cancelled = params.get("cancel") === "1";
    params.delete("place_create");
    params.delete("cancel");
    const rest = params.toString();
    window.history.replaceState(
      null,
      "",
      `${window.location.pathname}${rest ? `?${rest}` : ""}`,
    );
    if (cancelled) {
      void addPayment(browserSupabase(), rowId, true).catch(() => null);
      return;
    }
    queueMicrotask(() =>
      setStep({ kind: "back", rowId, name: null, failed: false }),
    );
  }, []);

  // Waiting for the place: poll until it is made, then open it.
  const backRow = step.kind === "back" && !step.failed ? step.rowId : null;
  useEffect(() => {
    if (!backRow) return;
    let stop = false;
    let buildStarted: number | null = null;
    const tick = async () => {
      try {
        const pay = await addPayment(browserSupabase(), backRow);
        if (stop) return;
        if (pay.status === "created" && pay.place?.building) {
          // Made, still building (MESITA-6926): wait, then say it is coming.
          buildStarted ??= Date.now();
          const slow = Date.now() - buildStarted >= BUILD_WAIT_MS;
          setStep((s) =>
            s.kind === "back" && s.rowId === backRow
              ? { ...s, name: pay.name, building: true, slow }
              : s,
          );
          if (slow) return;
          if (!stop) setTimeout(() => void tick(), POLL_MS);
          return;
        }
        if (pay.status === "created" && pay.place) {
          close();
          router.push(placeHref(pay.place.slug || pay.place.id));
          return;
        }
        if (
          pay.status === "refunded" ||
          pay.status === "refund_pending" ||
          pay.status === "expired" ||
          pay.status === "disputed"
        ) {
          setStep({
            kind: "back",
            rowId: backRow,
            name: pay.name,
            failed: true,
          });
          return;
        }
        setStep((s) =>
          s.kind === "back" && s.rowId === backRow
            ? { ...s, name: pay.name }
            : s,
        );
      } catch {
        // A failed read waits for the next one.
      }
      if (!stop) setTimeout(() => void tick(), POLL_MS);
    };
    void tick();
    return () => {
      stop = true;
    };
  }, [backRow, close, router]);

  // Escape closes.
  useEffect(() => {
    if (step.kind === "closed") return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") close();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [step.kind, close]);

  // The lookup: rests after the last letter; only the newest answer lands.
  const look = useCallback((value: string) => {
    setTerm(value);
    if (timer.current) clearTimeout(timer.current);
    const n = ++asked.current;
    if (value.trim().length < 2) {
      setRows([]);
      return;
    }
    timer.current = setTimeout(() => {
      void suggestToAdd(browserSupabase(), value.trim(), token.current, null)
        .catch(() => [])
        .then((found) => {
          if (n === asked.current) setRows(found);
        });
    }, LOOKUP_REST_MS);
  }, []);

  if (step.kind === "closed") return null;
  const shownStep = step;

  const pick = async (row: AddSuggestion) => {
    setError(null);
    if (row.mesita) {
      setStep({ kind: "onMesita", row });
      return;
    }
    setBusy(true);
    const price = pricing ?? (await addPricing(browserSupabase()));
    setPricing(price);
    setBusy(false);
    // Charging off: the free add needs the guest's account, in the app.
    if (price && !price.paid) {
      openApp();
      return;
    }
    setStep({ kind: "pay", row });
  };

  const pay = async (row: AddSuggestion) => {
    setBusy(true);
    setError(null);
    const returnUrl = `${window.location.origin}${window.location.pathname}`;
    const answer = await startAdd(browserSupabase(), {
      googlePlaceId: row.placeId,
      name: row.mainText,
      returnUrl,
    });
    if (answer.kind === "checkout") {
      window.location.assign(answer.url);
      return;
    }
    setBusy(false);
    if (answer.kind === "free") {
      openApp();
      return;
    }
    if (answer.kind === "exists" && answer.building) {
      // Another add is building it (MESITA-6926): it opens in about two minutes.
      setError(t("guest.addPlace.buildingSlow"));
      return;
    }
    if (answer.kind === "exists") {
      close();
      router.push(placeHref(answer.slug || answer.id));
      return;
    }
    setError((answer.kind === "refused" ? answer.error : null) ?? t("guest.addPlace.failed"));
  };

  const price = pricing
    ? `US$${(pricing.priceCents / 100).toFixed(pricing.priceCents % 100 ? 2 : 0)}`
    : null;

  return (
    <div
      className="guest-web fixed inset-0 z-[90] flex items-end justify-center md:items-center md:p-4"
      data-add-place-dialog
    >
      <button
        type="button"
        aria-label={t("guest.addPlace.close")}
        tabIndex={-1}
        className="absolute inset-0 bg-[rgba(23,23,23,0.55)] backdrop-blur-[6px]"
        onClick={close}
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-label={t("guest.addPlace.title")}
        className="relative flex max-h-[90dvh] w-full flex-col gap-4 overflow-y-auto rounded-t-[24px] bg-white p-6 text-[#171717] shadow-[0_24px_64px_rgba(0,0,0,0.35)] md:max-w-[460px] md:rounded-[24px]"
      >
        <div className="flex items-start gap-3">
          <div className="flex min-w-0 flex-1 flex-col gap-3.5">
            <StepTile step={shownStep} />
            <div className="flex flex-col gap-1.5">
            <h2 className="text-2xl leading-7 font-extrabold tracking-[-0.02em]">
              {shownStep.kind === "onMesita"
                ? t("guest.addPlace.onMesitaTitle", {
                    name: shownStep.row.mainText,
                  })
                : shownStep.kind === "pay"
                  ? t("guest.addPlace.payTitle", {
                      name: shownStep.row.mainText,
                    })
                  : shownStep.kind === "back"
                    ? shownStep.failed
                      ? t("guest.addPlace.backFailedTitle")
                      : t("guest.addPlace.backTitle", {
                          name: shownStep.name ?? "",
                        }).trim()
                    : t("guest.addPlace.title")}
            </h2>
            <p className="text-[15px] leading-[22px] text-[#5c5c5c]">
              {shownStep.kind === "onMesita" || shownStep.kind === "pay"
                ? (shownStep.row.secondaryText ?? "")
                : shownStep.kind === "back"
                  ? shownStep.failed
                    ? t("guest.addPlace.backFailedLine")
                    : t("guest.addPlace.backLine")
                  : t("guest.addPlace.line")}
            </p>
            </div>
          </div>
          <button
            type="button"
            onClick={close}
            aria-label={t("guest.addPlace.close")}
            className="flex size-9 shrink-0 items-center justify-center rounded-full bg-[#f2f2f0] text-[#171717] transition hover:bg-[#e8e8e5]"
          >
            <X aria-hidden className="size-[18px]" strokeWidth={2.2} />
          </button>
        </div>

        {shownStep.kind === "find" ? (
          <div className="flex flex-col gap-3">
            <label className="flex flex-col gap-1.5">
              <span className="text-sm font-semibold">
                {t("guest.addPlace.placeLabel")}
              </span>
              <input
                type="search"
                autoFocus
                value={term}
                onChange={(e) => look(e.target.value)}
                placeholder={t("guest.addPlace.placeholder")}
                className={FIELD}
              />
            </label>
            {rows.length > 0 && (
              <ul
                className="flex flex-col"
                role="list"
              >
                {rows.map((row, i) => (
                  <li key={row.placeId}>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void pick(row)}
                      className={cn(
                        "flex w-full items-center gap-3 rounded-xl px-1 py-3 text-left transition hover:bg-[#f6f6f4] disabled:opacity-60",
                        i > 0 && "border-t border-[#ececea]",
                      )}
                    >
                      <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-[#f3f3f1]">
                        <MapPin aria-hidden className="size-[18px]" strokeWidth={2} />
                      </span>
                      <span className="flex min-w-0 flex-1 flex-col">
                        <span className="truncate text-[15px] font-bold">
                          {row.mainText}
                        </span>
                        {row.secondaryText && (
                          <span className="truncate text-[13px] text-[#5c5c5c]">
                            {row.secondaryText}
                          </span>
                        )}
                      </span>
                      {row.mesita ? (
                        <span className="shrink-0 rounded-full bg-[#e6f9ef] px-2.5 py-1.5 text-[12.5px] font-bold text-[#0f8a4b]">
                          {t("guest.addPlace.onMesita")}
                        </span>
                      ) : (
                        <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-[#940543] px-3 py-1.5 text-[12.5px] font-bold text-white">
                          <Sparkles aria-hidden className="size-3" strokeWidth={2.4} />
                          {t("guest.nav.addPlace")}
                        </span>
                      )}
                    </button>
                  </li>
                ))}
              </ul>
            )}
            {busy && (
              <Loader2
                aria-hidden
                className="text-muted-foreground mx-auto h-5 w-5 animate-spin"
              />
            )}
          </div>
        ) : shownStep.kind === "onMesita" ? (
          <div className="flex flex-col gap-3">
            <button
              type="button"
              className={PRIMARY}
              onClick={() => {
                const m = shownStep.row.mesita;
                close();
                if (m) router.push(placeHref(m.slug || m.id));
              }}
            >
              {t("guest.addPlace.open")}
            </button>
            <button
              type="button"
              onClick={() => setStep({ kind: "find" })}
              className={SECONDARY}
            >
              {t("guest.addPlace.back")}
            </button>
          </div>
        ) : shownStep.kind === "pay" ? (
          <div className="flex flex-col gap-3">
            <div className="flex items-baseline justify-between gap-3 rounded-2xl bg-[#f6f6f4] px-4 py-3.5">
              <span className="text-[15px] text-[#5c5c5c]">{t("guest.addPlace.payLine")}</span>
              <span className="text-[26px] font-extrabold tracking-[-0.02em]">{price ?? "—"}</span>
            </div>
            <p className="text-center text-[12.5px] leading-snug text-[#5c5c5c]">
              {t("guest.addPlace.stripe")}
            </p>
            <button
              type="button"
              disabled={busy || !price}
              onClick={() => void pay(shownStep.row)}
              className={PRIMARY}
            >
              {busy && <Loader2 aria-hidden className="h-4 w-4 animate-spin" />}
              {price
                ? t("guest.addPlace.pay", { price })
                : t("guest.addPlace.payNoPrice")}
            </button>
            <button
              type="button"
              onClick={() => setStep({ kind: "find" })}
              className={SECONDARY}
            >
              {t("guest.addPlace.back")}
            </button>
          </div>
        ) : shownStep.kind === "back" ? (
          shownStep.failed ? (
            <button type="button" onClick={close} className={SECONDARY}>
              {t("guest.addPlace.close")}
            </button>
          ) : shownStep.slow ? (
            <p role="status" className="rounded-2xl bg-[#f6f6f4] px-4 py-3.5 text-[15px] text-[#5c5c5c]">
              {t("guest.addPlace.buildingSlow")}
            </p>
          ) : shownStep.building ? (
            <p role="status" className="flex items-center gap-2.5 rounded-2xl bg-[#f6f6f4] px-4 py-3.5 text-[15px] font-semibold">
              <Loader2 aria-hidden className="size-4 shrink-0 animate-spin text-[#940543]" />
              {t("guest.addPlace.building")}
            </p>
          ) : (
            <div className="h-1.5 overflow-hidden rounded-full bg-[#efefec]">
              <div className="h-full w-1/3 animate-pulse rounded-full bg-[#940543]" />
            </div>
          )
        ) : null}

        {error && (
          <p role="alert" className="text-sm font-semibold text-[#b3131f]">
            {error}
          </p>
        )}
      </div>
    </div>
  );
}

/** The step's tile (MESITA-6950): a sparkle to find and pay, a green check
 *  when the place is there or paid, a red alert when it was not added. */
function StepTile({ step }: { step: Step }) {
  if (step.kind === "back" && step.failed)
    return (
      <span className="flex size-12 shrink-0 items-center justify-center rounded-[14px] bg-[#fdecec] text-[#b3261e]">
        <AlertCircle aria-hidden className="size-6" strokeWidth={2} />
      </span>
    );
  if (step.kind === "onMesita" || step.kind === "back")
    return (
      <span className="flex size-12 shrink-0 items-center justify-center rounded-[14px] bg-[#e6f9ef] text-[#0f8a4b]">
        <Check aria-hidden className="size-6" strokeWidth={2.6} />
      </span>
    );
  return <IconTile Icon={Sparkles} />;
}
