"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2, MapPin, X } from "lucide-react";

import {
  addPayment,
  addPricing,
  type AddPricing,
  type AddSuggestion,
  createFree,
  recordSignIn,
  startAdd,
  suggestToAdd,
} from "@/lib/api/add-place";
import { placeHref } from "@/lib/place-route";
import { sessionSupabase, useGuestSession } from "@/lib/supabase/session";
import { cn } from "@/lib/utils";
import { useT } from "@/i18n/useT";

import { ADD_PLACE_EVENT } from "./open-add-place";

// ADD A PLACE ON THE WEB (MESITA-6500, the design canvas's AddPlaceWide and
// AddPlaceSteps; Pato 2026-12-09: "use exactly same backend as mobile app"):
// the phone app's Add a place in one dialog. Signed out, the phone app's SMS
// code first (Supabase phone sign-in, then consumer-phone-signin makes the
// guest's row). Then find: a place Mesita has opens free; a new one shows
// the server's price and Pay opens Stripe Checkout; charging off, the free
// create. Back from Stripe (`?place_create=<row>`), the dialog waits for the
// place and opens it. Mounted once in the shell; opened by openAddPlace().

const LOOKUP_REST_MS = 250;
const POLL_MS = 2500;
const COUNTRIES = [
  { code: "+52", label: "MX +52" },
  { code: "+1", label: "US +1" },
  { code: "+55", label: "BR +55" },
  { code: "+34", label: "ES +34" },
  { code: "+57", label: "CO +57" },
  { code: "+54", label: "AR +54" },
  { code: "+56", label: "CL +56" },
] as const;

type Step =
  | { kind: "closed" }
  | { kind: "phone" }
  | { kind: "code"; phone: string }
  | { kind: "find" }
  | { kind: "onMesita"; row: AddSuggestion }
  | { kind: "pay"; row: AddSuggestion }
  | { kind: "back"; rowId: string; name: string | null; failed: boolean };

const FIELD =
  "border-border focus:border-foreground h-12 w-full rounded-2xl border bg-card px-4 text-[15px] outline-none transition";
const PRIMARY =
  "bg-foreground text-background flex h-12 w-full items-center justify-center gap-2 rounded-full text-[15px] font-semibold transition active:scale-[0.98] disabled:opacity-50";
const SECONDARY =
  "bg-fill text-foreground flex h-11 w-full items-center justify-center rounded-full text-[15px] font-semibold transition active:scale-[0.98]";

export function AddPlaceDialog() {
  const t = useT();
  const router = useRouter();
  const { ready, session } = useGuestSession();
  const [step, setStep] = useState<Step>({ kind: "closed" });
  const [term, setTerm] = useState("");
  const [rows, setRows] = useState<AddSuggestion[]>([]);
  const [country, setCountry] = useState<string>(COUNTRIES[0].code);
  const [number, setNumber] = useState("");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pricing, setPricing] = useState<AddPricing | null>(null);
  const token = useRef("");
  const asked = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const signedIn = ready && session !== null;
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
      void addPayment(sessionSupabase(), rowId, true).catch(() => null);
      return;
    }
    queueMicrotask(() =>
      setStep({ kind: "back", rowId, name: null, failed: false }),
    );
  }, []);

  // Waiting for the place: poll until it is made, then open it.
  const backRow = step.kind === "back" && !step.failed ? step.rowId : null;
  useEffect(() => {
    if (!backRow || !ready) return;
    let stop = false;
    const tick = async () => {
      try {
        const pay = await addPayment(sessionSupabase(), backRow);
        if (stop) return;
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
  }, [backRow, ready, close, router]);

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
  const look = useCallback(
    (value: string) => {
      setTerm(value);
      if (timer.current) clearTimeout(timer.current);
      const n = ++asked.current;
      if (value.trim().length < 2 || !signedIn) {
        setRows([]);
        return;
      }
      timer.current = setTimeout(() => {
        void suggestToAdd(sessionSupabase(), value.trim(), token.current, null)
          .catch(() => [])
          .then((found) => {
            if (n === asked.current) setRows(found);
          });
      }, LOOKUP_REST_MS);
    },
    [signedIn],
  );

  if (step.kind === "closed") return null;
  const view: Step =
    (step.kind === "find" || step.kind === "pay") && ready && !session
      ? { kind: "phone" }
      : step;
  const shownStep = step.kind === "code" || step.kind === "phone" ? step : view;

  const sendCode = async () => {
    const digits = number.replace(/\D/g, "");
    if (digits.length < 7) {
      setError(t("guest.addPlace.phoneInvalid"));
      return;
    }
    const phone = `${country}${digits}`;
    setBusy(true);
    setError(null);
    const { error: err } = await sessionSupabase().auth.signInWithOtp({
      phone,
    });
    setBusy(false);
    if (err) setError(err.message);
    else {
      setCode("");
      setStep({ kind: "code", phone });
    }
  };

  const verify = async (phone: string) => {
    setBusy(true);
    setError(null);
    const client = sessionSupabase();
    const { error: err } = await client.auth.verifyOtp({
      phone,
      token: code.trim(),
      type: "sms",
    });
    if (err) {
      setBusy(false);
      setError(t("guest.addPlace.codeWrong"));
      return;
    }
    try {
      await recordSignIn(client);
    } catch {
      // The row is made again on the next sign-in; the add still runs.
    }
    setBusy(false);
    setStep({ kind: "find" });
  };

  const pick = async (row: AddSuggestion) => {
    setError(null);
    if (row.mesita) {
      setStep({ kind: "onMesita", row });
      return;
    }
    setBusy(true);
    const client = sessionSupabase();
    const price = pricing ?? (await addPricing(client));
    setPricing(price);
    if (price && !price.paid) {
      try {
        const made = await createFree(client, row.placeId);
        setBusy(false);
        if (made.kind === "opened") {
          close();
          router.push(placeHref(made.id));
          return;
        }
      } catch {
        setBusy(false);
        setError(t("guest.addPlace.failed"));
        return;
      }
    }
    setBusy(false);
    setStep({ kind: "pay", row });
  };

  const pay = async (row: AddSuggestion) => {
    setBusy(true);
    setError(null);
    const returnUrl = `${window.location.origin}${window.location.pathname}`;
    const answer = await startAdd(sessionSupabase(), {
      googlePlaceId: row.placeId,
      name: row.mainText,
      returnUrl,
    });
    if (answer.kind === "checkout") {
      window.location.assign(answer.url);
      return;
    }
    setBusy(false);
    if (answer.kind === "exists") {
      close();
      router.push(placeHref(answer.slug || answer.id));
      return;
    }
    setError(answer.error ?? t("guest.addPlace.failed"));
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
        className="bg-card text-card-foreground relative flex max-h-[90dvh] w-full flex-col gap-4 overflow-y-auto rounded-t-3xl p-6 shadow-xl md:max-w-[520px] md:rounded-3xl md:p-7"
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
              {shownStep.kind === "phone" || shownStep.kind === "code"
                ? t("guest.addPlace.signLine")
                : shownStep.kind === "onMesita" || shownStep.kind === "pay"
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

        {!ready && shownStep.kind !== "back" ? (
          <Loader2
            aria-hidden
            className="text-muted-foreground mx-auto h-6 w-6 animate-spin"
          />
        ) : shownStep.kind === "phone" ? (
          <form
            className="flex flex-col gap-3"
            onSubmit={(e) => {
              e.preventDefault();
              void sendCode();
            }}
          >
            <label className="flex flex-col gap-1.5">
              <span className="text-sm font-semibold">
                {t("guest.addPlace.phone")}
              </span>
              <span className="flex gap-2">
                <select
                  aria-label={t("guest.addPlace.country")}
                  value={country}
                  onChange={(e) => setCountry(e.target.value)}
                  className={cn(FIELD, "w-28 shrink-0 px-3")}
                >
                  {COUNTRIES.map((c) => (
                    <option key={c.code} value={c.code}>
                      {c.label}
                    </option>
                  ))}
                </select>
                <input
                  type="tel"
                  inputMode="tel"
                  autoComplete="tel-national"
                  autoFocus
                  value={number}
                  onChange={(e) => setNumber(e.target.value)}
                  className={FIELD}
                />
              </span>
            </label>
            <button type="submit" disabled={busy} className={PRIMARY}>
              {busy && <Loader2 aria-hidden className="h-4 w-4 animate-spin" />}
              {t("guest.addPlace.sendCode")}
            </button>
          </form>
        ) : shownStep.kind === "code" ? (
          <form
            className="flex flex-col gap-3"
            onSubmit={(e) => {
              e.preventDefault();
              void verify(shownStep.phone);
            }}
          >
            <label className="flex flex-col gap-1.5">
              <span className="text-sm font-semibold">
                {t("guest.addPlace.code", { phone: shownStep.phone })}
              </span>
              <input
                inputMode="numeric"
                autoComplete="one-time-code"
                autoFocus
                maxLength={6}
                value={code}
                onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))}
                className={cn(FIELD, "tracking-[0.4em]")}
              />
            </label>
            <button
              type="submit"
              disabled={busy || code.length < 6}
              className={PRIMARY}
            >
              {busy && <Loader2 aria-hidden className="h-4 w-4 animate-spin" />}
              {t("guest.addPlace.verify")}
            </button>
            <button
              type="button"
              onClick={() => setStep({ kind: "phone" })}
              className={SECONDARY}
            >
              {t("guest.addPlace.back")}
            </button>
          </form>
        ) : shownStep.kind === "find" ? (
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
                className="border-border flex flex-col overflow-hidden rounded-2xl border"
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
