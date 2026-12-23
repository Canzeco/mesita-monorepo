"use client";

// Open Stripe (MESITA-4554/4555, Pato: "IN THE HEADER … AND IT MUST BE
// PURPLE"): Stripe's purple, in the page header top right; a one-time link
// into the place's Stripe dashboard for bank details, documents and tax forms.
// With Stripe's mark (MESITA-4683, Pato: "open stripe button more visible"),
// in the shape of the header's other buttons (MESITA-7763).
// MESITA-5789: a refusal sits under the button, right-aligned and wrapping, so
// the header row never runs past a 375 px screen; the kit focus ring; the hover
// dims the purple instead of naming a second hex.
import { useState } from "react";
import { ArrowSquareOutIcon, StripeLogoIcon } from "@phosphor-icons/react/dist/ssr";
import { openPaymentDashboard } from "@/lib/api/payments";
import { attempt } from "@/lib/attempt";
import { HEADER_BUTTON_CLASS } from "@/components/shell/Page";
import { cn } from "@/lib/utils";
import { useT } from "@/i18n/useT";

export function OpenStripeButton({ placeId }: { placeId: string }) {
  const t = useT();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <span className="flex flex-col items-end gap-1 max-sm:flex-auto max-sm:items-stretch">
      <button
        type="button"
        className={cn(HEADER_BUTTON_CLASS, "bg-ds-mark-stripe hover:bg-ds-mark-stripe hover:opacity-90")}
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
