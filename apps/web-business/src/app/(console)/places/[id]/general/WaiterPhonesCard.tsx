"use client";

// General's Waiter phones card (MESITA-6780): only a phone the place pairs
// here can scan a guest's QR and take their payment. Everyone on the team
// sees the paired phones; the owner (and Mesita staff) pair one with a QR
// that is good 15 minutes and pairs one phone once, and remove one in two
// taps, which signs that phone out at once. While the QR is open the list is
// read every 3 seconds, so the new phone shows up and the QR closes itself.
// The server enforces every rule; this only draws.

import { QRCodeSVG } from "qrcode.react";
import { useCallback, useEffect, useState } from "react";
import { LoadFailed } from "@/components/shell/Page";
import { ROW_ACTION_CLASS, ROW_PAD, SettingsCard, SettingsRow } from "@/components/place-manage/SettingsRows";
import { useLanguage, useT } from "@/i18n/useT";
import { listWaiterPhones, removeWaiterPhone, startWaiterPairing, type WaiterPhones } from "@/lib/api/waiter-phones";
import { attempt } from "@/lib/attempt";
import { day } from "@/lib/format";
import { ERROR_BOX_CLASS, FOCUS_RING_CLASS } from "@/lib/ui-classes";
import { cn } from "@/lib/utils";

/** The refusals this card explains in the owner's language (catalog `general.waiterPhonesErr_<code>`). */
const ERROR_CODES = new Set(["owner_only", "too_many", "not_found"]);

const QUIET = cn(
  "border-border hover:bg-muted inline-flex h-10 shrink-0 items-center justify-center rounded-full border px-4 text-sm font-semibold transition-colors disabled:opacity-50",
  FOCUS_RING_CLASS,
);
/** An armed two-tap button: the second tap signs the phone out. */
const ARMED_DANGER = "border-destructive bg-destructive text-destructive-foreground hover:bg-destructive hover:opacity-90";

/** How long an armed two-tap button waits for its second tap. */
const ARM_MS = 5000;
/** How often the list is read while a pairing QR is open. */
const POLL_MS = 3000;

type Pairing = { pairUrl: string; expiresAt: string; baseline: number };

export function WaiterPhonesCard({ placeId }: { placeId: string }) {
  const { language } = useLanguage();
  const t = useT();
  const [list, setList] = useState<WaiterPhones | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<string | null>(null);
  const [pairing, setPairing] = useState<Pairing | null>(null);
  const [paired, setPaired] = useState(false);
  const [copied, setCopied] = useState(false);

  const load = useCallback(async () => {
    const r = await attempt(listWaiterPhones(placeId));
    if (r.ok) {
      setList(r.data);
      setLoadError(null);
    } else setLoadError(r.error);
    return r;
  }, [placeId]);

  useEffect(() => {
    let live = true;
    attempt(listWaiterPhones(placeId)).then((r) => {
      if (!live) return;
      if (r.ok) setList(r.data);
      else setLoadError(r.error);
    });
    return () => {
      live = false;
    };
  }, [placeId]);

  // While the QR is open, read the list every 3 s; a new phone closes it.
  useEffect(() => {
    if (!pairing) return;
    const timer = window.setInterval(async () => {
      const r = await attempt(listWaiterPhones(placeId));
      if (!r.ok) return;
      setList(r.data);
      if (r.data.phones.length > pairing.baseline) {
        setPairing(null);
        setPaired(true);
      }
    }, POLL_MS);
    return () => window.clearInterval(timer);
  }, [pairing, placeId]);

  // "Paired" says so for a few seconds, then steps aside.
  useEffect(() => {
    if (!paired) return;
    const timer = window.setTimeout(() => setPaired(false), ARM_MS);
    return () => window.clearTimeout(timer);
  }, [paired]);

  // An armed tap never waits forever: Escape or five quiet seconds disarm it.
  useEffect(() => {
    if (confirm === null) return;
    const timer = window.setTimeout(() => setConfirm(null), ARM_MS);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setConfirm(null);
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("keydown", onKey);
    };
  }, [confirm]);

  function explain(r: { error: string; code?: string | null }) {
    setError(r.code && ERROR_CODES.has(r.code) ? t(`general.waiterPhonesErr_${r.code}`) : r.error || t("general.waiterPhonesErr"));
  }

  async function pair() {
    setBusy("pair");
    setError(null);
    setPaired(false);
    setCopied(false);
    const r = await attempt(startWaiterPairing(placeId));
    setBusy(null);
    if (!r.ok) return explain(r);
    setPairing({ ...r.data, baseline: list?.phones.length ?? 0 });
  }

  async function remove(phoneId: string) {
    const key = `rm:${phoneId}`;
    if (confirm !== key) return setConfirm(key);
    setBusy(key);
    setError(null);
    const r = await attempt(removeWaiterPhone(placeId, phoneId));
    setBusy(null);
    setConfirm(null);
    if (!r.ok) explain(r);
    await load();
  }

  function done() {
    setPairing(null);
    void load();
  }

  async function copy(url: string) {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  }

  const manage = list?.canManage === true;
  const phones = list?.phones ?? [];

  return (
    <SettingsCard
      title="Waiter phones"
      sub={t("general.waiterPhonesSub")}
      right={
        manage && !pairing ? (
          <button type="button" className={ROW_ACTION_CLASS} disabled={busy !== null} onClick={() => void pair()}>
            {busy === "pair" ? "Starting…" : "Pair a phone"}
          </button>
        ) : null
      }
    >
      {list === null && !loadError ? (
        <li className="flex min-h-16 items-center px-4 py-3 sm:px-6" aria-busy="true">
          <div className="flex flex-1 flex-col gap-1.5">
            <div className="bg-muted h-3.5 w-40 max-w-full animate-pulse rounded" />
            <div className="bg-muted h-3 w-24 animate-pulse rounded" />
          </div>
        </li>
      ) : null}
      {list === null && loadError ? (
        <li className="px-4 py-4 sm:px-6">
          <LoadFailed
            inline
            title={t("general.waiterPhonesLoadFailed")}
            message={loadError}
            onRetry={() => {
              setLoadError(null);
              void load();
            }}
          />
        </li>
      ) : null}
      {pairing ? (
        <li className={cn(ROW_PAD, "flex flex-col gap-4 text-sm sm:flex-row sm:items-start")}>
          <div className="border-border inline-flex shrink-0 self-start rounded-xl border bg-white p-3">
            <QRCodeSVG value={pairing.pairUrl} size={168} level="M" bgColor="#ffffff" fgColor="#171717" role="img" aria-label="QR to pair a waiter phone" />
          </div>
          <div className="flex min-w-0 flex-1 flex-col gap-3">
            <p className="font-medium">{t("general.waiterPhonesScan")}</p>
            <p className="text-muted-foreground">
              {t("general.waiterPhonesGoodUntil", {
                time: new Date(pairing.expiresAt).toLocaleTimeString(language, { hour: "numeric", minute: "2-digit" }),
              })}
            </p>
            <div className="flex min-w-0 flex-wrap items-center gap-2">
              <code className="bg-muted min-w-0 flex-1 rounded-md px-2 py-1.5 text-xs break-all">{pairing.pairUrl}</code>
              <button type="button" className={QUIET} onClick={() => void copy(pairing.pairUrl)}>
                {copied ? "Copied" : "Copy link"}
              </button>
            </div>
            <div>
              <button type="button" className={ROW_ACTION_CLASS} onClick={done}>
                Done
              </button>
            </div>
          </div>
        </li>
      ) : null}
      {paired ? (
        <li className={cn(ROW_PAD, "text-sm font-medium")} aria-live="polite">
          {t("general.waiterPhonesPaired")}
        </li>
      ) : null}
      {list && phones.length === 0 && !pairing ? (
        <li className="text-muted-foreground px-4 py-3 text-sm sm:px-6">{t("general.waiterPhonesNone")}</li>
      ) : null}
      {phones.map((p) => {
        const key = `rm:${p.id}`;
        return (
          <SettingsRow
            key={p.id}
            label={<span className="text-foreground font-medium break-words">{p.label}</span>}
            action={
              manage ? (
                <button
                  type="button"
                  aria-label={`Remove ${p.label}`}
                  disabled={busy !== null}
                  onClick={() => void remove(p.id)}
                  onBlur={() => setConfirm((c) => (c === key ? null : c))}
                  className={cn(QUIET, confirm === key && ARMED_DANGER)}
                >
                  {busy === key ? "Removing…" : confirm === key ? "Tap to confirm" : "Remove"}
                </button>
              ) : null
            }
          >
            <span className="text-muted-foreground">
              {t("general.waiterPhonesRow", {
                paired: day(p.paired_at, undefined, language),
                used: p.last_seen_at ? day(p.last_seen_at, undefined, language) : t("general.waiterPhonesNever"),
              })}
            </span>
          </SettingsRow>
        );
      })}
      {error ? (
        <li className={ROW_PAD}>
          <p role="alert" className={ERROR_BOX_CLASS}>
            {error}
          </p>
        </li>
      ) : null}
    </SettingsCard>
  );
}
