"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2, MapPin, X } from "lucide-react";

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

const FIELD =
  "border-border focus:border-foreground h-12 w-full rounded-xl border bg-card px-4 text-base outline-none transition md:text-[15px]";
// 16px on a phone (MESITA-6848): iOS zooms the page into any field under it.
const PRIMARY =
  "bg-foreground text-background flex h-12 w-full items-center justify-center gap-2 rounded-full text-[15px] font-semibold transition active:scale-[0.98] disabled:opacity-50";
const SECONDARY =
  "bg-fill text-foreground flex h-11 w-full items-center justify-center rounded-full text-[15px] font-semibold transition active:scale-[0.98]";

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
        className="absolute inset-0 bg-black/40"
        onClick={close}
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-label={t("guest.addPlace.title")}
        className="bg-card text-card-foreground relative flex max-h-[90dvh] w-full flex-col gap-4 overflow-y-auto rounded-t-xl p-6 shadow-xl md:max-w-[520px] md:rounded-xl md:p-7"
      >
        <div className="flex items-start gap-3">
          <div className="flex min-w-0 flex-1 flex-col gap-1">
            <h2 className="text-[22px] leading-tight font-bold tracking-tight">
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
            <p className="text-muted-foreground text-sm leading-snug">
              {shownStep.kind === "onMesita" || shownStep.kind === "pay"
                ? (shownStep.row.secondaryText ?? "")
                : shownStep.kind === "back"
                  ? shownStep.failed
                    ? t("guest.addPlace.backFailedLine")
                    : t("guest.addPlace.backLine")
                  : t("guest.addPlace.line")}
            </p>
          </div>
          <button
            type="button"
            onClick={close}
            aria-label={t("guest.addPlace.close")}
            className="bg-fill flex h-9 w-9 shrink-0 items-center justify-center rounded-full"
          >
            <X aria-hidden className="h-4 w-4" strokeWidth={2.25} />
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
                className={cn(FIELD, "border-foreground border-[1.5px]")}
              />
            </label>
            {rows.length > 0 && (
              <ul
                className="border-border flex flex-col overflow-hidden rounded-xl border"
                role="list"
              >
                {rows.map((row, i) => (
                  <li key={row.placeId}>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void pick(row)}
                      className={cn(
                        "hover:bg-fill flex w-full items-center gap-3 px-4 py-3 text-left transition disabled:opacity-60",
                        i > 0 && "border-border border-t",
                      )}
                    >
                      <MapPin
                        aria-hidden
                        className="text-primary h-5 w-5 shrink-0"
                        strokeWidth={2.25}
                      />
                      <span className="flex min-w-0 flex-1 flex-col">
                        <span className="truncate text-[15px] font-semibold">
                          {row.mainText}
                        </span>
                        {row.secondaryText && (
                          <span className="text-muted-foreground truncate text-[13px]">
                            {row.secondaryText}
                          </span>
                        )}
                      </span>
                      {row.mesita && (
                        <span className="text-muted-foreground shrink-0 text-xs font-semibold">
                          {t("guest.addPlace.onMesita")}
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
            <div className="border-border flex items-baseline justify-between border-y py-3">
              <span className="text-[15px]">{t("guest.addPlace.payLine")}</span>
              <span className="text-lg font-bold">{price ?? "—"}</span>
            </div>
            <p className="text-muted-foreground text-[13px] leading-snug">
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
            <p role="status" className="text-muted-foreground text-[15px]">
              {t("guest.addPlace.buildingSlow")}
            </p>
          ) : shownStep.building ? (
            <p role="status" className="text-muted-foreground flex items-center gap-2 text-[15px]">
              <Loader2 aria-hidden className="h-4 w-4 shrink-0 animate-spin" />
              {t("guest.addPlace.building")}
            </p>
          ) : (
            <div className="bg-fill h-1.5 overflow-hidden rounded-full">
              <div className="bg-foreground h-full w-1/3 animate-pulse rounded-full" />
            </div>
          )
        ) : null}

        {error && (
          <p role="alert" className="text-destructive text-sm">
            {error}
          </p>
        )}
      </div>
    </div>
  );
}
