"use client";

// Admin › Offers › Prepay preview (Pato, 2026-11-28, MESITA-5158: "first the
// welcome if available, then medium if available, then small if available,
// then big available … add that configuration to decide which item must be
// shown at the top"). Home's card, Search, the Wallet and the place screen
// show ONE voucher: the first in this order that the place sells to the guest.
// NO WELCOME IN THE MVP (MESITA-6212): it is not listed here, but the server
// still wants all four keys once each, so a save puts Welcome back where it
// was stored. One order for every place, saved on the package row
// (cashback_defaults.preview_order) through admin-cashback-defaults-save.
// Read-only until the server sends an order (the minutes after a deploy, before
// the Edge Functions update).

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { ArrowDownIcon, ArrowUpIcon, EyeIcon } from "@phosphor-icons/react";
import { Button, Notice, SectionCard } from "@/components/admin-ui";
import { savePreviewOrder } from "./actions";

const NAME: Record<string, string> = {
  voucher_1000: "Medium",
  voucher_200: "Small",
  voucher_5000: "Big",
};

const HIDDEN = "voucher_welcome";

/** The order shown: the stored one without Welcome. */
const shown = (order: string[] | null) => (order ? order.filter((k) => k !== HIDDEN) : null);

/** The order sent: the shown one with Welcome back at its stored place. */
function withHidden(order: string[], stored: string[]): string[] {
  const at = stored.indexOf(HIDDEN);
  if (at < 0) return order;
  const out = [...order];
  out.splice(Math.min(at, out.length), 0, HIDDEN);
  return out;
}

export function PreviewOrderCard({
  initial,
  bonusBps,
}: {
  /** The saved order, or null when the server sent none (read-only). */
  initial: string[] | null;
  /** Each voucher's bonus now (the package), for "+50%" beside its name. */
  bonusBps: Partial<Record<string, number>>;
}) {
  const router = useRouter();
  // The full stored order (Welcome included), and the shown order's draft.
  const [stored, setStored] = useState<string[] | null>(initial);
  const saved = shown(stored);
  const [draft, setDraft] = useState<string[] | null>(shown(initial));
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const [pending, start] = useTransition();
  const dirty = !!draft && !!saved && draft.join() !== saved.join();
  const move = (i: number, by: -1 | 1) =>
    setDraft((d) => {
      if (!d) return d;
      const next = [...d];
      [next[i], next[i + by]] = [next[i + by], next[i]];
      setDone(false);
      return next;
    });
  const save = () =>
    start(async () => {
      if (!draft || !stored) return;
      setError(null);
      const r = await savePreviewOrder(withHidden(draft, stored));
      if (!r.ok) {
        setError(r.error);
        return;
      }
      setStored(r.preview_order);
      setDraft(shown(r.preview_order));
      setDone(true);
      router.refresh();
    });
  return (
    <SectionCard
      icon={<EyeIcon aria-hidden />}
      title="Prepay preview"
      id="preview-order"
      subtitle="A preview shows the first voucher on sale here, in this order."
    >
      {draft ? (
        <div className="mt-4 flex flex-col gap-3">
          <ol className="divide-border border-border flex flex-col divide-y rounded-xl border" data-admin-preview-order>
            {draft.map((k, i) => (
              <li key={k} className="flex items-center gap-3 px-4 py-2 text-sm" data-preview-voucher={k}>
                <span className="text-muted-foreground w-5 tabular-nums">{i + 1}</span>
                <span className="flex-1 font-medium">
                  {NAME[k] ?? k}
                  {bonusBps[k] != null ? (
                    <span className="text-muted-foreground font-normal tabular-nums"> · +{(bonusBps[k] ?? 0) / 100}% Bonus</span>
                  ) : null}
                </span>
                <Button
                  size="icon"
                  tone="ghost"
                  aria-label={`Move ${NAME[k] ?? k} up`}
                  disabled={i === 0 || pending}
                  onClick={() => move(i, -1)}
                >
                  <ArrowUpIcon aria-hidden className="h-4 w-4" />
                </Button>
                <Button
                  size="icon"
                  tone="ghost"
                  aria-label={`Move ${NAME[k] ?? k} down`}
                  disabled={i === draft.length - 1 || pending}
                  onClick={() => move(i, 1)}
                >
                  <ArrowDownIcon aria-hidden className="h-4 w-4" />
                </Button>
              </li>
            ))}
          </ol>
          <p className="text-muted-foreground text-sm">The first voucher in this order that the guest can buy is shown.</p>
          {error ? <Notice>{error}</Notice> : null}
          <div className="flex items-center justify-end gap-3">
            {done && !dirty ? <span className="text-muted-foreground text-sm">Saved. Every place shows it now.</span> : null}
            <Button size="sm" pending={pending} disabled={!dirty} onClick={save}>
              Save
            </Button>
          </div>
        </div>
      ) : (
        <p className="text-muted-foreground mt-4 text-sm">
          Medium, Small, Big. The order can be changed once the server finishes updating; reload in a few minutes.
        </p>
      )}
    </SectionCard>
  );
}
