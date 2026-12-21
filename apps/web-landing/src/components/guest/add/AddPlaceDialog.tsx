"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { AlertCircle, Check, Loader2, X } from "lucide-react";

import { addPayment } from "@/lib/api/add-place";
import { placeHref } from "@/lib/place-route";
import { browserSupabase } from "@/lib/supabase/browser";
import { useT } from "@/i18n/useT";

import { GHOST } from "../modal/parts";

// BACK FROM STRIPE (MESITA-6612): Add a place finds and pays on the /add page
// (create/CreatePage.tsx), and every Add opens that page (MESITA-7174, Pato:
// "if i click add, directly redirect to add page"). Stripe returns with
// `?place_create=<row>`; this dialog, mounted once in the shell, waits for
// the place, made with no owner, and opens it; it is claimed later.
// MESITA-6926: a new place is building until its first build ends (about two
// minutes): the dialog says "Adding it to Mesita…" and keeps asking every
// 3 s; after 5 minutes it says the place will appear shortly.

const POLL_MS = 3000;
const BUILD_WAIT_MS = 5 * 60_000;

type Step =
  | { kind: "closed" }
  | {
      kind: "back";
      rowId: string;
      name: string | null;
      failed: boolean;
      building?: boolean;
      slow?: boolean;
    };

export function AddPlaceDialog() {
  const t = useT();
  const router = useRouter();
  const [step, setStep] = useState<Step>({ kind: "closed" });
  const close = useCallback(() => setStep({ kind: "closed" }), []);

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

  if (step.kind === "closed") return null;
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
        className="rounded-t-ds-xl bg-ds-paper text-ds-ink shadow-ds-float md:rounded-ds-xl relative flex max-h-[90dvh] w-full flex-col gap-4 overflow-y-auto p-6 md:max-w-[460px]"
      >
        <div className="flex items-start gap-3">
          <div className="flex min-w-0 flex-1 flex-col gap-4">
            <StepTile failed={step.failed} />
            <div className="flex flex-col gap-2">
              <h2 className="text-[22px] leading-7 font-extrabold tracking-[-0.02em]">
                {step.failed
                  ? t("guest.addPlace.backFailedTitle")
                  : t("guest.addPlace.backTitle", {
                      name: step.name ?? "",
                    }).trim()}
              </h2>
              <p className="text-ds-muted text-[15px] leading-[22px]">
                {step.failed
                  ? t("guest.addPlace.backFailedLine")
                  : t("guest.addPlace.backLine")}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={close}
            aria-label={t("guest.addPlace.close")}
            className="bg-ds-fill text-ds-ink hover:bg-ds-fill-strong flex size-9 shrink-0 items-center justify-center rounded-full transition"
          >
            <X aria-hidden className="size-[18px]" strokeWidth={2.2} />
          </button>
        </div>

        {step.failed ? (
          <button type="button" onClick={close} className={GHOST}>
            {t("guest.addPlace.close")}
          </button>
        ) : step.slow ? (
          <p
            role="status"
            className="rounded-ds-lg bg-ds-fill text-ds-muted px-4 py-4 text-[15px]"
          >
            {t("guest.addPlace.buildingSlow")}
          </p>
        ) : step.building ? (
          <p
            role="status"
            className="rounded-ds-lg bg-ds-fill flex items-center gap-3 px-4 py-4 text-[15px] font-semibold"
          >
            <Loader2
              aria-hidden
              className="text-ds-ink size-4 shrink-0 animate-spin"
            />
            {t("guest.addPlace.building")}
          </p>
        ) : (
          <div className="bg-ds-fill h-1.5 overflow-hidden rounded-full">
            <div className="bg-ds-ink h-full w-1/3 animate-pulse rounded-full" />
          </div>
        )}
      </div>
    </div>
  );
}

/** The tile (MESITA-6950): a green check when the place is paid, a red alert
 *  when it was not added. */
function StepTile({ failed }: { failed: boolean }) {
  if (failed)
    return (
      <span className="rounded-ds-md bg-ds-status-red text-ds-status-red-ink flex size-12 shrink-0 items-center justify-center">
        <AlertCircle aria-hidden className="size-6" strokeWidth={2} />
      </span>
    );
  return (
    <span className="rounded-ds-md bg-ds-status-green text-ds-status-green-ink flex size-12 shrink-0 items-center justify-center">
      <Check aria-hidden className="size-6" strokeWidth={2.6} />
    </span>
  );
}
