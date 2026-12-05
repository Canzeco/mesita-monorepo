"use client";

// Configurations › Flags (MESITA-5537): one switch per feature flag.
//
// The rows come from the server, each with the server path that reads it, so
// a flag nothing reads yet says Not wired beside itself. Save sends only the
// flags that changed, with the `updatedAt` this page last saw, so a page
// someone saved under is refused instead of writing over it (MESITA-5569);
// `loadError` blocks Save so a failed read can never write over the live
// singleton (MESITA-737).

import { useMemo } from "react";
import { Flag } from "lucide-react";
import { EmptyState, Notice, SectionCard, SwitchRow } from "@/components/admin-ui";
import { KnobState, SaveRow } from "@/components/admin-ui/config";
import { useConfigEditor } from "@/components/admin-ui/use-config-editor";
import { getFlags, updateFlags } from "./actions";
import { flagChanges, type FlagRow } from "./flags";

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

  const dirty = useMemo(() => Object.keys(flagChanges(cfg, saved)).length > 0, [cfg, saved]);

  const flip = (name: string, on: boolean) => {
    setCfg((rows) => rows.map((r) => (r.name === name ? { ...r, on } : r)));
    setOk(false);
  };

  const save = () => saveWith((rows) => updateFlags(flagChanges(rows, saved), updatedAt));

  return (
    <SectionCard
      icon={<Flag />}
      title="Feature flags"
      subtitle="Off hides the work. On shows it in production from the next request."
    >
      <div className="mt-5 flex flex-col gap-3">
        {cfg.length === 0 && !loadBlocked ? <EmptyState>No flags right now.</EmptyState> : null}
        {cfg.map((row) => (
          <SwitchRow
            key={row.name}
            label={row.name}
            hint={row.about}
            state={
              row.reader ? (
                <KnobState kind="enforced" reason={row.reader} />
              ) : (
                <KnobState kind="not-wired" reason="Nothing reads it yet." />
              )
            }
            checked={row.on}
            pending={pending}
            onCheckedChange={(on) => flip(row.name, on)}
          />
        ))}
      </div>
      <SaveRow
        pending={pending}
        dirty={dirty}
        ok={ok}
        onClick={save}
        loadError={loadBlocked ? (error ?? "Failed to load the flags") : null}
      />
      {error && <Notice className="mt-4">{error}</Notice>}
    </SectionCard>
  );
}
