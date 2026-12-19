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
// (`limits`), a refusal is shown in its own words, and Save sends only the
// keys that changed with the `updatedAt` this page loaded. A save that turns
// the buying pause on or off, or switches the last express wallet off, asks
// first (MESITA-6005): both change checkout at every place at once.

import { useMemo, useState } from "react";
import { BankIcon } from "@phosphor-icons/react";
import { Button, ConfirmDialog, Notice, NumberField, ReadField, SectionCard, SwitchRow } from "@/components/admin-ui";
import { SaveRow } from "@/components/admin-ui/config";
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
  const [conflict, setConflict] = useState(false);
  const [asking, setAsking] = useState(false);
  // ONE READ PER LOAD (MESITA-5657). The page already read the section on the
  // server; when that read succeeded the editor's mount load is answered from
  // it, with no second call. Only a failed server read is fetched again, to
  // unblock Save. A seed that went stale is caught where it matters: the save
  // carries its `updatedAt`, and a 409 re-reads the section then.
  const seed = initialConfig;
  const seededRead: MoneyRead | null =
    seed && !loadError ? { ok: true, config: seed, updatedAt: initialUpdatedAt, limits: initialLimits, fx: null, status: null } : null;
  const { cfg, setCfg, saved, setOk, pending, error, loadBlocked, ok, updatedAt, saveWith } = useConfigEditor<
    MoneyConfig | null,
    MoneyRead
  >({
    initialConfig,
    initialUpdatedAt,
    loadError,
    load: seededRead ? () => Promise.resolve(seededRead) : getMoneyConfig,
    onLoaded: (r) => setLimits(r.limits),
  });

  const dirty = useMemo(() => !!cfg && !!saved && Object.keys(moneyChanges(cfg, saved)).length > 0, [cfg, saved]);

  const set = (patch: Partial<MoneyConfig>) => {
    setCfg((c) => (c ? { ...c, ...patch } : c));
    setOk(false);
  };
  const setWallet = (key: ExpressWallet, on: boolean) => {
    if (!cfg) return;
    const next = EXPRESS_WALLETS.map((w) => w.key).filter((k) => (k === key ? on : cfg.express_wallets.includes(k)));
    set({ express_wallets: next });
  };

  const save = () =>
    saveWith(async (draft) => {
      if (!draft || !saved) return { ok: false, error: "The settings did not load. Reload." };
      const r = await updateMoneyConfig(moneyChanges(draft, saved), updatedAt, saved);
      setConflict(!r.ok && r.code === "config_conflict");
      if (r.ok && r.limits) setLimits(r.limits);
      return r;
    });

  // The switches that stop sales or express pay everywhere: what the confirm names.
  const changes = cfg && saved ? moneyChanges(cfg, saved) : {};
  const pauseChange = changes.buying_paused;
  const walletsOff = changes.express_wallets !== undefined && changes.express_wallets.length === 0;
  const askFirst = pauseChange !== undefined || walletsOff;
  const onSave = () => (askFirst ? setAsking(true) : save());

  return (
    <SectionCard
      icon={<BankIcon aria-hidden />}
      title="Money"
      id="money"
    >
      {!cfg ? (
        <Notice className="mt-4">{error ?? "Couldn't load the money settings. Reload to edit them."}</Notice>
      ) : (
        <div className="mt-5 flex flex-col gap-6" data-admin-money>
          <div className="flex flex-col gap-3">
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

          <div className="flex flex-col gap-3" data-admin-money-window>
            <p className="text-sm font-semibold">Voucher checkout</p>
            <MoneyNumber name="guest_pay_window_minutes" cfg={cfg} limits={limits} pending={pending} onChange={set} />
          </div>

          <div className="flex flex-col gap-3" data-admin-money-grace>
            <p className="text-sm font-semibold">Pay Bill, when someone goes silent</p>
            <div className="grid gap-3 sm:grid-cols-2">
              <MoneyNumber name="guest_grace_seconds" cfg={cfg} limits={limits} pending={pending} onChange={set} />
              <MoneyNumber name="waiter_grace_seconds" cfg={cfg} limits={limits} pending={pending} onChange={set} />
            </div>
          </div>
          {!limits ? <Notice tone="warning">The server sent no ranges, so the numbers are read-only. Reload in a few minutes.</Notice> : null}

          <div>
            <SaveRow
              pending={pending}
              dirty={dirty}
              ok={ok}
              onClick={onSave}
              loadError={loadBlocked ? (error ?? "Failed to load the money settings") : null}
            />
            {error ? (
              <Notice className="mt-4">
                <span className="flex flex-wrap items-center justify-between gap-3">
                  <span>{error}</span>
                  {conflict ? (
                    <Button size="sm" tone="secondary" onClick={() => window.location.reload()}>
                      Reload
                    </Button>
                  ) : null}
                </span>
              </Notice>
            ) : null}
          </div>
          <ConfirmDialog
            open={asking}
            busy={pending}
            title={pauseChange === true ? "Pause buying at every place?" : pauseChange === false ? "Resume buying at every place?" : "Turn express pay off?"}
            body={
              <ul className="flex flex-col gap-1 text-sm" data-money-confirm>
                {pauseChange === true ? <li>No voucher can be bought at any place, and vouchers leave every list. Credit already bought still pays bills.</li> : null}
                {pauseChange === false ? <li>Vouchers can be bought again at every place that sells them, and vouchers return to the lists.</li> : null}
                {walletsOff ? <li>Checkout offers no express wallet at any place: Apple Pay and Google Pay are both off.</li> : null}
              </ul>
            }
            confirmLabel="Save for every place"
            onConfirm={() => {
              setAsking(false);
              save();
            }}
            onCancel={() => setAsking(false)}
          />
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
