"use client";

// People › Referrals (MESITA-5755; Pato, 2026-12-04, Genesis I5 and point 20):
// "the list of partners, each code and its status, commissions paid, and the
// switch to deactivate a code." One card row per partner, newest first; its
// codes with status and expiry; its totals per currency; Show commissions
// opens every purchase made with its codes. Deactivate asks first, then calls
// admin-partner-code-deactivate: the checkout answers "This code doesn't
// exist" from then on, and the code never turns back on.

import { useState, useTransition } from "react";
import { HandshakeIcon } from "@phosphor-icons/react";
import {
  Button,
  Chip,
  ConfirmDialog,
  EmptyState,
  Notice,
  SectionCard,
  Table,
  TBody,
  Td,
  Th,
  THead,
  Tr,
} from "@/components/admin-ui";
import { formatCountOf, formatShortDate, money } from "@/lib/format";
import {
  deactivatePartnerCode,
  listPartners,
  type AdminPartner,
  type AdminPartnerCode,
  type CurrencyTotals,
  type PartnerMoney,
  type PartnersData,
} from "./actions";
import { bankLabel, CODE_LABEL, commissionState, moneyLines, PURCHASE_LABEL, withCodeDeactivated } from "./partners";

function Totals({ totals }: { totals: CurrencyTotals[] }) {
  if (totals.length === 0) return <span className="text-muted-foreground">No purchases yet</span>;
  return (
    <span className="flex flex-col gap-0.5">
      {totals.map((t) => (
        <span key={t.currency} className="tabular-nums">
          {money(t.paid_cents, t.currency)} paid · {money(t.commission_cents, t.currency)} commission
        </span>
      ))}
    </span>
  );
}

/** Where the partner's commissions stand, one line per currency. */
function Money({ money: byCurrency }: { money: PartnerMoney[] }) {
  const rows = byCurrency.map((m) => ({ currency: m.currency, lines: moneyLines(m) })).filter((r) => r.lines.length > 0);
  if (rows.length === 0) return null;
  return (
    <span className="text-muted-foreground flex flex-col gap-0.5 text-sm" data-admin-partner-money>
      {rows.map((r) => (
        <span key={r.currency} className="tabular-nums">
          {r.lines.map((l) => `${money(l.cents, r.currency)} ${l.label}`).join(" · ")}
        </span>
      ))}
    </span>
  );
}

/** A code's line. A code with no one named as turning it off ended because
 *  its partner left the program: the server reads it deactivated from then
 *  (MESITA-5894). */
function codeWhen(c: AdminPartnerCode): string {
  if (c.status === "deactivated" && c.deactivated_at && !c.deactivated_by)
    return `Ended ${formatShortDate(c.deactivated_at)} when the partner left`;
  if (c.status === "deactivated" && c.deactivated_at)
    return `Deactivated ${formatShortDate(c.deactivated_at)}${c.deactivated_by === "partner" ? " by the partner" : ""}`;
  return `${c.status === "expired" ? "Expired" : "Expires"} ${formatShortDate(c.expires_at)}`;
}

function CodeRow({ c, onDeactivate }: { c: AdminPartnerCode; onDeactivate: (c: AdminPartnerCode) => void }) {
  const s = CODE_LABEL[c.status];
  return (
    <li className="flex flex-col gap-1.5 sm:flex-row sm:flex-wrap sm:items-center sm:gap-x-3" data-admin-partner-code={c.status}>
      <span className="flex min-w-0 flex-wrap items-center gap-2">
        <span className="font-mono text-sm font-semibold break-all">{c.code}</span>
        <Chip tone={s.tone}>{s.label}</Chip>
      </span>
      <span className="text-muted-foreground type-label">
        {codeWhen(c)} · {formatCountOf(c.purchases, "purchase", "purchases")}
      </span>
      {c.status === "active" ? (
        <Button tone="danger-ghost" size="sm" className="w-fit sm:ml-auto" onClick={() => onDeactivate(c)}>
          Deactivate
        </Button>
      ) : null}
    </li>
  );
}

function Commissions({ p }: { p: AdminPartner }) {
  const rows = p.commissions ?? [];
  if (rows.length === 0) return <EmptyState>No purchases have used this partner&apos;s codes yet.</EmptyState>;
  return (
    <>
      {/* Below sm: one stacked row per purchase, so nothing scrolls sideways
          at 375 px (MESITA-5751). From sm: the table. */}
      <ul className="flex flex-col sm:hidden">
        {rows.map((r) => {
          const s = commissionState(r.state);
          return (
            <li key={r.id} className="border-border flex flex-col gap-1.5 border-t py-3 first:border-t-0 first:pt-0">
              <div className="flex items-start justify-between gap-3">
                <span className="min-w-0 text-sm">
                  {PURCHASE_LABEL[r.purchase_kind] ?? "Other"}{" "}
                  <span className="text-muted-foreground font-mono text-xs break-all">{r.code}</span>
                </span>
                <span className="text-muted-foreground type-label shrink-0 whitespace-nowrap">{formatShortDate(r.created_at)}</span>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5">
                <span className="text-sm tabular-nums">
                  {money(r.amount_paid_cents, r.currency)} paid ·{" "}
                  <span className="font-semibold">{money(r.commission_cents, r.currency)}</span> commission
                </span>
                <Chip tone={s.tone}>
                  {s.label}
                  {r.state === "paid" && r.paid_at ? ` ${formatShortDate(r.paid_at)}` : ""}
                </Chip>
              </div>
            </li>
          );
        })}
      </ul>
      <div className="-mx-1 hidden overflow-x-auto px-1 sm:block">
        <Table className="min-w-[560px]">
          <THead>
            <Tr>
              <Th>Date</Th>
              <Th>Bought</Th>
              <Th numeric>Paid</Th>
              <Th numeric>Commission</Th>
              <Th>Stands</Th>
            </Tr>
          </THead>
          <TBody>
            {rows.map((r) => {
              const s = commissionState(r.state);
              return (
                <Tr key={r.id}>
                  <Td className="whitespace-nowrap">{formatShortDate(r.created_at)}</Td>
                  <Td>
                    {PURCHASE_LABEL[r.purchase_kind] ?? "Other"} <span className="text-muted-foreground font-mono text-xs">{r.code}</span>
                  </Td>
                  <Td numeric>{money(r.amount_paid_cents, r.currency)}</Td>
                  <Td numeric>{money(r.commission_cents, r.currency)}</Td>
                  <Td className="whitespace-nowrap">
                    <Chip tone={s.tone}>
                      {s.label}
                      {r.state === "paid" && r.paid_at ? ` ${formatShortDate(r.paid_at)}` : ""}
                    </Chip>
                  </Td>
                </Tr>
              );
            })}
          </TBody>
        </Table>
      </div>
    </>
  );
}

function PartnerRow({ p, onDeactivate }: { p: AdminPartner; onDeactivate: (c: AdminPartnerCode) => void }) {
  const [open, setOpen] = useState(false);
  const bank = bankLabel(p.bank_ready);
  const panelId = `partner-${p.id}-commissions`;
  return (
    <li className="border-border flex flex-col gap-3 border-t py-4 first:border-t-0 first:pt-0" data-admin-partner>
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <span className="text-sm font-semibold break-words">{p.name}</span>
        <Chip tone={bank.tone}>{bank.label}</Chip>
        {p.deactivated_at ? <Chip tone="danger">Left the program</Chip> : null}
      </div>
      {p.codes.length === 0 ? (
        <span className="text-muted-foreground text-sm">No code yet</span>
      ) : (
        <ul className="flex flex-col gap-2">
          {p.codes.map((c) => (
            <CodeRow key={c.id} c={c} onDeactivate={onDeactivate} />
          ))}
        </ul>
      )}
      <div className="flex flex-col gap-1 text-sm sm:flex-row sm:items-start sm:gap-3">
        <span className="text-muted-foreground shrink-0">{formatCountOf(p.purchases, "purchase", "purchases")}</span>
        <Totals totals={p.totals} />
      </div>
      <Money money={p.money ?? []} />
      <Button tone="secondary" size="sm" className="w-fit" aria-expanded={open} aria-controls={panelId} onClick={() => setOpen((o) => !o)}>
        {open ? "Hide commissions" : "Show commissions"}
      </Button>
      {open ? (
        <div id={panelId}>
          <Commissions p={p} />
        </div>
      ) : null}
    </li>
  );
}

export function PartnersClient({ initial, loadError }: { initial: PartnersData | null; loadError: string | null }) {
  const [data, setData] = useState<PartnersData | null>(initial);
  const [error, setError] = useState<string | null>(loadError);
  const [retrying, startRetry] = useTransition();
  const [target, setTarget] = useState<AdminPartnerCode | null>(null);

  const retry = () =>
    startRetry(async () => {
      const res = await listPartners();
      if (res.ok) {
        setData({ test_mode: res.test_mode, partners: res.partners });
        setError(null);
      } else setError(res.error);
    });

  const confirmDeactivate = async () => {
    if (!target) return;
    const res = await deactivatePartnerCode(target.id);
    if (!res.ok) throw new Error(res.error);
    const id = target.id;
    setData((d) => (d ? { ...d, partners: withCodeDeactivated(d.partners, id, res.deactivated_at ?? new Date().toISOString()) } : d));
    setTarget(null);
  };

  if (error || !data)
    return (
      <Notice>
        <span className="flex flex-col items-start gap-3">
          <span>Couldn&apos;t load the partners: {error ?? "no answer"}.</span>
          <Button tone="secondary" size="sm" pending={retrying} onClick={retry}>
            Try again
          </Button>
        </span>
      </Notice>
    );

  const n = data.partners.length;
  return (
    <>
      {data.test_mode ? <Notice tone="info">Commissions shown are from Stripe test mode.</Notice> : null}
      <SectionCard icon={<HandshakeIcon aria-hidden />} title="Codes and commissions" subtitle={formatCountOf(n, "partner", "partners")}>
        <div className="mt-4">
          {n === 0 ? (
            <EmptyState>There are no partners yet.</EmptyState>
          ) : (
            <ul className="flex flex-col">
              {data.partners.map((p) => (
                <PartnerRow key={p.id} p={p} onDeactivate={setTarget} />
              ))}
            </ul>
          )}
        </div>
      </SectionCard>
      <ConfirmDialog
        open={target !== null}
        danger
        title={target ? `Deactivate ${target.code}?` : "Deactivate this code?"}
        body="From now on the checkout answers that this code doesn't exist, so no new purchase can use it. Commissions already earned stay owed. The code never turns back on; the partner can make a new one."
        confirmLabel="Deactivate"
        onConfirm={confirmDeactivate}
        onCancel={() => setTarget(null)}
      />
    </>
  );
}
