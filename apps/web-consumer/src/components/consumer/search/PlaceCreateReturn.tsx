"use client";

// BACK FROM PAYING TO ADD A PLACE (MESITA-5180). Stripe Checkout returns to
// /search/add/done?place_create=<row_id> (and &cancel=1 when the guest backed
// out). The page asks consumer-place-create-get every 2 s for up to 30 s
// — each ask also moves the payment along on the server — and says only what
// the status says (lib/place-create.ts › placeCreateReturnView): created
// opens the place; refunded says the money is on its way back; still going
// after 30 s says it'll be on Mesita in a few minutes (the cron finishes
// it). A read that throws keeps asking the same way (a dropped connection
// after paying is not a failed payment); only a 4xx says it failed. A cancel asks once with `cancel`, then says nothing was charged —
// unless Stripe had already taken the payment, which then carries on.

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { CheckCircle2, Info, XCircle } from "lucide-react";

import { Spinner } from "@/components/shared";
import { Screen } from "@/components/consumer/nav/Screen";
import { apiGetPlaceCreate } from "@/lib/api/place-create";
import { href } from "@/lib/routes/href";
import { goBack, navigateTo } from "@/lib/navigate";
import {
  placeCreateReadFailureView,
  placeCreateReturnView,
  RETURN_POLL_MS,
  type ReturnView,
} from "@/lib/place-create";
import { useBrowserSupabase } from "@/lib/supabase/browser";
import { PRIMARY_BUTTON_CLASS, SHEET_TITLE_CLASS } from "@/lib/ui-classes";
import { cn, errMsg } from "@/lib/utils";
import i18n from "@/i18n/config";
import { useT } from "@/i18n/useT";

type Shown = ReturnView | { kind: "failed"; line: string };

export function PlaceCreateReturn({
  rowId,
  cancelled,
}: {
  rowId: string;
  cancelled: boolean;
}) {
  const t = useT();
  const supabase = useBrowserSupabase();
  const router = useRouter();
  const [shown, setShown] = useState<Shown>({ kind: "poll" });

  useEffect(() => {
    if (!rowId) return;
    let live = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const startedAt = Date.now();
    // The cancel rides every ask until one read lands, so a dropped first
    // read does not lose it.
    let cancelSent = false;
    const ask = async () => {
      try {
        const payment = await apiGetPlaceCreate(supabase, rowId, {
          cancel: cancelled && !cancelSent,
        });
        cancelSent = true;
        if (!live) return;
        const view = placeCreateReturnView(payment, {
          elapsedMs: Date.now() - startedAt,
          cancelled,
        });
        if (view.kind === "open") {
          // A full load: Stripe brought the guest here, so a soft replace
          // would paint the profile as a panel with no Back under it.
          window.location.replace(view.href);
          return;
        }
        setShown(view);
        if (view.kind === "poll") timer = setTimeout(() => void ask(), RETURN_POLL_MS);
      } catch (err) {
        if (!live) return;
        // One failed read after paying is not a failed payment.
        const next = placeCreateReadFailureView(err, Date.now() - startedAt);
        if (next === "retry") {
          timer = setTimeout(() => void ask(), RETURN_POLL_MS);
        } else if (next === "failed") {
          setShown({
            kind: "failed",
            line: errMsg(err, i18n.t("search.return.notFound")),
          });
        } else {
          setShown(next);
        }
      }
    };
    void ask();
    return () => {
      live = false;
      if (timer) clearTimeout(timer);
    };
  }, [supabase, rowId, cancelled]);

  const toSearch = () =>
    navigateTo(router, href("search"), { replace: true });

  const missing = !rowId;
  const view: Shown = missing
    ? { kind: "failed", line: t("search.return.notFound") }
    : shown;

  return (
    <Screen
      title="Add a place"
      scrolls
      onBack={() => goBack(router, href("search"))}
    >
      <div
        className="flex flex-col items-center px-6 pt-16 pb-10 text-center"
        role="status"
        aria-live="polite"
        aria-busy={view.kind === "poll" || view.kind === "open"}
        data-place-create-return={view.kind}
      >
        {view.kind === "poll" || view.kind === "open" ? (
          <>
            <Spinner size="lg" label={t("search.return.confirming")} />
            <p className={cn(SHEET_TITLE_CLASS, "mt-5")}>
              {t("search.return.confirmingNow")}
            </p>
            <p className="text-muted-foreground mt-1.5 max-w-xs text-sm">
              {t("search.return.fewSeconds")}
            </p>
          </>
        ) : (
          <>
            <ReturnMark
              tone={view.kind === "failed" ? "error" : view.tone}
            />
            <p className={cn(SHEET_TITLE_CLASS, "mt-5")}>
              {view.kind === "failed" ? t("search.return.wrong") : view.title}
            </p>
            <p className="text-muted-foreground mt-1.5 max-w-xs text-sm leading-relaxed">
              {view.line}
            </p>
            <button
              type="button"
              onClick={toSearch}
              className={cn(PRIMARY_BUTTON_CLASS, "mt-6 max-w-xs")}
              data-place-create-return-done
            >
              Back to Search
            </button>
          </>
        )}
      </div>
    </Screen>
  );
}

function ReturnMark({ tone }: { tone: "ok" | "info" | "error" }) {
  const Icon = tone === "ok" ? CheckCircle2 : tone === "error" ? XCircle : Info;
  return (
    <span className="bg-muted text-foreground flex h-14 w-14 items-center justify-center rounded-2xl">
      <Icon className="h-6 w-6" strokeWidth={2} aria-hidden />
    </span>
  );
}
