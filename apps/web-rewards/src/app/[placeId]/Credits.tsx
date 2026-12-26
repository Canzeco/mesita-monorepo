"use client";

import { moneyLabel } from "@mesita/place-profile/lib/money";
import Link from "next/link";
import { useEffect, useState } from "react";
import { useT } from "@/i18n/I18nProvider";
import { readHereAgain } from "@/lib/api";
import type { Here } from "@/lib/bill";

/** The guest's credits at this place and, with `pay`, the way to pay a bill.
 *  Nothing shows where Pay Bill is not offered here, or on a failed read: the
 *  card above never waits for it. */
export function Credits({ placeId, pay }: { placeId: string; pay?: boolean }) {
  const t = useT();
  const [here, setHere] = useState<Here | null>(null);
  useEffect(() => {
    let alive = true;
    void readHereAgain(placeId).then((h) => {
      if (alive) setHere(h);
    });
    return () => {
      alive = false;
    };
  }, [placeId]);
  if (!here?.pay) return null;
  return (
    <div className="actions">
      {here.credits.map((c) => (
        <div className="stack" key={c.currency}>
          <p className="strong">{t("pay.creditsHere", { amount: moneyLabel(c.spendable_cents, c.currency) })}</p>
          {c.pending_cents > 0 && <p className="foot">{t("pay.pending", { amount: moneyLabel(c.pending_cents, c.currency) })}</p>}
        </div>
      ))}
      {pay && <Link className="go" href={`/${placeId}/pay`}>{t("pay.open")}</Link>}
    </div>
  );
}
