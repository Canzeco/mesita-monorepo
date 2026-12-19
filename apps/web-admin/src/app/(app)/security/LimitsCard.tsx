"use client";

// Settings › Etcetera › the Limits card: one row per limit, its number and
// its switch, under the page's one Save. No hits, no Recent hits card: a
// Settings page shows no logs (Pato, 2026-12-18, MESITA-7374).

import { GaugeIcon } from "@phosphor-icons/react";
import { EmptyState, Notice, SectionCard } from "@/components/admin-ui";
import type { AdminLimit } from "./actions";
import { LimitRows, perOf } from "./LimitRows";
import { useLimits } from "./use-limits";

export function LimitsCard({ initial, loadError }: { initial: readonly AdminLimit[]; loadError: string | null }) {
  const { rows, edit, saving } = useLimits(initial);
  return (
    <SectionCard icon={<GaugeIcon aria-hidden />} title="Limits">
      {loadError ? (
        <Notice tone="error">{`Couldn't load the limits: ${loadError}. Reload the page to try again.`}</Notice>
      ) : rows.length === 0 ? (
        <EmptyState>No limit is defined.</EmptyState>
      ) : (
        <LimitRows
          off={saving}
          rows={rows.map((l) => ({
            ...l,
            per: perOf(l),
            onMax: (max) => edit(l.key, { max }),
            onEnabled: (enabled) => edit(l.key, { enabled }),
          }))}
        />
      )}
    </SectionCard>
  );
}
