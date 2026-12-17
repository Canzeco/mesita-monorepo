"use client";

// Premier, a plan page (MESITA-6297, MESITA-6553): Free · Premier, side
// by side where the page has room, stacked where it doesn't (MESITA-7106,
// Pato 2026-12-15: "keep two columns"; Max is not sold or shown,
// MESITA-6696), no numbers on top (MESITA-6662, Pato: "don't show
// analytics on premier"), each with its price, its perks and its button.
// Free is white; Premier is the dark card (#141414) with a gold button
// (Pato 2026-12-09: "dark and golden"); the current plan is marked. Nothing is said twice: the header
// says what Premier does, so under the cards there is only the no-refunds line
// (or who buys Premier while this page sells nothing); then, when there are
// any, the Upgrade days, running and queued: a
// table from `sm`, one stacked row each below it, so nothing scrolls
// sideways at 375 px.
// Premier shows a place higher; guests see it with a Premier tag, never a
// multiplier (MESITA-6389).
//
// With genesis_premier_plans on (MESITA-5749; the read carries `shop`) the
// owner manages the plan here: the plan running now and its end date, then
// the Premier card carries the read's offer (Buy, Upgrade for the difference
// with the same end date, Renew), each with the server's
// amount in its currency (moneyLabel) and its period. A button goes to Stripe Checkout
// through business-premier-start; on return (`?refill=`) the page polls the
// read until the purchase settles. An editor reads the plan and the counts
// and no button. Off, the page reads as before: read-only, guests upgrade the
// place from the Mesita app.
//
// With genesis_partners on too (MESITA-5763; the read's `partner_codes`) an
// optional Partner code field sits under the plans. The code is upper-cased
// as typed and checked after a pause (business-partner-code-check, for this
// place): a valid one shows a tick and the discount, and every plan shows
// the server's price with a code (`with_code_cents`) beside the struck list
// price; a wrong one says why. While a typed code is unchecked or wrong no
// button leads to Stripe. The start sends the code and the server checks it
// again.
//
// The place keeps its code (MESITA-6554, Pato 2026-12-09: "not being required
// to input code every time"): the first code that checks valid here is saved
// for the place (business-partner-code-check with save), and from then on the
// field gives way to a strip in the same card: the code, a green "20% off"
// box, Change and Remove. Premier says "20% off with your saved code" and
// show the code's price; every Buy, Upgrade and Renew sends it, and the start
// checks it again (the server also applies it by itself when the owner sends
// none). A saved code that stopped working says why in the strip and keeps
// the buttons off until it is changed or removed. Change opens the field
// (Cancel goes back); Remove stops future discounts only.
//
// Off, the read's `catalog` (MESITA-6246, Pato: "show, no buy button") prices
// the same Premier card, which says guests buy it in the Mesita app. No
// button: a place is never billed (MESITA-5423).
//
// With premier_subscriptions on (MESITA-6473; the read's `subscriptions`)
// Premier is a yearly Stripe subscription: the Premier card carries Subscribe
// to Premier for the owner while none runs (the same
// business-premier-start, which opens a subscription Checkout), and the
// running one shows in its own card: tier, renewal date, the yearly price,
// who pays, the renewal toggle (business-premier-renewal, MESITA-6468; back
// on only for the owner who pays), Upgrade to Max when the server still
// offers it to the owner who pays a level-1 plan (prorated,
// business-premier-start with tier 2) and Manage card and invoices (Stripe's
// Customer Portal, business-premier-portal-start). No downgrade: Max to
// Premier is renewal off, then Premier once it ends.
//
// Every level, date, amount and count is the server's (business-premier-get).
// Sentences read from the console catalogs (premier.*); buttons, labels and
// the plan names stay English (Spanglish by design, docs/brand/type-and-voice.md Voice).
// The no-refunds line is the configured one, in the reader's language.

import { useEffect, useState } from "react";
import { getPremier, type PlacePremier } from "@/lib/api/premier";
import { LoadFailed } from "@/components/shell/Page";
import { HeaderActions } from "@/components/shell/HeaderActions";
import { useLanguage, useT } from "@/i18n/useT";
import { day } from "@/lib/format";
import { placeTabHref } from "@/lib/routes";
import { levelOf } from "./premier-plans";
import { PlanTiers } from "./PlanTiers";
import { SubscriptionCard } from "./SubscriptionCard";
import { UpgradesCard } from "./UpgradesCard";

/** Purchase statuses still moving: the page keeps reading until they settle. */
const SETTLING = new Set(["open", "paid"]);
const POLL_MS = 2500;
const POLL_TRIES = 24;

export function PremierPanel({
  placeId,
  sessionId,
  flowId = null,
  data: initial,
  loadError,
}: {
  placeId: string;
  sessionId: string | null;
  /** The upgrade flow (MESITA-6467), carried to business-premier-start. */
  flowId?: string | null;
  data: PlacePremier | null;
  loadError: string | null;
}) {
  const t = useT();
  const { language } = useLanguage();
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

  // A failed read: the kit's LoadFailed, as on every Business page
  // (MESITA-5802, MESITA-5811).
  if (!data) {
    return <LoadFailed title={t("premier.loadError")} message={loadError} retryHref={placeTabHref(placeId, "premier")} />;
  }

  const level = levelOf(data.level);
  // With subscriptions on the packs are not sold: the subscription card and
  // the Subscribe buttons stand in for the shop (MESITA-6473).
  const shop = data.subscriptions ? null : data.shop;
  const sells = shop != null || data.subscriptions;

  // A plan page (MESITA-6297, Pato 2026-12-07: "this doesn't look like some
  // subscription tier you can get"): Free · Premier, full width, the current
  // one marked, then the Upgrades.
  // The plan running now, said in the header too (MESITA-6781).
  const until = level > 0 ? data.upgrades.filter((u) => levelOf(u.tier) === level).map((u) => u.ends_at).sort().at(-1) : undefined;
  return (
    <div className="flex flex-col gap-4 sm:gap-6">
      {until ? (
        <HeaderActions>
          <span className="border-border text-foreground inline-flex h-11 items-center rounded-full border px-5 text-sm font-semibold tabular-nums">
            {t("premier.until", { date: day(until, undefined, language) })}
          </span>
        </HeaderActions>
      ) : null}
      {data.subscription ? (
        <SubscriptionCard placeId={placeId} sub={data.subscription} onChanged={(next) => setData({ ...data, subscription: next })} />
      ) : null}
      {sessionId && data.subscriptions && !data.subscription ? (
        <p className="bg-muted/60 rounded-xl px-3.5 py-2.5 text-sm" role="status">{t("premier.sub.waiting")}</p>
      ) : null}

      <PlanTiers
        placeId={placeId}
        flowId={flowId}
        level={level}
        catalog={data.catalog}
        shop={shop}
        subscriptions={data.subscriptions}
        subscribed={data.subscription != null}
        owner={data.role === "owner"}
        editor={data.role === "editor" || data.role === "viewer"}
        polling={polling}
        gaveUp={gaveUp}
        footnote={sells ? null : t("premier.aboutGuests")}
      />

      {data.upgrades.length > 0 ? <UpgradesCard data={data} /> : null}
    </div>
  );
}
