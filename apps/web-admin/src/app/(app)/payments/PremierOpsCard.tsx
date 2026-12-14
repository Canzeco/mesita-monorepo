"use client";

// Admin › Pricing › Premier subscriptions (MESITA-6465, pricing plan step 2,
// part 5): the operator's hand on a Premier subscription row, through
// admin-premier-ops. A place id narrows the list (empty: the newest rows of
// every place). Each row offers Resync (read Stripe back and rewrite the row;
// the fix line of every webhook error code), Release (a stuck reservation,
// after Stripe says its Checkout was not paid) and Override (the tier a live
// subscription grants until a date). Release and Override ask for a note,
// and every action is written to the admin audit log with before and after.

import { useState } from "react";
import { Button, Chip, ConfirmDialog, EmptyState, Notice, SectionCard, SelectField, TBody, THead, Table, Td, TextAreaField, TextField, Th, Tr } from "@/components/admin-ui";
import { formatShortDate } from "@/lib/format";
import { listPremierSubscriptions, releasePremierReservation, resyncPremierSubscription, setPremierTierOverride } from "./premier-ops";
import { canOverride, canRelease, isPlaceId, overrideText, overrideUntil, type PremierOpsRow, TIER_NAME } from "./premier-ops-rules";

type Asking = { kind: "release" | "override"; row: PremierOpsRow } | null;

export function PremierOpsCard() {
  const [placeId, setPlaceId] = useState("");
  const [rows, setRows] = useState<PremierOpsRow[] | null>(null);
  const [mode, setMode] = useState<{ livemode: boolean; stripe_ready: boolean } | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [busyRow, setBusyRow] = useState<string | null>(null);
  const [asking, setAsking] = useState<Asking>(null);
  const [note, setNote] = useState("");
  const [tier, setTier] = useState("2");
  const [until, setUntil] = useState("");
  const [askError, setAskError] = useState<string | null>(null);
  const [nowMs] = useState(() => Date.now());

  async function load() {
    const id = placeId.trim();
    if (id && !isPlaceId(id)) {
      setError("That is not a place id.");
      return;
    }
    setLoading(true);
    setError(null);
    const r = await listPremierSubscriptions(id || null);
    setLoading(false);
    if (!r.ok) {
      setError(r.error);
      return;
    }
    setRows(r.rows);
    setMode({ livemode: r.livemode, stripe_ready: r.stripe_ready });
  }

  async function resync(row: PremierOpsRow) {
    setBusyRow(row.id);
    setMessage(null);
    setError(null);
    const r = await resyncPremierSubscription(row.id);
    setBusyRow(null);
    if (!r.ok) {
      setError(r.error);
      return;
    }
    setMessage(`Resynced from Stripe: ${r.outcome ?? "done"}${r.error_code ? ` (${r.error_code})` : ""}.`);
    await load();
  }

  function open(kind: "release" | "override", row: PremierOpsRow) {
    setAsking({ kind, row });
    setNote("");
    setTier(row.tier === 1 ? "2" : "1");
    setUntil("");
    setAskError(null);
  }

  async function confirm() {
    if (!asking) return;
    if (!note.trim()) {
      setAskError("Write a note saying why.");
      return;
    }
    setBusyRow(asking.row.id);
    let r: { ok: true } | { ok: false; error: string };
    if (asking.kind === "release") {
      r = await releasePremierReservation(asking.row.id, note.trim());
    } else if (tier === "clear") {
      r = await setPremierTierOverride(asking.row.id, null, null, note.trim());
    } else {
      const iso = overrideUntil(until, Date.now());
      if (!iso) {
        setBusyRow(null);
        setAskError("Pick an end date in the future.");
        return;
      }
      r = await setPremierTierOverride(asking.row.id, tier === "1" ? 1 : 2, iso, note.trim());
    }
    setBusyRow(null);
    if (!r.ok) {
      setAskError(r.error);
      return;
    }
    setMessage(asking.kind === "release" ? "Reservation released." : "Override saved; the place's level is recomputed.");
    setAsking(null);
    await load();
  }

  return (
    <SectionCard
      id="premier-subscriptions"
      title="Premier subscriptions"
      subtitle="Resync a row from Stripe, release a stuck reservation, or override a live subscription's tier until a date. Every action is logged with who, when, before and after."
    >
      <div className="flex flex-col gap-4">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
          <TextField label="Place id (empty: newest rows of every place)" value={placeId} onChange={setPlaceId} className="sm:flex-1" />
          <Button onClick={load} pending={loading}>Show</Button>
        </div>
        {mode && <p className="text-xs text-muted-foreground">Stripe: {mode.livemode ? "live" : "test"}{mode.stripe_ready ? "" : " (no key: Resync and Release are refused)"}</p>}
        {error && <Notice tone="error">{error}</Notice>}
        {message && <Notice tone="success">{message}</Notice>}
        {rows && rows.length === 0 && <EmptyState>No Premier subscription rows.</EmptyState>}
        {rows && rows.length > 0 && (
          <Table>
            <THead>
              <Tr>
                <Th>Place</Th>
                <Th>Status</Th>
                <Th>Tier</Th>
                <Th>Period end</Th>
                <Th>Override</Th>
                <Th>Stripe</Th>
                <Th />
              </Tr>
            </THead>
            <TBody>
              {rows.map((row) => (
                <Tr key={row.id}>
                  <Td>
                    <div className="flex flex-col">
                      <span>{row.place_name ?? row.place_id.slice(0, 8)}</span>
                      <span className="text-xs text-muted-foreground">Level {TIER_NAME[row.place_tier ?? 0] ?? row.place_tier}</span>
                    </div>
                  </Td>
                  <Td>
                    <Chip tone={row.status === "active" ? "success" : row.status === "past_due" || row.status === "unknown" ? "warning" : "neutral"}>{row.status}</Chip>
                  </Td>
                  <Td>{TIER_NAME[row.tier]}</Td>
                  <Td>
                    {row.current_period_end ? formatShortDate(row.current_period_end) : "—"}
                    {row.cancel_at_period_end ? <span className="block text-xs text-muted-foreground">renewal off</span> : null}
                  </Td>
                  <Td>{overrideText(row, nowMs) ?? "—"}</Td>
                  <Td className="text-xs">{row.stripe_subscription_id ?? row.stripe_checkout_session_id ?? "—"}</Td>
                  <Td>
                    <div className="flex flex-wrap justify-end gap-2">
                      <Button size="sm" tone="secondary" pending={busyRow === row.id && !asking} onClick={() => resync(row)}>Resync</Button>
                      {canRelease(row) && <Button size="sm" tone="danger-ghost" onClick={() => open("release", row)}>Release</Button>}
                      {canOverride(row) && <Button size="sm" tone="ghost" onClick={() => open("override", row)}>Override</Button>}
                    </div>
                  </Td>
                </Tr>
              ))}
            </TBody>
          </Table>
        )}
      </div>
      <ConfirmDialog
        open={asking !== null}
        busy={busyRow !== null}
        error={askError}
        danger={asking?.kind === "release"}
        title={asking?.kind === "release" ? "Release this reservation?" : "Override this subscription's tier?"}
        body={
          <div className="flex flex-col gap-2 text-sm">
            {asking?.kind === "release" ? (
              <p>Stripe is checked first: a paid Checkout is refused (Resync lands it); an open one is closed, then the row is deleted and the place is free to start again.</p>
            ) : (
              <>
                <p>The place&apos;s level counts this tier instead of the one Stripe charges, until the end of the chosen day (UTC). Stripe is not changed.</p>
                <SelectField label="Tier" value={tier} onChange={setTier}>
                  <option value="1">Premier</option>
                  <option value="2">Max (retired)</option>
                  <option value="clear">Clear the override</option>
                </SelectField>
                {tier !== "clear" && <TextField label="Until" type="date" value={until} onChange={setUntil} />}
              </>
            )}
            <TextAreaField label="Note (why)" rows={3} maxLength={500} value={note} onChange={setNote} />
          </div>
        }
        confirmLabel={asking?.kind === "release" ? "Release" : "Save override"}
        onConfirm={confirm}
        onCancel={() => setAsking(null)}
      />
    </SectionCard>
  );
}
