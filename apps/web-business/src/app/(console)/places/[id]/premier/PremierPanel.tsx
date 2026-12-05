"use client";

// Premier. One full-width card says each thing once:
//   · the level guests see now (Pro or Max, the Premier seal), or none;
//   · how often an ad slot showed the place and how often a guest opened it;
//   · the Upgrade days, running and queued, as rows of one table: the level,
//     from, until and where they came from.
// Pro and Max are paid visibility; guests see them marked Ad (package law).
//
// With genesis_premier_plans on (MESITA-5749; the read carries `shop`) the
// owner manages the plan here: the plan running now and its end date, then
// the actions the read offers (Buy Pro, Buy Max, Upgrade to Max for the
// difference with the same end date, Renew), each with the server's amount.
// A button goes to Stripe Checkout through business-premier-start; on return
// (`?refill=`) the page polls the read until the purchase settles. An editor
// reads the plan and the counts and no button. Off, the page reads as before:
// read-only, guests upgrade the place from the Mesita app.
//
// Every level, date, amount and count is the server's (business-premier-get).

import { useEffect, useState } from "react";
import { PremierRosette } from "@mesita/place-profile";
import { getPremier, type PlacePremier, type PremierPack, type PremierShop, startPremier } from "@/lib/business-api";
import { Card } from "@/components/shell/Page";
import { day } from "@/lib/format";
import { REFILL_ORIGIN } from "@/lib/premier-origin";
import { CTA_BUTTON_CLASS, ERROR_BOX_CLASS } from "@/lib/ui-classes";
import { cn } from "@/lib/utils";

/** The level's name and the visibility it gives, in the guest Upgrade's
 *  words (MESITA-3910). Index = Premier level. */
const LEVEL_NAME = ["No Premier", "Pro", "Max"] as const;
const LEVEL_VISIBILITY = ["Organic visibility", "High visibility boost", "Max visibility boost"] as const;

const levelOf = (n: number) => (n === 1 || n === 2 ? n : 0);

/** Why the server would not sell a plan now, in the owner's words. A code
 *  missing here hides the plan (downgrade: Pro can't replace a running Max;
 *  owner_only: the editor line says it once). */
const REFUSED: Record<string, string> = {
  archived: "This place is closed on Mesita.",
  unlisted: "This place is hidden on Mesita right now.",
  paid_higher: "The place's plan is already higher.",
  cap_reached: "A year of days is queued already.",
  upgrade_needed: "Moving Pro to Max isn't open yet.",
  no_pro: "Pro has ended; reload to see the plans.",
  in_progress: "A payment for this plan is already open. Try again in a few minutes.",
  stripe_unavailable: "Payments are not available right now.",
  not_available: "Buying Premier here isn't available yet.",
  owner_only: "Only the owner manages the plan.",
};

const OWNER_ONLY_LINE = "Only the owner manages the plan.";

/** Purchase statuses still moving: the page keeps reading until they settle. */
const SETTLING = new Set(["open", "paid"]);
const POLL_MS = 2500;
const POLL_TRIES = 24;

function money(cents: number, currency: string): string {
  try {
    return new Intl.NumberFormat("en-US", { style: "currency", currency: currency.toUpperCase() }).format(cents / 100);
  } catch {
    return `${(cents / 100).toFixed(2)} ${currency.toUpperCase()}`;
  }
}

/** The button's words and the line under it, from the server's kind. */
function packLabel(p: PremierPack): { action: string; detail: string } {
  const name = LEVEL_NAME[p.tier];
  const price = money(p.price_cents, p.currency);
  const until = p.ends_at ? day(p.ends_at) : "";
  switch (p.kind) {
    case "upgrade":
      return { action: `Upgrade to ${name}`, detail: `${price}, the difference · same end date, ${until}` };
    case "renew":
      return { action: `Renew ${name}`, detail: until ? `${price} · until ${until}` : price };
    default:
      return { action: `Buy ${name}`, detail: until ? `${price} · until ${until}` : `${price} · ${p.days} days` };
  }
}

// THE PREMIER TAG, as guests see it (Pato, 2026-11-29, MESITA-5173: "premier
// is yellow now, not red"): the consumer app's gold, a 1px black border and
// a black rosette (place-profile's profile-summary, MESITA-5095).
function Seal() {
  return (
    <span className="inline-flex h-7 items-center gap-1.5 rounded-full border border-[#141414] bg-[#E9C46A] px-2.5 text-sm font-medium text-neutral-950">
      <PremierRosette decorative className="h-4 w-4" fill="#141414" check="#fff" />
      Premier
    </span>
  );
}

export function PremierPanel({
  placeId,
  sessionId,
  data: initial,
  loadError,
}: {
  placeId: string;
  sessionId: string | null;
  data: PlacePremier | null;
  loadError: string | null;
}) {
  // Checkout's return: read again until the purchase leaves open/paid, then
  // drop `?refill=` so a reload doesn't ask about it again.
  const firstStatus = initial?.shop?.purchase?.status;
  const [data, setData] = useState(initial);
  const [polling, setPolling] = useState(Boolean(sessionId && firstStatus && SETTLING.has(firstStatus)));
  const [gaveUp, setGaveUp] = useState(false);

  useEffect(() => {
    if (!sessionId) return;
    if (!firstStatus || !SETTLING.has(firstStatus)) {
      window.history.replaceState(null, "", window.location.pathname);
      return;
    }
    let stopped = false;
    let tries = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const tick = async () => {
      if (stopped) return;
      tries += 1;
      const res = await getPremier(placeId, sessionId);
      if (stopped) return;
      if (res.ok) setData(res.data);
      const status = res.ok ? res.data.shop?.purchase?.status : undefined;
      if (status && !SETTLING.has(status)) {
        setPolling(false);
        window.history.replaceState(null, "", window.location.pathname);
        return;
      }
      if (tries >= POLL_TRIES) {
        setPolling(false);
        setGaveUp(true);
        return;
      }
      timer = setTimeout(tick, POLL_MS);
    };
    timer = setTimeout(tick, POLL_MS);
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [placeId, sessionId, firstStatus]);

  if (!data) {
    return (
      <Card>
        <p className="font-semibold">Premier didn&apos;t load.</p>
        <p className="text-muted-foreground mt-1 text-sm">{loadError}</p>
      </Card>
    );
  }

  const level = levelOf(data.level);
  const shown = data.ads.impressions;
  const opened = data.ads.taps;
  const shop = data.shop;

  return (
    <div className="flex flex-col gap-3">
      <Card className="overflow-hidden p-0 sm:p-0">
        <div className="px-5 py-5 sm:px-6">
          <p className="font-display flex flex-wrap items-center gap-2 text-2xl font-semibold tracking-tight">
            {level > 0 ? `${LEVEL_NAME[level]} · ${LEVEL_VISIBILITY[level]}` : LEVEL_VISIBILITY[0]}
            {level > 0 ? <Seal /> : null}
          </p>
          {shop ? (
            <p className="text-muted-foreground mt-1 text-sm">
              {shop.plan ? `${LEVEL_NAME[shop.plan.tier]} until ${day(shop.plan.ends_at)}.` : "No plan running."}{" "}
              Pro and Max put this place in ad slots, marked Ad.
            </p>
          ) : (
            <p className="text-muted-foreground mt-1 text-sm">
              Guests can upgrade this place to Pro or Max from the Mesita app. Mesita never charges the place for it.
            </p>
          )}
          {level > 0 || shown > 0 || opened > 0 ? (
            <p className="text-muted-foreground mt-1 text-sm">
              Shown {shown.toLocaleString("en-US")} times · Opened {opened.toLocaleString("en-US")} times
            </p>
          ) : null}
        </div>

        {shop ? (
          <PlanActions
            placeId={placeId}
            shop={shop}
            editor={data.role === "editor"}
            polling={polling}
            gaveUp={gaveUp}
          />
        ) : null}

        {data.upgrades.length > 0 ? (
          <div className="border-border overflow-x-auto border-t">
            <table className="w-full border-collapse text-sm">
              <thead>
                <tr className="text-muted-foreground bg-muted/40 text-left">
                  <th scope="col" className="px-5 py-2.5 font-normal sm:px-6">Upgrade</th>
                  <th scope="col" className="px-3 py-2.5 font-normal">From</th>
                  <th scope="col" className="px-3 py-2.5 font-normal">Until</th>
                  <th scope="col" className="px-5 py-2.5 font-normal sm:px-6">From whom</th>
                </tr>
              </thead>
              <tbody className="divide-border divide-y">
                {data.upgrades.map((u) => (
                  <tr key={`${u.starts_at}-${u.ends_at}-${u.tier}`}>
                    <td className="px-5 py-3 font-semibold sm:px-6">{LEVEL_NAME[levelOf(u.tier)]}</td>
                    <td className="px-3 py-3 tabular-nums">{day(u.starts_at)}</td>
                    <td className="px-3 py-3 tabular-nums">{day(u.ends_at)}</td>
                    <td className="px-5 py-3 sm:px-6">
                      {/* With plans on the owner buys too, and the read says only "a purchase". */}
                      {shop && u.origin === "guest" ? "Bought" : REFILL_ORIGIN[u.origin] ?? REFILL_ORIGIN.mesita}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="text-muted-foreground border-border border-t px-5 py-4 text-sm sm:px-6">
            {shop
              ? "No Upgrade now. An Upgrade is a level for a set time, bought or given by Mesita."
              : "No Upgrade now. An Upgrade is a level for a set time, bought by a guest or given by Mesita."}
          </p>
        )}
      </Card>
    </div>
  );
}

/** The owner's buttons, or the editor's one line; the purchase just returned
 *  from Checkout; the no-refunds line under the buttons. */
function PlanActions({
  placeId,
  shop,
  editor,
  polling,
  gaveUp,
}: {
  placeId: string;
  shop: PremierShop;
  editor: boolean;
  polling: boolean;
  gaveUp: boolean;
}) {
  const [busy, setBusy] = useState<1 | 2 | null>(null);
  const [error, setError] = useState<string | null>(null);

  // A reader the server refuses every plan as owner_only (an editor, or a
  // seat that may not buy) reads one line and no button.
  const ownerOnly = editor || (shop.packs.length > 0 && shop.packs.every((p) => p.code === "owner_only"));
  const offered = shop.packs.filter((p) => p.available);
  const refused = shop.packs.filter((p) => !p.available && p.code && p.code !== "owner_only" && p.code !== "downgrade" && REFUSED[p.code]);

  async function buy(tier: 1 | 2) {
    setBusy(tier);
    setError(null);
    const res = await startPremier(placeId, tier, `${window.location.origin}/places/${placeId}/premier`);
    if (res.ok) {
      window.location.assign(res.data.url);
      return;
    }
    setBusy(null);
    setError((res.code && REFUSED[res.code]) || res.error);
  }

  const purchase = shop.purchase;

  return (
    <div className="border-border border-t px-5 py-4 sm:px-6">
      {purchase ? (
        <p className="mb-3 text-sm font-medium" role="status" aria-live="polite">
          {purchase.line}
          {polling ? " · checking…" : null}
          {gaveUp ? " · this can take a minute; reload to check again." : null}
        </p>
      ) : purchase === null ? (
        <p className="text-muted-foreground mb-3 text-sm" role="status">
          That payment isn&apos;t one of yours at this place.
        </p>
      ) : null}

      {ownerOnly ? (
        <p className="text-muted-foreground text-sm">{OWNER_ONLY_LINE}</p>
      ) : (
        <>
          {offered.length > 0 ? (
            <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap">
              {offered.map((p) => {
                const { action, detail } = packLabel(p);
                return (
                  <button
                    key={p.tier}
                    type="button"
                    onClick={() => buy(p.tier)}
                    disabled={busy !== null || polling}
                    className={cn(CTA_BUTTON_CLASS, "w-full flex-col items-start gap-0 rounded-2xl text-left disabled:opacity-60 sm:w-auto")}
                  >
                    <span>{busy === p.tier ? "Opening checkout…" : action}</span>
                    <span className="text-xs font-normal opacity-80">{detail}</span>
                  </button>
                );
              })}
            </div>
          ) : null}
          {refused.map((p) => (
            <p key={p.tier} className="text-muted-foreground mt-2 text-sm">
              {LEVEL_NAME[p.tier]}: {REFUSED[p.code ?? ""]}
            </p>
          ))}
          {error ? <p className={`${ERROR_BOX_CLASS} mt-3`}>{error}</p> : null}
          {shop.no_refund?.en ? <p className="text-muted-foreground mt-3 text-xs">{shop.no_refund.en}</p> : null}
        </>
      )}
    </div>
  );
}
