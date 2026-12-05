"use client";

// Admin › Offers › Voucher prices (MESITA-5586, Pato 2026-12-04, Genesis B1:
// "the four prices are global configuration, editable without a deploy").
// A voucher's price in a currency is that currency's BASE times the
// voucher's MULTIPLIER; both live on the package row (cashback_defaults,
// MESITA-5551) and are saved for every place at once through
// admin-cashback-defaults-save. The rules are the server's (the ranges,
// Small ≤ Medium ≤ Big, and no price above Stripe's charge limit);
// `voucherPriceErrors` only names them beside the number before a save, from
// the limits the server sent, and the server's `invalid_prices` sentence is
// shown as is. A save asks first with old → new for each price and the "I
// will update the landing" tick: the landing prints prices too. A voucher
// already bought keeps its price; a guest with the page open is shown the
// new price before paying (409 price_changed).
// MESITA-5634: the save carries the stamp of the prices this page read
// (`price_stamp`); when another admin saved since, the server writes nothing
// and the card says to reload. A base is at least Stripe's minimum charge for
// its currency. The currencies read MXN, USD, CAD, before and after a save.

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { TagIcon } from "@phosphor-icons/react";
import { money } from "@/lib/format";
import { Button, ConfirmDialog, Notice, NumberCell, SectionCard, Switch, TBody, THead, Table, Td, Th, Tr } from "@/components/admin-ui";
import { saveVoucherPrices } from "./actions";
import {
  PRICE_MULT_FIELDS,
  PRICE_MULT_NAME,
  baseMinCents,
  priceCurrencies,
  priceLimitsText,
  samePrices,
  voucherPriceErrors,
  type VoucherPriceConfig,
  type VoucherPriceLimits,
} from "./package-rules";

/** The prices one configuration makes: "Small · MXN" and its cents. */
function pricesOf(c: VoucherPriceConfig): { key: string; label: string; currency: string; cents: number }[] {
  return priceCurrencies(c).flatMap((cur) =>
    PRICE_MULT_FIELDS.map((f) => ({
      key: `${cur}:${f}`,
      label: `${PRICE_MULT_NAME[f]} · ${cur.toUpperCase()}`,
      currency: cur,
      cents: c.voucher_base_cents[cur] * c[f],
    })),
  );
}

export function VoucherPricesCard({ initial, limits, stamp: initialStamp }: { initial: VoucherPriceConfig | null; limits: VoucherPriceLimits | null; stamp: string | null }) {
  const router = useRouter();
  const [saved, setSaved] = useState<VoucherPriceConfig | null>(initial);
  const [draft, setDraft] = useState<VoucherPriceConfig | null>(initial);
  // The stamp of the prices `saved` holds: the load's, then each save's own.
  const [stamp, setStamp] = useState<string | null>(initialStamp);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const [asking, setAsking] = useState(false);
  const [landingTicked, setLandingTicked] = useState(false);
  const [pending, start] = useTransition();

  const ready = !!draft && !!saved && !!limits;
  const dirty = ready && !samePrices(draft, saved);
  const ruleErrors = ready ? voucherPriceErrors(draft, limits) : {};
  const broken = Object.keys(ruleErrors).length > 0;

  const save = () =>
    start(async () => {
      if (!draft) return;
      if (!landingTicked) return setError("Tick “I will update the landing” first.");
      setError(null);
      setDone(false);
      const r = await saveVoucherPrices(draft, stamp);
      if (!r.ok) return setError(r.error);
      setSaved(r.price_config);
      setStamp(r.price_stamp);
      setDraft(r.price_config);
      setAsking(false);
      setLandingTicked(false);
      setDone(true);
      // The tables below print the prices the server computes: read them again.
      router.refresh();
    });

  return (
    <SectionCard
      icon={<TagIcon aria-hidden />}
      title="Voucher prices"
      subtitle="The same prices at every place. A voucher's price is its currency's base price times the voucher's multiplier. A change applies at the next read; vouchers already bought keep their price."
    >
      {!draft || !saved || !limits ? (
        <Notice className="mt-4">Couldn&apos;t load the stored prices. Reload to edit them.</Notice>
      ) : (
        <div className="mt-4 flex flex-col gap-3">
          {/* Six columns: on a phone the table scrolls inside the card with the
              currency pinned, never the page. */}
          <Table className="min-w-[640px]" data-admin-voucher-base>
            <THead>
              <Tr>
                <Th sticky>Currency</Th>
                <Th numeric>Base price</Th>
                {PRICE_MULT_FIELDS.map((f) => (
                  <Th key={f} numeric>
                    {PRICE_MULT_NAME[f]}
                  </Th>
                ))}
              </Tr>
            </THead>
            <TBody>
              {priceCurrencies(draft).map((cur) => (
                <Tr key={cur} data-price-base={cur}>
                  <Td sticky className="font-semibold">
                    {cur.toUpperCase()}
                    {ruleErrors[`base:${cur}`] ? (
                      <span className="text-destructive mt-1 block text-sm font-medium" role="alert" data-price-rule={`base:${cur}`}>
                        {ruleErrors[`base:${cur}`]}
                      </span>
                    ) : null}
                  </Td>
                  <Td numeric>
                    <NumberCell
                      ariaLabel={`${cur.toUpperCase()} base price`}
                      className="ml-auto"
                      decimals
                      value={draft.voucher_base_cents[cur] / 100}
                      min={baseMinCents(cur, limits) / 100}
                      max={limits.base_max_cents / 100}
                      disabled={pending}
                      onChange={(v) => {
                        setDone(false);
                        setDraft({ ...draft, voucher_base_cents: { ...draft.voucher_base_cents, [cur]: Math.round(v * 100) } });
                      }}
                    />
                  </Td>
                  {PRICE_MULT_FIELDS.map((f) => {
                    const cents = draft.voucher_base_cents[cur] * draft[f];
                    return (
                      <Td key={f} numeric className={cents > limits.price_max_cents ? "text-destructive whitespace-nowrap" : "whitespace-nowrap"} data-price={`${cur}:${f}`}>
                        {money(cents, cur)}
                      </Td>
                    );
                  })}
                </Tr>
              ))}
            </TBody>
          </Table>
          {/* Two columns, so it fits a 375 px phone: the rule sits under the name. */}
          <Table data-admin-voucher-mult>
            <THead>
              <Tr>
                <Th>Voucher</Th>
                <Th numeric>Multiplier (1–{limits.mult_max})</Th>
              </Tr>
            </THead>
            <TBody>
              {PRICE_MULT_FIELDS.map((f) => (
                <Tr key={f} data-price-mult={f}>
                  <Td>
                    <span className="font-semibold">{PRICE_MULT_NAME[f]}</span>
                    <span className="text-muted-foreground block text-sm">
                      {f === "welcome_price_mult" ? "A guest's first time at each place, once" : "Small ≤ Medium ≤ Big"}
                    </span>
                    {ruleErrors[f] ? (
                      <span className="text-destructive mt-1 block text-sm font-medium" role="alert" data-price-rule={f}>
                        {ruleErrors[f]}
                      </span>
                    ) : null}
                  </Td>
                  <Td numeric>
                    <NumberCell
                      ariaLabel={`${PRICE_MULT_NAME[f]} multiplier`}
                      className="ml-auto"
                      value={draft[f]}
                      min={1}
                      max={limits.mult_max}
                      disabled={pending}
                      onChange={(v) => {
                        setDone(false);
                        setDraft({ ...draft, [f]: Math.round(v) });
                      }}
                    />
                  </Td>
                </Tr>
              ))}
            </TBody>
          </Table>
          <p className="text-muted-foreground text-sm">{priceLimitsText(priceCurrencies(draft), limits)}</p>
          <div className="flex items-center justify-end gap-3">
            {done && !dirty ? <span className="text-muted-foreground text-sm">Saved. Every place sells at these prices now.</span> : null}
            <Button
              size="sm"
              pending={pending}
              disabled={!dirty || broken}
              onClick={() => {
                setError(null);
                setLandingTicked(false);
                setAsking(true);
              }}
            >
              Save prices
            </Button>
          </div>
          {error && !asking ? <Notice>{error}</Notice> : null}
          <ConfirmDialog
            open={asking}
            title="Change the voucher prices?"
            confirmLabel="Save for every place"
            busy={pending}
            error={error}
            onCancel={() => {
              setAsking(false);
              setError(null);
            }}
            onConfirm={save}
            body={
              <div className="flex flex-col gap-3">
                <p>Applies to every place now. Vouchers already bought keep their price. Update the landing prices too.</p>
                <ul className="flex flex-col gap-1" data-price-diff>
                  {pricesOf(draft)
                    .map((p) => ({ next: p, prev: pricesOf(saved).find((s) => s.key === p.key) }))
                    .filter(({ next, prev }) => !prev || prev.cents !== next.cents)
                    .map(({ next, prev }) => (
                      <li key={next.key} className="tabular-nums">
                        <span className="text-foreground font-semibold">{next.label}</span>: {prev ? money(prev.cents, prev.currency) : "—"} →{" "}
                        {money(next.cents, next.currency)}
                      </li>
                    ))}
                </ul>
                <div className="flex items-center gap-3">
                  <Switch checked={landingTicked} onCheckedChange={setLandingTicked} pending={pending} label="I will update the landing" />
                  <span className="text-foreground">I will update the landing</span>
                </div>
              </div>
            }
          />
        </div>
      )}
    </SectionCard>
  );
}
