"use client";

// Accept a credit line (MESITA-6751, Pato in MESITA-6702). Mesita approved
// the request; the owner accepts the amount with one recorded click under
// the Commerce agreement they already signed. The amount is fixed in the place's
// currency at that day's ECB rate, so the dialog shows the size at the rate
// the page read; the server answers rate_changed when the day moved, and the
// page reads the new amount before another click.

import { useLanguage, useT } from "@/i18n/useT";
import { ConfirmDialog } from "@/components/ui/manage";
import { acceptQuote, money, shortDay, type CreditLineCatalog, type CreditLineView } from "@/lib/credit-lines";

export function AcceptCreditLineDialog({
  line,
  catalog,
  open,
  busy,
  error,
  onConfirm,
  onCancel,
}: {
  line: CreditLineView | null;
  catalog: CreditLineCatalog | null;
  open: boolean;
  busy: boolean;
  error: string | null;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const t = useT();
  const { language } = useLanguage();
  const quote = line ? acceptQuote(line, catalog) : null;
  const local = quote ? money(quote.local_cents, line!.currency) : null;
  const usd = quote ? money(quote.usd_cents, "USD") : null;
  const body = quote ? (
    <div className="flex flex-col gap-3" data-credit-accept>
      <p>
        {quote.source === "identity"
          ? t("credit.accept.bodyUsd", { amount: usd })
          : t("credit.accept.body", { usd, amount: local, rate: quote.rate.replace(/(\.\d{4})\d*$/, "$1"), currency: line!.currency, date: shortDay(quote.rate_date, language) })}
      </p>
      <p className="text-muted-foreground">{t("credit.accept.record", { version: quote.terms_version })}</p>
    </div>
  ) : (
    <p>{t("credit.accept.unread")}</p>
  );
  return (
    <ConfirmDialog
      open={open && line !== null}
      title={t("credit.accept.title")}
      body={body}
      confirmLabel={busy ? t("credit.accept.busy") : quote ? t("credit.accept.button", { amount: local }) : t("credit.accept.title")}
      cancelLabel={t("credit.accept.later")}
      busy={busy}
      error={error}
      // No rate read, no amount to accept: the click does nothing.
      onConfirm={() => (quote ? onConfirm() : undefined)}
      onCancel={onCancel}
    />
  );
}
