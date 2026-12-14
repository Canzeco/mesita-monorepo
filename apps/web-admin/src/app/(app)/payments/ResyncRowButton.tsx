"use client";

// The fix line of a failed webhook event (MESITA-6474): resync the Premier
// subscription row its detail names, through admin-premier-ops (audited, the
// same Resync as the Premier subscriptions card), then reload the page.

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/admin-ui";
import { resyncPremierSubscription } from "./premier-ops";

export function ResyncRowButton({ rowId }: { rowId: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState<string | null>(null);

  async function resync() {
    setBusy(true);
    setSaid(null);
    const r = await resyncPremierSubscription(rowId);
    setBusy(false);
    if (!r.ok) {
      setSaid(r.error);
      return;
    }
    setSaid(`Resynced: ${r.outcome ?? "done"}${r.error_code ? ` (${r.error_code})` : ""}`);
    router.refresh();
  }

  return (
    <div className="flex flex-col items-end gap-1">
      <Button size="sm" tone="secondary" pending={busy} onClick={resync}>Resync row</Button>
      {said ? <span className="text-xs text-muted-foreground">{said}</span> : null}
    </div>
  );
}
