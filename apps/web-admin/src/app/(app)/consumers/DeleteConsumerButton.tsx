"use client";

// Admin › Objects › Consumers › Delete account (MESITA-7377): the guest's own
// close, run by an admin. Mesita One ends first; money and reservation history
// stay; nothing is refunded. Locked credit Mesita still owes the guest is
// named and asked about once more before the close goes on.

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button, ConfirmDialog } from "@/components/admin-ui";
import { money } from "@/lib/format";
import { closeConsumer, type Consumer } from "./actions";

export function DeleteConsumerButton({ consumer }: { consumer: Consumer }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** The amounts the guest is still owed, once the EF has named them. */
  const [owed, setOwed] = useState<string | null>(null);

  const start = () => {
    setError(null);
    setOwed(null);
    setOpen(true);
  };

  const confirm = async () => {
    setError(null);
    setBusy(true);
    try {
      const r = await closeConsumer(consumer.id, owed !== null);
      if (r.ok) {
        setOpen(false);
        router.refresh();
        return;
      }
      if (r.code === "unpaid_refund" && r.refunds?.length) {
        setOwed(r.refunds.map((x) => money(x.amount_cents, x.currency)).join(" + "));
        return;
      }
      setError(r.error);
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <Button tone="secondary" size="sm" onClick={start}>Delete account</Button>
      <ConfirmDialog
        open={open}
        busy={busy}
        error={error}
        danger
        title={`Delete ${consumer.name}'s account?`}
        body={
          <div className="flex flex-col gap-ds-sm text-ds-subhead">
            <p>
              This closes the account the same way the guest closes it: Mesita One ends, their personal details are
              removed, and their money and reservation history stays. It cannot be undone.
            </p>
            {owed ? (
              <p className="font-semibold">
                Mesita still has to pay this guest {owed} of locked credit. Once the account is closed they can&apos;t add
                the bank account it is paid to. Delete anyway?
              </p>
            ) : null}
          </div>
        }
        confirmLabel={owed ? "Delete anyway" : "Delete account"}
        onConfirm={confirm}
        onCancel={() => setOpen(false)}
      />
    </>
  );
}
