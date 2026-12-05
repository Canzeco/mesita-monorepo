"use client";

// Manage › Notifications (MESITA-5728): one switch per event type, deciding
// whether it sends a push.
//
// The rows are the server's, in the server's order. A flip saves at once,
// only that switch, with the `updatedAt` this page last saw: the switch moves
// only when the server answers with what it wrote, so a refused save (409, a
// page someone saved under) changes nothing on screen and says to reload.
// `loadError` disables every switch so a failed read can never write over the
// live singleton (MESITA-737).

import { Bell } from "lucide-react";
import { EmptyState, Notice, SectionCard, SwitchRow } from "@/components/admin-ui";
import { KnobState } from "@/components/admin-ui/config";
import { useConfigEditor } from "@/components/admin-ui/use-config-editor";
import { getNotifications, updateNotification } from "./actions";
import { type PushSwitchRow, WHEN_IT_FIRES } from "./switches";

export function NotificationsClient({
  initialConfig,
  initialUpdatedAt,
  loadError,
}: {
  initialConfig: PushSwitchRow[];
  initialUpdatedAt: string | null;
  loadError: string | null;
}) {
  const { cfg, pending, error, loadBlocked, ok, updatedAt, saveWith } = useConfigEditor({
    initialConfig,
    initialUpdatedAt,
    loadError,
    load: getNotifications,
  });

  const flip = (name: string, on: boolean) => saveWith(() => updateNotification(name, on, updatedAt));

  return (
    <SectionCard
      icon={<Bell />}
      title="Push by event"
      subtitle="On sends a push to the guest's phone. Off sends none."
    >
      <div className="mt-5 flex flex-col gap-3">
        {cfg.length === 0 && !loadBlocked ? <EmptyState>No event types right now.</EmptyState> : null}
        {cfg.map((row) => (
          <SwitchRow
            key={row.name}
            label={row.label}
            hint={WHEN_IT_FIRES[row.name]}
            state={<KnobState kind="not-wired" reason="No sender asks this switch yet." />}
            checked={row.on}
            pending={pending}
            disabled={loadBlocked}
            onCheckedChange={(on) => flip(row.name, on)}
          />
        ))}
      </div>
      {loadBlocked ? (
        <Notice className="mt-4">{error ?? "Failed to load the switches"}</Notice>
      ) : error ? (
        <Notice className="mt-4">{error}</Notice>
      ) : ok ? (
        <Notice tone="success" className="mt-4">
          Saved.
        </Notice>
      ) : null}
    </SectionCard>
  );
}
