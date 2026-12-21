"use client";

// Open Stripe (MESITA-4554/4555, Pato: "IN THE HEADER … AND IT MUST BE
// PURPLE"): Stripe's purple, in the page header top right; a one-time link
// into the place's Stripe dashboard for bank details, documents and tax forms.
// Large, with Stripe's mark (MESITA-4683, Pato: "open stripe button more visible").
// MESITA-5789: a refusal sits under the button, right-aligned and wrapping, so
// the header row never runs past a 375 px screen; the kit focus ring; the hover
// dims the purple instead of naming a second hex.
import { useState } from "react";
import { ArrowSquareOutIcon, StripeLogoIcon } from "@phosphor-icons/react/dist/ssr";
import { openPaymentDashboard } from "@/lib/api/payments";
import { attempt } from "@/lib/attempt";
import { FOCUS_RING_CLASS } from "@/lib/ui-classes";
import { cn } from "@/lib/utils";
import { useT } from "@/i18n/useT";

export function OpenStripeButton({ placeId }: { placeId: string }) {
  const t = useT();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <span className="flex flex-col items-end gap-1">
      <button
        type="button"
        className={cn(
          "inline-flex h-11 lg:h-12 shrink-0 items-center gap-2 rounded-full bg-ds-mark-stripe px-5 text-ds-subhead font-semibold whitespace-nowrap text-ds-on-dark hover:opacity-90 disabled:opacity-50",
          FOCUS_RING_CLASS,
        )}
        disabled={busy}
        aria-busy={busy}
        onClick={async () => {
          setBusy(true);
          setError(null);
          const r = await attempt(openPaymentDashboard(placeId));
          setBusy(false);
          if (r.ok) window.open(r.data.url, "_blank", "noopener,noreferrer");
          else setError(r.error);
        }}
      >
        <StripeLogoIcon size={18} weight="bold" aria-hidden />
        {busy ? t("commerce.label.opening") : t("commerce.label.openStripe")}
        <ArrowSquareOutIcon size={16} weight="bold" aria-hidden />
      </button>
      {error ? (
        <span className="text-destructive max-w-64 text-right text-ds-caption-1" role="alert">
          {error}
        </span>
      ) : null}
    </span>
  );
}
