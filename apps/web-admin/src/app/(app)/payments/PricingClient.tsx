"use client";

// Admin › Pricing's boxes (MESITA-6354), under the page's one Save
// (MESITA-7452), through admin-pricing-save. Small, Medium and Big save
// together, in one call: the server refuses a Small above the Medium or a
// Medium above the Big, so raising them one at a time would be refused. The
// three price boxes share a stamp; another admin's save makes it stale (409,
// reload).
// Only what can change has a box (MESITA-7271): the three vouchers that sell
// (MESITA-8092: Medium has its box back), the price to add a
// place and Premier. Mesita's fee and the balance limit sizes are fixed in code.

import { type RefObject, useRef, useState } from "react";
import { CoinsIcon, StorefrontIcon, TrendUpIcon } from "@phosphor-icons/react";
import { moneyLabel } from "@mesita/place-profile/lib/money";
import { SectionCard, Table, TBody, Td, TextField, Th, THead, Tr, usePageSave } from "@/components/admin-ui";
import { savePlatformPrice, saveVoucher } from "./pricing-actions";
import {
  bonusCents,
  centsText,
  type CountryPrices,
  pctText,
  type PlatformKey,
  type Pricing,
  SOLD_VOUCHERS,
  type PricedVoucher,
  toBps,
  toCents,
  VOUCHER_NAME,
} from "./pricing-rules";

export function PricingClient({ initial }: { initial: Pricing }) {
  const [platform, setPlatform] = useState(initial.platform);
  const platformStamp = useRef(initial.platform_stamp);
  const shared = { pricing: initial, saved: platform, stampRef: platformStamp, onSaved: setPlatform };

  return (
    <>
      <VoucherBoxes pricing={initial} />
      <PriceBox k="place_create_cents" title="Price to add a place · US$" name="Add a place" icon={<StorefrontIcon aria-hidden />} {...shared} />
      {/* MESITA-6818: Premier is one plan (MESITA-6696), stored in
          premier_pro_cents. Max is retired: no box, and admin-pricing-save
          refuses premier_max_cents. */}
      <PriceBox k="premier_pro_cents" title="Premier · US$ a year" name="Premier" icon={<TrendUpIcon aria-hidden />} {...shared} />
    </>
  );
}

// ── The vouchers ────────────────────────────────────────────────────

type Draft = { prices: Record<string, string>; bonus: string };

function draftOf(saved: Pricing["vouchers"], voucher: PricedVoucher, currencies: readonly string[]): Draft {
  return {
    prices: Object.fromEntries(currencies.map((c) => [c, centsText(saved.prices[c]?.[voucher] ?? 0)])),
    bonus: pctText(saved.bonus_bps[voucher]),
  };
}

function voucherProblem(draft: Draft, currencies: readonly string[], limits: Pricing["limits"]): string | null {
  for (const c of currencies) {
    const v = toCents(draft.prices[c] ?? "");
    const name = c.toUpperCase();
    if (v === null) return `Write the ${name} price as a number, like 1000 or 1000.50.`;
    const min = limits.voucher_price_min_cents[c] ?? 1;
    if (v < min) return `The ${name} price must be at least ${moneyLabel(min, c)}, Stripe's minimum charge.`;
    if (v > limits.voucher_price_max_cents) return `The ${name} price must be at most ${moneyLabel(limits.voucher_price_max_cents, c)}.`;
  }
  const bonus = toBps(draft.bonus);
  if (bonus === null) return "Write the bonus as a percent, like 15.";
  if (bonus > limits.bonus_max_bps) return `The bonus must be at most ${pctText(limits.bonus_max_bps)}%.`;
  return null;
}

function VoucherBoxes({ pricing }: { pricing: Pricing }) {
  const currencies = pricing.currencies.map((c) => c.code);
  const [saved, setSaved] = useState(pricing.vouchers);
  const stamp = useRef(pricing.voucher_stamp);
  const all = (from: Pricing["vouchers"]) => Object.fromEntries(SOLD_VOUCHERS.map((k) => [k, draftOf(from, k, currencies)])) as Record<PricedVoucher, Draft>;
  const [drafts, setDrafts] = useState(() => all(pricing.vouchers));

  const changed = SOLD_VOUCHERS.map((k) => {
    const d = drafts[k];
    const prices = currencies
      .map((c) => ({ c, from: saved.prices[c]?.[k] ?? 0, to: toCents(d.prices[c] ?? "") }))
      .filter((p) => p.to !== p.from);
    const bonus = toBps(d.bonus);
    return { k, prices, bonus: bonus === saved.bonus_bps[k] ? null : { from: saved.bonus_bps[k], to: bonus } };
  }).filter((v) => v.prices.length > 0 || v.bonus);
  const problems = SOLD_VOUCHERS.map((k) => ({ k, problem: voucherProblem(drafts[k], currencies, pricing.limits) }));
  const bad = problems.find((p) => p.problem);

  const saving = usePageSave("Vouchers", {
    dirty: changed.length > 0,
    problem: bad ? `${VOUCHER_NAME[bad.k]}. ${bad.problem}` : null,
    confirm:
      changed.length > 0 ? (
        <div className="space-y-ds-sm text-ds-subhead">
          <ul className="list-disc pl-ds-xl tabular-nums">
            {changed.flatMap(({ k, prices, bonus }) => [
              ...prices.map(({ c, from, to }) => (
                <li key={`${k}-${c}`}>
                  {VOUCHER_NAME[k]}, {c.toUpperCase()}: {moneyLabel(from, c)} → {to === null ? "—" : moneyLabel(to, c)}
                </li>
              )),
              ...(bonus
                ? [
                    <li key={`${k}-bonus`}>
                      {VOUCHER_NAME[k]}, bonus: {pctText(bonus.from)}% → {bonus.to === null ? "—" : pctText(bonus.to)}%
                    </li>,
                  ]
                : []),
            ])}
          </ul>
          <p>Every place sells them at this price from the next purchase; vouchers already bought keep theirs.</p>
        </div>
      ) : null,
    save: async () => {
      const sent = changed.map(({ k }) => k);
      const r = await saveVoucher(
        {
          prices: Object.fromEntries(currencies.map((c) => [c, Object.fromEntries(sent.map((k) => [k, toCents(drafts[k].prices[c] ?? "") as number]))])),
          bonus_bps: Object.fromEntries(sent.map((k) => [k, toBps(drafts[k].bonus) as number])),
        },
        stamp.current,
      );
      if (!r.ok) return r;
      stamp.current = r.voucher_stamp;
      setSaved(r.vouchers);
      setDrafts(all(r.vouchers));
      return { ok: true };
    },
    discard: () => setDrafts(all(saved)),
  });

  const edit = (k: PricedVoucher, next: Partial<Draft>) => setDrafts((d) => ({ ...d, [k]: { ...d[k], ...next } }));
  return SOLD_VOUCHERS.map((k) => {
    const name = VOUCHER_NAME[k];
    const draft = drafts[k];
    const bonus = toBps(draft.bonus);
    const problem = problems.find((p) => p.k === k)?.problem;
    return (
      <SectionCard key={k} icon={<CoinsIcon aria-hidden />} title={`${name} voucher`}>
        <Table>
          <THead>
            <Tr>
              <Th>Currency</Th>
              <Th>Price</Th>
              <Th>Bonus</Th>
              <Th>Guest gets</Th>
            </Tr>
          </THead>
          <TBody>
            {pricing.currencies.map(({ code, country }) => {
              const p = toCents(draft.prices[code] ?? "");
              const b = p !== null && bonus !== null ? bonusCents(p, bonus) : null;
              return (
                <Tr key={code}>
                  <Td>
                    {code.toUpperCase()} <span className="text-ds-muted">· {country}</span>
                  </Td>
                  <Td>
                    <TextField
                      aria-label={`${name} price in ${code.toUpperCase()}`}
                      inputMode="decimal"
                      className="max-w-40"
                      value={draft.prices[code] ?? ""}
                      disabled={saving}
                      onChange={(v) => edit(k, { prices: { ...draft.prices, [code]: v } })}
                    />
                  </Td>
                  <Td className="tabular-nums">{b === null ? "—" : moneyLabel(b, code)}</Td>
                  <Td className="tabular-nums">{p === null || b === null ? "—" : moneyLabel(p + b, code)}</Td>
                </Tr>
              );
            })}
          </TBody>
        </Table>
        <div className="mt-ds-lg">
          <TextField
            label="Bonus (%)"
            inputMode="decimal"
            className="max-w-40"
            value={draft.bonus}
            disabled={saving}
            onChange={(v) => edit(k, { bonus: v })}
          />
        </div>
        {problem ? <p className="text-ds-danger mt-ds-sm text-ds-subhead">{problem}</p> : null}
      </SectionCard>
    );
  });
}

// ── One price per product (MESITA-6388) ─────────────────────────────

function PriceBox({
  k,
  title,
  name,
  icon,
  pricing,
  saved,
  stampRef,
  onSaved,
}: {
  k: PlatformKey;
  title: string;
  /** How the page's Save calls it. */
  name: string;
  icon: React.ReactNode;
  pricing: Pricing;
  saved: Pricing["platform"];
  /** Both price boxes save against one stamp, read when a save goes out. */
  stampRef: RefObject<string>;
  onSaved: (p: Pricing["platform"]) => void;
}) {
  const [text, setText] = useState(centsText(saved[k].default));
  // MESITA-6460: the Stripe Price this price charges; a save makes it.
  const [stripePrice, setStripePrice] = useState(pricing.stripe_prices?.[k] ?? null);
  const { platform_price_min_cents: min, platform_price_max_cents: max } = pricing.limits;

  const built = ((): { prices: CountryPrices; problem?: undefined } | { problem: string; prices?: undefined } => {
    const v = toCents(text);
    if (v === null) return { problem: "Write the price as a number, like 10 or 9.99." };
    if (v < min || v > max) return { problem: `The price must be between ${moneyLabel(min, "usd")} and ${moneyLabel(max, "usd")}.` };
    return { prices: { default: v } };
  })();
  const dirty = built.prices?.default !== saved[k].default;
  // Left to save with no edit: a stored price with a country of its own
  // (before MESITA-6388), which a save writes as the one price, and a price
  // with no Stripe Price for its amount, which a save makes (MESITA-6460).
  // An unread list (null) offers nothing.
  const stripeMissing = pricing.stripe_prices != null && stripePrice?.unit_amount_cents !== saved[k].default;
  const due = !dirty && (Object.keys(saved[k]).length !== 1 || stripeMissing);
  const stripeMode = pricing.stripe_livemode ? "live" : "test";

  const saving = usePageSave(name, {
    dirty,
    due,
    problem: built.problem,
    confirm: dirty && built.prices ? (
      <div className="space-y-ds-sm text-ds-subhead">
        <p className="tabular-nums">
          {name}: {moneyLabel(saved[k].default, "usd")} → {moneyLabel(built.prices.default, "usd")}, in every country.
        </p>
        <p>The next checkout charges this; one already started keeps its own. Saving makes this price in Stripe.</p>
      </div>
    ) : null,
    save: async () => {
      if (!built.prices) return { ok: false, error: built.problem };
      const r = await savePlatformPrice(k, built.prices, stampRef.current);
      if (!r.ok) return r;
      stampRef.current = r.platform_stamp;
      onSaved(r.platform);
      setText(centsText(r.platform[k].default));
      if (r.stripe_prices[k]) setStripePrice(r.stripe_prices[k] ?? null);
      return { ok: true };
    },
    discard: () => setText(centsText(saved[k].default)),
  });

  return (
    <SectionCard icon={icon} title={title}>
      <TextField aria-label={title} inputMode="decimal" className="max-w-40" value={text} disabled={saving} onChange={setText} />
      {built.problem ? <p className="text-ds-danger mt-ds-sm text-ds-subhead">{built.problem}</p> : null}
      {stripeMissing ? (
        <p className="text-ds-status-amber-ink mt-ds-sm text-ds-subhead">{`Stripe (${stripeMode}) has no price for this amount yet. Save makes it.`}</p>
      ) : null}
    </SectionCard>
  );
}
