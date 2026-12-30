"use client";

// Partner › Capital (MESITA-8162; on Account since MESITA-7726): the Growth
// capacity row (`creditLineCase`), its request dialog and its requests.
// CommercePage draws it only when the server sent `special`. Anchor:
// #special-capacity. The owner and Mesita staff request; the server refuses
// anyone else.

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Card } from "@/components/shell/Page";
import { CreditLineRow, useCreditLines } from "./CreditLineRow";
import { CreditLinesTable } from "./CreditLinesTable";
import { CreditLineRequestDialog } from "./CreditLineRequestDialog";
import { creditLineCase } from "@/lib/credit-lines";
import { specialLimit, type SpecialPayments } from "@/lib/special";
import { commerceHref } from "@/lib/routes";
import { ERROR_BOX_CLASS } from "@/lib/ui-classes";
import { cn } from "@/lib/utils";
import { day } from "@/lib/format";
import { getPlacePayments, type PlacePayments } from "@/lib/api/payments";
import { attempt } from "@/lib/attempt";
import { useT } from "@/i18n/useT";

export function CapitalPanel({ placeId, initial }: { placeId: string; initial: PlacePayments }) {
  const t = useT();
  const router = useRouter();
  const currency = initial.currency ?? "MXN";
  const { can_edit: canEdit } = initial;
  const [error, setError] = useState<string | null>(null);
  const [special, setSpecial] = useState<SpecialPayments | null>(initial.special);
  const [signed, setSigned] = useState(initial.contract?.signed ?? false);
  const lines = special?.lines ?? [];

  async function refetch(): Promise<PlacePayments | null> {
    const r = await attempt(getPlacePayments(placeId));
    if (!r.ok) return null;
    setSpecial(r.data.special);
    if (r.data.contract) setSigned(r.data.contract.signed);
    // The bar is the page's (./CommercePage), read on the server.
    router.refresh();
    return r.data;
  }

  const flow = useCreditLines({ placeId, lines, catalog: special?.catalog ?? null, refetch, onPageError: setError, special: true });
  if (!special) return null;
  const rowCase = creditLineCase({
    canEdit,
    limit: specialLimit(special),
    lines,
    catalog: special.catalog,
    currency,
    agreementSigned: signed,
    formatDay: day,
    t,
    special: true,
  });
  // The row points at Account's agreement by its anchor: from here it needs the page too.
  const { link } = rowCase;
  const row = link?.href.startsWith("#") ? { ...rowCase, link: { ...link, href: commerceHref(placeId, "setup", link.href.slice(1)) } } : rowCase;
  return (
    <>
      <Card className="flex flex-col overflow-hidden p-0 sm:p-0">
        <ul className="divide-hairline divide-y">
          <CreditLineRow rowCase={row} flow={flow} special />
        </ul>
        <CreditLinesTable lines={lines} special />
      </Card>
      {flow.open && special.catalog ? <CreditLineRequestDialog catalog={special.catalog} currency={currency} lines={lines} flow={flow} special /> : null}
      {error ? (
        <p role="alert" className={cn(ERROR_BOX_CLASS, "bg-card sticky bottom-4 z-40 text-ds-subhead break-words shadow-ds-card")}>
          {error}
        </p>
      ) : null}
      {!canEdit ? <p className="text-muted-foreground px-1 text-ds-subhead">{t("credit.ownerOnly")}</p> : null}
    </>
  );
}
