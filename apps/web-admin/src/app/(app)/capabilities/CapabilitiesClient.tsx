"use client";

// Capabilities (MESITA-7700): one box, five switches, under the page's one
// Save. A switch that goes off hides a whole product for every guest and
// every place at the next request, so each one is named in the confirm. A
// product with no page yet is greyed and says so (MESITA-7738); one left on
// can still go off.

import { ToggleRightIcon } from "@phosphor-icons/react";
import { Notice, SectionCard, SwitchRow, usePageSave } from "@/components/admin-ui";
import { useConfigEditor } from "@/components/admin-ui/use-config-editor";
import { getCapabilities, updateCapabilities } from "./actions";
import { type Capabilities, CAPABILITY_ROWS } from "./catalog";

export function CapabilitiesClient({
  initialConfig,
  initialUpdatedAt,
  loadError,
}: {
  initialConfig: Capabilities;
  initialUpdatedAt: string | null;
  loadError: string | null;
}) {
  const { cfg, setCfg, saved, pending, error, loadBlocked, readStamp, saveWith } = useConfigEditor({
    initialConfig,
    initialUpdatedAt,
    loadError,
    load: getCapabilities,
  });
  const moved = CAPABILITY_ROWS.filter((r) => cfg[r.key] !== saved[r.key]);
  const saving = usePageSave("Capabilities", {
    dirty: moved.length > 0,
    blocked: loadBlocked,
    confirm:
      moved.length > 0 ? (
        <ul className="flex flex-col gap-ds-xs text-ds-subhead">
          {moved.map((r) => (
            <li key={r.key}>
              {cfg[r.key]
                ? `${r.label} comes back everywhere, for every guest and every place.`
                : `${r.label} is hidden everywhere, for every guest and every place.`}
            </li>
          ))}
        </ul>
      ) : null,
    save: () => saveWith((c) => updateCapabilities(c, readStamp(), saved)),
    discard: () => setCfg(saved),
  });
  const off = saving || pending || loadBlocked;

  return (
    <>
      {loadBlocked ? (
        <Notice tone="error">{`The live switches did not load, so the ones below are defaults and cannot be saved. ${error ?? ""}`}</Notice>
      ) : null}
      <SectionCard icon={<ToggleRightIcon aria-hidden />} title="Products">
        <div className="flex flex-col gap-ds-md">
          {CAPABILITY_ROWS.map((r) => (
            <SwitchRow
              key={r.key}
              label={r.label}
              hint={r.built ? undefined : "Not built yet"}
              checked={cfg[r.key]}
              disabled={!r.built && !cfg[r.key]}
              pending={off}
              onCheckedChange={(on) => setCfg((c) => ({ ...c, [r.key]: on }))}
            />
          ))}
        </div>
      </SectionCard>
    </>
  );
}
