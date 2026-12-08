"use client";

// Admin › Pricing's boxes (MESITA-6354). Each box saves on its own through
// admin-pricing-save; the three voucher boxes share one stamp and the three
// country boxes another, so a save in one box never makes its neighbours
// stale on this page, while another admin's save does (409, reload).

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { CoinsIcon, GlobeIcon, LockSimpleIcon, StorefrontIcon, TrendUpIcon } from "@phosphor-icons/react";
import { moneyLabel } from "@mesita/place-profile/lib/money";
import { Button, Chip, ConfirmDialog, Notice, SectionCard, Table, TBody, Td, TextField, Th, THead, Tr } from "@/components/admin-ui";
import { savePlatformPrice, saveVoucher } from "./actions";
import {
  bonusCents,
  centsText,
  countryChanges,
  countryName,
  type CountryPrices,
  pctText,
  type PlatformKey,
  type Pricing,
  premierOrderBroken,
  PRICED_VOUCHERS,
  type PricedVoucher,
  toBps,
  toCents,
  toCountry,
  VOUCHER_NAME,
} from "./pricing-rules";

export function PricingClient({ initial }: { initial: Pricing }) {
  const [vouchers, setVouchers] = useState(initial.vouchers);
  const [voucherStamp, setVoucherStamp] = useState(initial.voucher_stamp);
  const [platform, setPlatform] = useState(initial.platform);
  const [platformStamp, setPlatformStamp] = useState(initial.platform_stamp);
  const waitHours = Math.round(initial.bonus_wait_sec / 3600);

  return (
    <>
      {PRICED_VOUCHERS.map((k) => (
        <VoucherBox
          key={k}
          voucher={k}
          pricing={initial}
          saved={vouchers}
          stamp={voucherStamp}
          onSaved={(v, s) => {
            setVouchers(v);
            setVoucherStamp(s);
          }}
        />
      ))}

      <SectionCard
        icon={<LockSimpleIcon aria-hidden />}
        title="Mesita's fee on Buy Credits and Pay Bill"
        subtitle="Charged on the price only, never on the bonus. The same at every place, whatever its credit line recorded. Nobody can change it."
        right={<Chip>Locked</Chip>}
      >
        <p className="mt-4 text-2xl font-semibold tabular-nums" data-pricing-fee>
          {pctText(initial.fee_bps)}%
        </p>
        <p className="text-muted-foreground mt-1 text-sm">
          The bonus lands {waitHours} hours after purchase; that is set in code, not here.
        </p>
      </SectionCard>

      <CountryBox
        k="place_create_cents"
        title="Price to create a place"
        subtitle="What a guest pays to add a new place to Mesita, in US dollars, by the place's country."
        icon={<StorefrontIcon aria-hidden />}
        pricing={initial}
        saved={platform}
        stamp={platformStamp}
        onSaved={(p, s) => {
          setPlatform(p);
          setPlatformStamp(s);
        }}
      />
      <CountryBox
        k="premier_pro_cents"
        title="Price to upgrade a place to Premier Pro"
        subtitle="A year of Premier Pro, in US dollars, by the place's country. An upgrade from Pro to Max charges the difference for the days left."
        icon={<TrendUpIcon aria-hidden />}
        pricing={initial}
        saved={platform}
        stamp={platformStamp}
        onSaved={(p, s) => {
          setPlatform(p);
          setPlatformStamp(s);
        }}
      />
      <CountryBox
        k="premier_max_cents"
        title="Price to upgrade a place to Premier Max"
        subtitle="A year of Premier Max, in US dollars, by the place's country."
        icon={<TrendUpIcon aria-hidden />}
        pricing={initial}
        saved={platform}
        stamp={platformStamp}
        onSaved={(p, s) => {
          setPlatform(p);
          setPlatformStamp(s);
        }}
      />

      <SectionCard
        icon={<CoinsIcon aria-hidden />}
        title="Credit line sizes"
        subtitle="The sizes a place can request. A place starts with the smaller one. Lines already signed at another size keep it. Credit lines are repaid oldest first."
        right={<Chip>Fixed</Chip>}
      >
        <Table className="mt-4">
          <THead>
            <Tr>
              <Th>Size</Th>
              <Th>Opens</Th>
            </Tr>
          </THead>
          <TBody>
            {initial.credit_line_sizes_usd_cents.map((c, i) => (
              <Tr key={c}>
                <Td className="tabular-nums">{moneyLabel(c, "usd")}</Td>
                <Td className="text-muted-foreground">
                  {i === 0 ? "From the start" : `Once Mesita approves a ${moneyLabel(initial.credit_line_sizes_usd_cents[i - 1], "usd")} line`}
                </Td>
              </Tr>
            ))}
          </TBody>
        </Table>
      </SectionCard>
    </>
  );
}

// ── 1–3. A voucher ───────────────────────────────────────────────────────

function VoucherBox({
  voucher,
  pricing,
  saved,
  stamp,
  onSaved,
}: {
  voucher: PricedVoucher;
  pricing: Pricing;
  saved: Pricing["vouchers"];
  stamp: string;
  onSaved: (v: Pricing["vouchers"], stamp: string) => void;
}) {
  const router = useRouter();
  const currencies = pricing.currencies.map((c) => c.code);
  const [prices, setPrices] = useState<Record<string, string>>(() =>
    Object.fromEntries(currencies.map((c) => [c, centsText(saved.prices[c]?.[voucher] ?? 0)])),
  );
  const [bonus, setBonus] = useState(pctText(saved.bonus_bps[voucher]));
  const [asking, setAsking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const [pending, start] = useTransition();

  const nextPrices = Object.fromEntries(currencies.map((c) => [c, toCents(prices[c] ?? "")])) as Record<string, number | null>;
  const nextBonus = toBps(bonus);
  const problem = (() => {
    for (const c of currencies) {
      const v = nextPrices[c];
      const name = c.toUpperCase();
      if (v === null) return `Write the ${name} price as a number, like 1000 or 1000.50.`;
      const min = pricing.limits.voucher_price_min_cents[c] ?? 1;
      if (v < min) return `The ${name} price must be at least ${moneyLabel(min, c)}, Stripe's minimum charge.`;
      if (v > pricing.limits.voucher_price_max_cents) return `The ${name} price must be at most ${moneyLabel(pricing.limits.voucher_price_max_cents, c)}.`;
    }
    if (nextBonus === null) return "Write the bonus as a percent, like 15.";
    if (nextBonus > pricing.limits.bonus_max_bps) return `The bonus must be at most ${pctText(pricing.limits.bonus_max_bps)}%.`;
    return null;
  })();
  const dirty =
    nextBonus !== saved.bonus_bps[voucher] || currencies.some((c) => nextPrices[c] !== (saved.prices[c]?.[voucher] ?? null));

  const save = () =>
    start(async () => {
      if (problem || nextBonus === null) return;
      setError(null);
      const r = await saveVoucher(
        {
          prices: Object.fromEntries(currencies.map((c) => [c, { [voucher]: nextPrices[c] as number }])),
          bonus_bps: { [voucher]: nextBonus },
        },
        stamp,
      );
      if (!r.ok) return setError(r.error);
      onSaved(r.vouchers, r.voucher_stamp);
      setAsking(false);
      setDone(true);
      router.refresh();
    });

  const name = VOUCHER_NAME[voucher];
  return (
    <SectionCard
      icon={<CoinsIcon aria-hidden />}
      title={`${name} voucher`}
      subtitle={`The same at every place; a place only switches it on or off. The guest pays the price and gets the price plus the bonus.${voucher === "voucher_5000" ? " One per purchase." : ""}`}
    >
      <Table className="mt-4">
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
            const p = nextPrices[code];
            const b = p !== null && nextBonus !== null ? bonusCents(p, nextBonus) : null;
            return (
              <Tr key={code}>
                <Td>
                  {code.toUpperCase()} <span className="text-muted-foreground">· {country}</span>
                </Td>
                <Td>
                  <TextField
                    aria-label={`${name} price in ${code.toUpperCase()}`}
                    inputMode="decimal"
                    className="max-w-40"
                    value={prices[code] ?? ""}
                    onChange={(v) => {
                      setPrices((s) => ({ ...s, [code]: v }));
                      setDone(false);
                    }}
                  />
                </Td>
                <Td className="tabular-nums">{b === null ? "—" : moneyLabel(b, code)}</Td>
                <Td className="tabular-nums">{p === null || b === null ? "—" : moneyLabel(p + b, code)}</Td>
              </Tr>
            );
          })}
        </TBody>
      </Table>
      <div className="mt-4 flex flex-wrap items-end justify-between gap-4">
        <TextField
          label="Bonus (%)"
          inputMode="decimal"
          className="max-w-40"
          value={bonus}
          onChange={(v) => {
            setBonus(v);
            setDone(false);
          }}
        />
        <div className="flex items-center gap-3">
          {done ? <span className="text-muted-foreground text-sm">Saved.</span> : null}
          <Button disabled={!dirty || !!problem} pending={pending} onClick={() => { setError(null); setAsking(true); }}>
            Save {name}
          </Button>
        </div>
      </div>
      {dirty && problem ? <p className="text-destructive mt-2 text-sm">{problem}</p> : null}
      <ConfirmDialog
        open={asking}
        busy={pending}
        error={error}
        title={`Change the ${name} voucher?`}
        body={
          <div className="space-y-2 text-sm">
            <ul className="list-disc pl-5 tabular-nums">
              {currencies
                .filter((c) => nextPrices[c] !== null && nextPrices[c] !== (saved.prices[c]?.[voucher] ?? null))
                .map((c) => (
                  <li key={c}>
                    {c.toUpperCase()} price: {moneyLabel(saved.prices[c]?.[voucher] ?? 0, c)} → {moneyLabel(nextPrices[c] as number, c)}
                  </li>
                ))}
              {nextBonus !== null && nextBonus !== saved.bonus_bps[voucher] ? (
                <li>
                  Bonus: {pctText(saved.bonus_bps[voucher])}% → {pctText(nextBonus)}%
                </li>
              ) : null}
            </ul>
            <p>Every place that sells {name} sells it at this price from the next purchase; vouchers already bought keep theirs.</p>
          </div>
        }
        confirmLabel={`Save ${name}`}
        onConfirm={save}
        onCancel={() => setAsking(false)}
      />
    </SectionCard>
  );
}

// ── 5–7. A price per country ─────────────────────────────────────────────

type Row = { id: number; country: string; price: string };

function rowsOf(p: CountryPrices): Row[] {
  return Object.keys(p)
    .filter((k) => k !== "default")
    .sort((a, b) => countryName(a).localeCompare(countryName(b)))
    .map((k, i) => ({ id: i + 1, country: k, price: centsText(p[k]) }));
}

function CountryBox({
  k,
  title,
  subtitle,
  icon,
  pricing,
  saved,
  stamp,
  onSaved,
}: {
  k: PlatformKey;
  title: string;
  subtitle: string;
  icon: React.ReactNode;
  pricing: Pricing;
  saved: Pricing["platform"];
  stamp: string;
  onSaved: (p: Pricing["platform"], stamp: string) => void;
}) {
  const router = useRouter();
  const [def, setDef] = useState(centsText(saved[k].default));
  const [rows, setRows] = useState<Row[]>(() => rowsOf(saved[k]));
  const [nextId, setNextId] = useState(1000);
  const [asking, setAsking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const [pending, start] = useTransition();
  const { platform_price_min_cents: min, platform_price_max_cents: max } = pricing.limits;

  const built = (() => {
    const out: CountryPrices = { default: 0 };
    const d = toCents(def);
    if (d === null) return { problem: "Write the price for every other country as a number, like 10 or 9.99." };
    if (d < min || d > max) return { problem: `Each price must be between ${moneyLabel(min, "usd")} and ${moneyLabel(max, "usd")}.` };
    out.default = d;
    for (const r of rows) {
      const cc = toCountry(r.country);
      if (!cc) return { problem: `"${r.country}" is not a country code. Use a two-letter code like MX or US.` };
      if (cc in out) return { problem: `${cc} is listed twice.` };
      const v = toCents(r.price);
      if (v === null) return { problem: `Write the ${cc} price as a number, like 10 or 9.99.` };
      if (v < min || v > max) return { problem: `Each price must be between ${moneyLabel(min, "usd")} and ${moneyLabel(max, "usd")}.` };
      out[cc] = v;
    }
    // MESITA-6375: Pro under Max in every country, judged with the other
    // box's saved prices (the server judges it again).
    if (k === "premier_pro_cents" || k === "premier_max_cents") {
      const order = premierOrderBroken(k === "premier_pro_cents" ? out : saved.premier_pro_cents, k === "premier_max_cents" ? out : saved.premier_max_cents);
      if (order) return { problem: order };
    }
    return { prices: out };
  })();
  const same = (a: CountryPrices, b: CountryPrices) => {
    const ka = Object.keys(a).sort();
    const kb = Object.keys(b).sort();
    return ka.length === kb.length && ka.every((x, i) => x === kb[i] && a[x] === b[x]);
  };
  const dirty = !built.prices || !same(built.prices, saved[k]);
  const touch = () => setDone(false);

  const save = () =>
    start(async () => {
      if (!built.prices) return;
      setError(null);
      const r = await savePlatformPrice(k, built.prices, stamp);
      if (!r.ok) return setError(r.error);
      onSaved(r.platform, r.platform_stamp);
      setRows(rowsOf(r.platform[k]));
      setAsking(false);
      setDone(true);
      router.refresh();
    });

  return (
    <SectionCard icon={icon} title={title} subtitle={subtitle}>
      {k === "place_create_cents" ? (
        <Notice tone="info" className="mt-4">
          Older phone app builds show the price for every other country on their list. Stripe always shows the place&apos;s own country price before the guest pays.
        </Notice>
      ) : null}
      <Table className="mt-4">
        <THead>
          <Tr>
            <Th>Country</Th>
            <Th>Price (US$)</Th>
            <Th>
              <span className="sr-only">Remove</span>
            </Th>
          </Tr>
        </THead>
        <TBody>
          <Tr>
            <Td>
              <span className="inline-flex items-center gap-2">
                <GlobeIcon aria-hidden className="text-muted-foreground h-4 w-4" /> Every other country
              </span>
            </Td>
            <Td>
              <TextField
                aria-label={`${title}, every other country, US$`}
                inputMode="decimal"
                className="max-w-40"
                value={def}
                onChange={(v) => {
                  setDef(v);
                  touch();
                }}
              />
            </Td>
            <Td />
          </Tr>
          {rows.map((r) => {
            const cc = toCountry(r.country);
            return (
              <Tr key={r.id}>
                <Td>
                  <span className="inline-flex items-center gap-2">
                    <TextField
                      aria-label="Country code"
                      className="w-20"
                      maxLength={2}
                      value={r.country}
                      onChange={(v) => {
                        setRows((s) => s.map((x) => (x.id === r.id ? { ...x, country: v.toUpperCase() } : x)));
                        touch();
                      }}
                    />
                    <span className="text-muted-foreground text-sm">{cc ? countryName(cc) : ""}</span>
                  </span>
                </Td>
                <Td>
                  <TextField
                    aria-label={`${title}, ${cc ?? "country"}, US$`}
                    inputMode="decimal"
                    className="max-w-40"
                    value={r.price}
                    onChange={(v) => {
                      setRows((s) => s.map((x) => (x.id === r.id ? { ...x, price: v } : x)));
                      touch();
                    }}
                  />
                </Td>
                <Td className="text-right">
                  <Button
                    tone="ghost"
                    size="sm"
                    onClick={() => {
                      setRows((s) => s.filter((x) => x.id !== r.id));
                      touch();
                    }}
                  >
                    Remove
                  </Button>
                </Td>
              </Tr>
            );
          })}
        </TBody>
      </Table>
      <div className="mt-4 flex flex-wrap items-center justify-between gap-4">
        <Button
          tone="secondary"
          size="sm"
          onClick={() => {
            setRows((s) => [...s, { id: nextId, country: "", price: def }]);
            setNextId((n) => n + 1);
            touch();
          }}
        >
          Add a country
        </Button>
        <div className="flex items-center gap-3">
          {done ? <span className="text-muted-foreground text-sm">Saved.</span> : null}
          <Button disabled={!dirty || !built.prices} pending={pending} onClick={() => { setError(null); setAsking(true); }}>
            Save
          </Button>
        </div>
      </div>
      {built.problem && dirty ? <p className="text-destructive mt-2 text-sm">{built.problem}</p> : null}
      <ConfirmDialog
        open={asking}
        busy={pending}
        error={error}
        title={`Change: ${title.toLowerCase()}?`}
        body={
          built.prices ? (
            <div className="space-y-2 text-sm">
              <ul className="list-disc pl-5 tabular-nums">
                {countryChanges(saved[k], built.prices, (c) => moneyLabel(c, "usd"), countryName).map((line) => (
                  <li key={line}>{line}</li>
                ))}
              </ul>
              <p>The next checkout charges this; one already started keeps its own.</p>
            </div>
          ) : (
            <p className="text-sm">{built.problem}</p>
          )
        }
        confirmLabel="Save"
        onConfirm={save}
        onCancel={() => setAsking(false)}
      />
    </SectionCard>
  );
}
