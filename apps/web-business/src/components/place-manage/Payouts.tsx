"use client";

// Payouts to your bank (MESITA-4538, Pato: "it must include payments and
// payouts to your bank"). Read live from Stripe after the payments list has
// rendered, so a slow Stripe never holds the page. Its own Older. Its own card,
// the right column beside card payments (MESITA-4564, Pato: "two columns.
// payments left, payouts right").

import { useEffect, useState } from "react";
import Link from "next/link";
import { BankIcon } from "@phosphor-icons/react/dist/ssr";
import { getPayouts } from "@/lib/business-api";
import {
  day,
  money,
  payoutStatus,
  type Payout,
  type PayoutsAnswer,
} from "@/lib/monitor";
import { attempt } from "@/lib/attempt";
import { MonitorCard } from "./MonitorList";
import { PayoutsAnalyticsCard } from "./MonitorAnalytics";

const ROW =
  "grid grid-cols-[32px_minmax(0,1fr)_auto] items-center gap-x-3 px-4 py-2.5 text-sm sm:px-5";

// Stripe's arrival_date is a calendar date at midnight UTC, never a place time.
function PayoutRow({ p }: { p: Payout }) {
  return (
    <li className={ROW}>
      <span className="bg-muted text-muted-foreground grid size-8 place-items-center rounded-full">
        <BankIcon size={16} aria-hidden />
      </span>
      <div className="flex min-w-0 flex-wrap items-center gap-x-2">
        <span className="truncate font-medium">{p.bank ?? "Your bank"}</span>
        <span className="text-muted-foreground text-sm">
          {payoutStatus(p.status)}
          {p.arrival_date
            ? ` · ${p.status === "paid" ? "Arrived" : "Arrives"} ${day(p.arrival_date, "UTC")}`
            : ""}
          {p.failure_message ? ` · ${p.failure_message}` : ""}
        </span>
      </div>
      <p className="font-semibold whitespace-nowrap tabular-nums">
        {money(p.amount_cents, p.currency)}
      </p>
    </li>
  );
}

export function Payouts({ placeId }: { placeId: string }) {
  const [answer, setAnswer] = useState<PayoutsAnswer | null>(null);
  const [rows, setRows] = useState<Payout[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let live = true;
    void attempt(getPayouts(placeId)).then((r) => {
      if (!live) return;
      if (!r.ok) return setError(r.error);
      setAnswer(r.data);
      if (r.data.state === "ok") setRows(r.data.payouts);
    });
    return () => {
      live = false;
    };
  }, [placeId]);

  async function older() {
    if (answer?.state !== "ok" || !answer.next || busy) return;
    setBusy(true);
    setError(null);
    const r = await attempt(getPayouts(placeId, answer.next));
    setBusy(false);
    if (!r.ok) return setError(r.error);
    if (r.data.state !== "ok") return setError(r.data.state);
    const { payouts } = r.data;
    // Later pages carry no analytics: keep the first answer's.
    setAnswer({ ...r.data, analytics: answer.analytics });
    setRows((all) => [...all, ...payouts]);
  }

  // MESITA-5368: the grid above the list, from the first answer only.
  const analytics = answer?.state === "ok" ? answer.analytics : undefined;
  return (
    <>
      {analytics ? <PayoutsAnalyticsCard a={analytics} /> : null}
      <MonitorCard>
        <section className="flex flex-col">
          {answer === null && !error ? (
            <ul
              className="flex flex-col gap-2 px-5 py-4 sm:px-6"
              aria-label="Loading payouts"
            >
              {[0, 1, 2].map((i) => (
                <li
                  key={i}
                  className="bg-muted h-10 animate-pulse rounded-lg"
                />
              ))}
            </ul>
          ) : null}
          {answer?.state === "stripe_error" ? (
            <p className="text-muted-foreground px-5 py-4 text-sm sm:px-6">
              Stripe didn&apos;t answer. Try again.
            </p>
          ) : null}
          {answer?.state === "no_account" ? (
            <p className="text-muted-foreground px-5 py-4 text-sm sm:px-6">
              Connect Stripe on{" "}
              <Link
                href={`/places/${encodeURIComponent(placeId)}/payments`}
                className="font-semibold underline underline-offset-2"
              >
                Offers
              </Link>{" "}
              to get paid to your bank.
            </p>
          ) : null}
          {answer?.state === "ok" ? (
            rows.length === 0 ? (
              <p className="text-muted-foreground px-5 py-4 text-sm sm:px-6">
                No payouts yet.
              </p>
            ) : (
              <ul className="divide-border divide-y">
                {rows.map((p) => (
                  <PayoutRow key={p.id} p={p} />
                ))}
              </ul>
            )
          ) : null}
          {error ? (
            <p className="text-muted-foreground px-5 py-4 text-sm sm:px-6">
              Stripe didn&apos;t answer. Try again.
            </p>
          ) : null}
          {answer?.state === "ok" && answer.next ? (
            <button
              type="button"
              className="text-muted-foreground hover:text-foreground border-border border-t px-5 py-3 text-left text-sm font-semibold sm:px-6"
              disabled={busy}
              onClick={() => void older()}
            >
              {busy ? "Loading…" : "Older"}
            </button>
          ) : null}
        </section>
      </MonitorCard>
    </>
  );
}
