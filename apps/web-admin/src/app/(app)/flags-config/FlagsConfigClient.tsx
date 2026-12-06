"use client";

// Configurations › Flags (MESITA-5537): one switch per feature flag.
//
// The rows come from the server, each with the server path that reads it, so
// a flag nothing reads yet says Not wired beside itself. Save sends only the
// flags that changed, with the `updatedAt` this page last saw, so a page
// someone saved under is refused instead of writing over it (MESITA-5569);
// `loadError` blocks Save so a failed read can never write over the live
// singleton (MESITA-737).
//
// Design pass (MESITA-5721): a switch here turns a feature on in production,
// so every row says On or Off in words beside the switch, a flipped row says
// Unsaved until Save lands, and a long flag name or reader path wraps inside
// the row at 375 px instead of pushing the page sideways. A refused save and
// a failed read both offer Reload.

import { useMemo } from "react";
import { Flag } from "lucide-react";
import { Button, Chip, EmptyState, Notice, SectionCard, SwitchRow } from "@/components/admin-ui";
import { KnobState, SaveRow } from "@/components/admin-ui/config";
import { useConfigEditor } from "@/components/admin-ui/use-config-editor";
import { getFlags, updateFlags } from "./actions";
import { FLAGS_CONFLICT, flagChanges, type FlagRow } from "./flags";

/** Long snake_case names and reader paths break anywhere rather than overflow. */
const WRAP = "min-w-0 [overflow-wrap:anywhere]";

export function FlagsConfigClient({
  initialConfig,
  initialUpdatedAt,
  loadError,
}: {
  initialConfig: FlagRow[];
  initialUpdatedAt: string | null;
  loadError: string | null;
}) {
  const { cfg, setCfg, saved, setOk, pending, error, loadBlocked, ok, updatedAt, saveWith } = useConfigEditor({
    initialConfig,
    initialUpdatedAt,
    loadError,
    load: getFlags,
  });

  const changes = useMemo(() => flagChanges(cfg, saved), [cfg, saved]);
  const changed = Object.keys(changes).length;
  const dirty = changed > 0;
  const onCount = cfg.filter((r) => r.on).length;

  const flip = (name: string, on: boolean) => {
    setCfg((rows) => rows.map((r) => (r.name === name ? { ...r, on } : r)));
    setOk(false);
  };

  const save = () => saveWith((rows) => updateFlags(flagChanges(rows, saved), updatedAt, saved));

  // A refused save (someone saved since this page loaded) and a failed read
  // both clear on a fresh load; any other save error is the server's words.
  const reloadable = loadBlocked || error === FLAGS_CONFLICT;

  return (
    <SectionCard
      icon={<Flag />}
      title="Feature flags"
      subtitle="Off hides the work. On shows it in production from the next request."
    >
      {cfg.length > 0 ? (
        <p className="text-muted-foreground mt-4 text-sm tabular-nums" aria-live="polite">
          {onCount} on · {cfg.length - onCount} off
          {dirty ? ` · ${changed} not saved` : null}
        </p>
      ) : null}
      <div className="mt-4 flex flex-col gap-3">
        {cfg.length === 0 && !loadBlocked ? (
          <EmptyState>No flags right now. Work that ships dark adds its flag here.</EmptyState>
        ) : null}
        {cfg.map((row) => {
          const unsaved = row.name in changes;
          return (
            <SwitchRow
              key={row.name}
              label={<span className={WRAP}>{row.name}</span>}
              switchLabel={row.name}
              hint={row.about || undefined}
              state={
                <span className={`${WRAP} mt-1 flex flex-col items-start gap-2`}>
                  <span className="inline-flex flex-wrap items-center gap-1.5">
                    <Chip tone={row.on ? "success" : "neutral"} dot={row.on}>
                      {row.on ? "On" : "Off"}
                    </Chip>
                    {unsaved ? <Chip tone="warning">Unsaved</Chip> : null}
                  </span>
                  {row.reader ? (
                    <KnobState kind="enforced" reason={row.reader} />
                  ) : (
                    <KnobState kind="not-wired" reason="Nothing reads it yet." />
                  )}
                </span>
              }
              checked={row.on}
              pending={pending}
              onCheckedChange={(on) => flip(row.name, on)}
            />
          );
        })}
      </div>
      <SaveRow
        pending={pending}
        dirty={dirty}
        ok={ok}
        onClick={save}
        loadError={loadBlocked ? (error ?? "Failed to load the flags") : null}
      />
      {error ? (
        <Notice tone={error === FLAGS_CONFLICT ? "warning" : "error"} className="mt-4">
          <span className="flex flex-wrap items-center justify-between gap-3">
            <span className={WRAP}>
              {error === FLAGS_CONFLICT
                ? "Someone saved the flags since this page loaded. Reload to see their switches, then flip yours again."
                : error}
            </span>
            {reloadable ? (
              <Button size="sm" tone="secondary" onClick={() => window.location.reload()}>
                Reload
              </Button>
            ) : null}
          </span>
        </Notice>
      ) : null}
    </SectionCard>
  );
}
