"use client";

// Settings › Reservations: three boxes under the page's one Save (Pato,
// 2026-12-18, MESITA-7452: "think if you are asking the right params").
//
//   Calls    stop them all · who Mesita calls · the test number
//   Tries    how many calls, how far apart, when to give up, how long a call is
//   Limits   per guest, per caller and per place. The first two are
//            app_limits rows; the third is `limits` on this config.
//
// What has no box and is carried on every save: `retry.afterOpeningMinutes`
// (the FAQs print it). The rules the code holds (party size, how far ahead,
// the last table) are in the FAQs too.
//
// STOPPING COMES FIRST. It saves before anything else on the page, as the
// stored config with only the switch changed, so a wrong phone number never
// holds it back. What rings real businesses is asked about first (MESITA-6007):
// calling the places, and resuming calls that waited.

import { PhoneIcon, GaugeIcon, RepeatIcon } from "@phosphor-icons/react";
import { ChoicePill, Notice, SectionCard, SwitchRow, TextField, usePageSave } from "@/components/admin-ui";
import { useConfigEditor } from "@/components/admin-ui/use-config-editor";
import type { AdminLimit } from "../limits/actions";
import { LimitRows, perOf } from "../limits/LimitRows";
import { useLimits } from "../limits/use-limits";
import { getReservationsConfig, updateReservationsConfig } from "./actions";
import {
  type CallMode,
  callMode,
  PLACE_CALLS_MAX,
  type ReservationsConfig,
  type RetryKey,
  retryInvalid,
  testNumberInvalid,
  withCallMode,
} from "./catalog";
import { RetryField } from "./RetryField";

const MODES: readonly [CallMode, string][] = [
  ["number", "Test number"],
  ["guest", "Guest's phone"],
  ["production", "The place"],
];

const TRIES: readonly { name: RetryKey; label: string; unit: string }[] = [
  { name: "maxAttempts", label: "Calls per reservation", unit: "calls" },
  { name: "betweenMinutes", label: "Minutes between calls", unit: "min" },
  { name: "expireBeforeMinutes", label: "Give up, minutes before the table", unit: "min" },
  { name: "maxCallMinutes", label: "Longest call", unit: "min" },
];

export function ReservationsConfigClient({
  initialConfig,
  initialUpdatedAt,
  loadError,
  limits,
  limitsError,
}: {
  initialConfig: ReservationsConfig;
  initialUpdatedAt: string | null;
  loadError: string | null;
  /** The two app_limits rows this page owns (RESERVATION_LIMITS). */
  limits: readonly AdminLimit[];
  limitsError: string | null;
}) {
  const { cfg, setCfg, saved, pending, error, loadBlocked, readStamp, adopt, saveWith } = useConfigEditor({
    initialConfig,
    initialUpdatedAt,
    loadError,
    load: getReservationsConfig,
  });
  const patch = (next: Partial<ReservationsConfig>) => setCfg((c) => ({ ...c, ...next }));

  const stopping = cfg.limits.killSwitch && !saved.limits.killSwitch;
  const resumes = !cfg.limits.killSwitch && saved.limits.killSwitch;
  const goesLive = callMode(cfg.testCall) === "production" && callMode(saved.testCall) !== "production";
  const testInvalid = testNumberInvalid(cfg.testCall);
  // Everything but a stop, which is a part of its own.
  const rest = stopping ? { ...cfg, limits: { ...cfg.limits, killSwitch: false } } : cfg;

  usePageSave("Stop all calls", {
    dirty: stopping,
    blocked: loadBlocked,
    first: true,
    save: async () => {
      const r = await updateReservationsConfig({ ...saved, limits: { ...saved.limits, killSwitch: true } }, readStamp(), saved);
      if (r.ok) adopt(r.config, r.updatedAt);
      return r;
    },
    discard: () => setCfg(saved),
  });
  const saving = usePageSave("Reservations", {
    dirty: JSON.stringify(rest) !== JSON.stringify(saved),
    blocked: loadBlocked,
    problem: testInvalid
      ? "the test number needs a leading + and the country code."
      : retryInvalid(cfg.retry)
        ? "a number under Tries is out of its range."
        : null,
    confirm:
      goesLive || resumes ? (
        <ul className="flex flex-col gap-ds-xs text-ds-subhead">
          {goesLive ? <li>Mesita calls the real place for every reservation, not a test phone.</li> : null}
          {resumes ? <li>Calls resume: every call that waited goes out within a minute.</li> : null}
        </ul>
      ) : null,
    save: () =>
      saveWith((c) => updateReservationsConfig({ ...c, testCall: { ...c.testCall, number: c.testCall.number.trim() } }, readStamp(), saved)),
    discard: () => setCfg(saved),
  });
  const limitRows = useLimits(limits);
  const off = saving || pending || loadBlocked;
  const mode = callMode(cfg.testCall);

  return (
    <>
      {loadBlocked ? (
        <Notice tone="error">{`The live settings did not load, so the values below are defaults and cannot be saved. ${error ?? ""}`}</Notice>
      ) : null}
      <SectionCard icon={<PhoneIcon aria-hidden />} title="Calls">
        <div className="flex flex-col gap-ds-xl">
          <SwitchRow
            label="Stop all calls"
            checked={cfg.limits.killSwitch}
            pending={off}
            onCheckedChange={(killSwitch) => patch({ limits: { ...cfg.limits, killSwitch } })}
          />
          <div className="flex flex-col gap-ds-md">
            <p className="text-ds-subhead font-semibold">Who Mesita calls</p>
            <div className="flex flex-wrap gap-ds-sm" role="group" aria-label="Who Mesita calls">
              {MODES.map(([m, label]) => (
                <ChoicePill key={m} active={mode === m} disabled={off} onClick={() => patch({ testCall: withCallMode(cfg.testCall, m) })}>
                  {label}
                </ChoicePill>
              ))}
            </div>
          </div>
          {/* A guest with no phone is called at the test number too. */}
          {mode !== "production" ? (
            <TextField
              className="sm:max-w-sm"
              label="Test number"
              type="tel"
              inputMode="tel"
              autoComplete="tel"
              placeholder="+524445499597"
              value={cfg.testCall.number}
              disabled={off}
              aria-invalid={testInvalid || undefined}
              onChange={(number) => patch({ testCall: { ...cfg.testCall, number } })}
              hint={testInvalid ? <span className="text-ds-status-amber-ink">Needs a leading + and the country code.</span> : undefined}
            />
          ) : null}
        </div>
      </SectionCard>

      <SectionCard icon={<RepeatIcon aria-hidden />} title="Tries">
        <div className="grid gap-ds-md sm:grid-cols-2">
          {TRIES.map((t) => (
            <RetryField
              key={t.name}
              {...t}
              value={cfg.retry[t.name]}
              disabled={off}
              onChange={(v) => patch({ retry: { ...cfg.retry, [t.name]: v } })}
            />
          ))}
        </div>
      </SectionCard>

      <SectionCard icon={<GaugeIcon aria-hidden />} title="Limits">
        {limitsError ? (
          <Notice tone="error" className="mb-ds-lg">{`Couldn't load the two limits per person: ${limitsError}. Reload the page to try again.`}</Notice>
        ) : null}
        <LimitRows
          off={off}
          rows={[
            ...limitRows.rows.map((l) => ({
              ...l,
              per: perOf(l),
              onMax: (max: number) => limitRows.edit(l.key, { max }),
              onEnabled: (enabled: boolean) => limitRows.edit(l.key, { enabled }),
            })),
            {
              key: "place_calls",
              name: "Calls to one place",
              max: cfg.limits.placeCallsPerPlacePerDay,
              ceiling: PLACE_CALLS_MAX,
              per: "day",
              enabled: null,
              onMax: (placeCallsPerPlacePerDay: number) => patch({ limits: { ...cfg.limits, placeCallsPerPlacePerDay } }),
            },
          ]}
        />
      </SectionCard>
    </>
  );
}
