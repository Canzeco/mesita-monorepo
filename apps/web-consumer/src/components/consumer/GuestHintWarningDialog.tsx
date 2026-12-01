"use client";

import { LocalDialog } from "@/components/consumer/overlay/LocalOverlay";

// THE GUEST-HINT WARNING (MESITA-5113): the phone's Offers button opens this
// page in its in-app browser sheet, carrying the phone's signed-in guest as
// `?appGuest=`. When the guest signed in here differs from that hint, a
// charge would move the WEB account's credit, not the phone's: a plain
// two-button confirm asks before it goes through, the same pattern as
// RemoveSavedDialog.
export function GuestHintWarningDialog({
  open,
  onConfirm,
  onCancel,
}: {
  open: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  return (
    <LocalDialog open={open} onClose={onCancel} ariaLabel="Different guest signed in">
      <div className="p-5" data-guest-hint-warning>
        <p className="text-foreground text-lg font-semibold">Different guest signed in</p>
        <p className="text-muted-foreground mt-1 text-sm">
          You&apos;re signed in here as a different guest than in the app. Buying now spends this web
          account&apos;s money, not the app&apos;s.
        </p>
        <div className="mt-5 grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={onCancel}
            className="border-border bg-card text-foreground hover:bg-muted h-12 rounded-full border text-base font-semibold transition"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={onConfirm}
            className="bg-foreground text-background h-12 rounded-full text-base font-semibold transition hover:opacity-90"
          >
            Continue
          </button>
        </div>
      </div>
    </LocalDialog>
  );
}
