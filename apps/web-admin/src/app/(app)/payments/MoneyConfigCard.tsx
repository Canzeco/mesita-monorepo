"use client";

// Admin › Pricing › Money (MESITA-5595, Pato 2026-12-04, Genesis M, Global
// configuration: "checkout grace periods and the money switches are global
// configuration, edited in the admin console"). The `money` section of
// admin-config-get / admin-config-update, for every place at once:
//
//   the buying pause   the kill switch on every voucher sale
//   the wallets        which express wallets checkout may offer
//   the pay window     the PURCHASE's clock (MESITA-5659): how long a guest
//                      has to pay for a voucher; read when the purchase
//                      opens and kept on it
//   the two graces     the DISCONNECT tolerance: how long a silent guest or
//                      waiter is waited for mid-ticket
//
// The window and the graces are different things and sit apart. The card
// explains nothing: each answer is in the page's FAQs (MESITA-7449).
//
// Every rule is the server's. The ranges printed are the ones it sent
// (`limits`), and the page's one Save (MESITA-7452) sends only the keys that
// changed with the `updatedAt` this page loaded. Turning the buying pause on
// or off, or the last express wallet off, is asked about first (MESITA-6005):
// both change checkout at every place at once. A pause saves before anything
// else on the page.

import { useState } from "react";
import { BankIcon } from "@phosphor-icons/react";
import { Notice, NumberField, ReadField, SectionCard, SwitchRow, usePageSave } from "@/components/admin-ui";
import { useConfigEditor } from "@/components/admin-ui/use-config-editor";
import { getMoneyConfig, updateMoneyConfig, type MoneyRead } from "./money-config";
import {
  EXPRESS_WALLETS,
  moneyChanges,
  type ExpressWallet,
  type MoneyConfig,
  type MoneyLimits,
  type MoneyNumberKey,
} from "./money-rules";

const NUMBER_LABEL: Record<MoneyNumberKey, string> = {
  guest_pay_window_minutes: "Pay window (minutes)",
  guest_grace_seconds: "Guest grace (seconds)",
  waiter_grace_seconds: "Waiter grace (seconds)",
  closure_report_guests: "Guests who reported",
  closure_report_days: "Within (days)",
};

export function MoneyConfigCard({
  initialConfig,
  initialUpdatedAt,
  initialLimits,
  loadError,
}: {
  initialConfig: MoneyConfig | null;
  initialUpdatedAt: string | null;
  initialLimits: MoneyLimits | null;
  loadError: string | null;
}) {
  const [limits, setLimits] = useState<MoneyLimits | null>(initialLimits);
  // ONE READ PER LOAD (MESITA-5657). The page already read the section on the
  // server; when that read succeeded the editor's mount load is answered from
  // it, with no second call. Only a failed server read is fetched again, to
  // unblock Save. A seed that went stale is caught where it matters: the save
  // carries its `updatedAt`, and a 409 re-reads the section then.
  const seed = initialConfig;
  const seededRead: MoneyRead | null =
    seed && !loadError ? { ok: true, config: seed, updatedAt: initialUpdatedAt, limits: initialLimits, fx: null, status: null } : null;
  const { cfg, setCfg, saved, pending: loading, error, loadBlocked, readStamp, saveWith } = useConfigEditor<
    MoneyConfig | null,
    MoneyRead
  >({
    initialConfig,
    initialUpdatedAt,
    loadError,
    load: seededRead ? () => Promise.resolve(seededRead) : getMoneyConfig,
    onLoaded: (r) => setLimits(r.limits),
  });

  const set = (patch: Partial<MoneyConfig>) => setCfg((c) => (c ? { ...c, ...patch } : c));
  const setWallet = (key: ExpressWallet, on: boolean) => {
    if (!cfg) return;
    const next = EXPRESS_WALLETS.map((w) => w.key).filter((k) => (k === key ? on : cfg.express_wallets.includes(k)));
    set({ express_wallets: next });
  };

  // The switches that stop sales or express pay everywhere: what is asked first.
  const changes = cfg && saved ? moneyChanges(cfg, saved) : {};
  const pauseChange = changes.buying_paused;
  const walletsOff = changes.express_wallets !== undefined && changes.express_wallets.length === 0;
  const saving = usePageSave("Money", {
    dirty: Object.keys(changes).length > 0,
    blocked: loadBlocked,
    first: pauseChange === true,
    confirm:
      pauseChange !== undefined || walletsOff ? (
        <ul className="flex flex-col gap-ds-xs text-ds-subhead" data-money-confirm>
          {pauseChange === true ? <li>Buying pauses: no voucher can be bought at any place, and vouchers leave every list. Credit already bought still pays bills.</li> : null}
          {pauseChange === false ? <li>Buying resumes: vouchers can be bought again at every place that sells them, and return to the lists.</li> : null}
          {walletsOff ? <li>Checkout offers no express wallet at any place: Apple Pay and Google Pay are both off.</li> : null}
        </ul>
      ) : null,
    save: () =>
      saveWith(async (draft) => {
        if (!draft || !saved) return { ok: false, error: "The settings did not load. Reload.", code: null, status: 0 };
        const r = await updateMoneyConfig(moneyChanges(draft, saved), readStamp(), saved);
        if (r.ok && r.limits) setLimits(r.limits);
        return r;
      }),
    discard: () => setCfg(saved),
  });
  const pending = saving || loading || loadBlocked;

  return (
    <SectionCard
      icon={<BankIcon aria-hidden />}
      title="Money"
      id="money"
    >
      {!cfg ? (
        <Notice className="mt-ds-lg">{error ?? "Couldn't load the money settings. Reload to edit them."}</Notice>
      ) : (
        <div className="mt-ds-xl flex flex-col gap-ds-2xl" data-admin-money>
          <div className="flex flex-col gap-ds-md">
            <SwitchRow
              label="Pause buying"
              checked={cfg.buying_paused}
              pending={pending}
              onCheckedChange={(on) => set({ buying_paused: on })}
            />
            {EXPRESS_WALLETS.map((w) => (
              <SwitchRow
                key={w.key}
                label={w.name}
                checked={cfg.express_wallets.includes(w.key)}
                pending={pending}
                onCheckedChange={(on) => setWallet(w.key, on)}
              />
            ))}
          </div>

          <div className="flex flex-col gap-ds-md" data-admin-money-window>
            <p className="text-ds-subhead font-semibold">Voucher checkout</p>
            <MoneyNumber name="guest_pay_window_minutes" cfg={cfg} limits={limits} pending={pending} onChange={set} />
          </div>

          <div className="flex flex-col gap-ds-md" data-admin-money-grace>
            <p className="text-ds-subhead font-semibold">Pay Bill, when someone goes silent</p>
            <div className="grid gap-ds-md sm:grid-cols-2">
              <MoneyNumber name="guest_grace_seconds" cfg={cfg} limits={limits} pending={pending} onChange={set} />
              <MoneyNumber name="waiter_grace_seconds" cfg={cfg} limits={limits} pending={pending} onChange={set} />
            </div>
          </div>
          <div className="flex flex-col gap-ds-md" data-admin-money-signals>
            <p className="text-ds-subhead font-semibold">Reports that a place closed or refused credit</p>
            <div className="grid gap-ds-md sm:grid-cols-2">
              <MoneyNumber name="closure_report_guests" cfg={cfg} limits={limits} pending={pending} onChange={set} />
              <MoneyNumber name="closure_report_days" cfg={cfg} limits={limits} pending={pending} onChange={set} />
            </div>
          </div>
          {!limits ? <Notice tone="warning">The server sent no ranges, so the numbers are read-only. Reload in a few minutes.</Notice> : null}
        </div>
      )}
    </SectionCard>
  );
}

function MoneyNumber({
  name,
  cfg,
  limits,
  pending,
  onChange,
}: {
  name: MoneyNumberKey;
  cfg: MoneyConfig;
  limits: MoneyLimits | null;
  pending: boolean;
  onChange: (patch: Partial<MoneyConfig>) => void;
}) {
  const label = NUMBER_LABEL[name];
  if (!limits) {
    return (
      <ReadField label={label} boxed>
        <span className="tabular-nums">{cfg[name]}</span>
      </ReadField>
    );
  }
  return (
    <NumberField
      label={label}
      value={cfg[name]}
      min={limits[name].min}
      max={limits[name].max}
      disabled={pending}
      onChange={(v) => onChange({ [name]: Math.round(v) })}
    />
  );
}
