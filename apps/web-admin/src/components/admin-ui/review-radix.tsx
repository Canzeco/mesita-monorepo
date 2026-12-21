"use client";

// What a row's one button opens on Revisions (MESITA-7449): the facts, and the
// decisions, each its own button. It behaves as the kit's ConfirmDialog does:
// focus lands on Close, nothing closes while a decision runs, and a decision
// that throws keeps the dialog open with its sentence inside. The caller closes
// it on success.

import { useEffect, useReducer, useRef, useState } from "react";
import { Button } from "./button";
import { confirmReducer, escapeCloses, runConfirm } from "./confirm-core";
import { Notice } from "./notice";
import { AlertDialog, AlertDialogContent, AlertDialogDescription, AlertDialogTitle } from "./ui/alert-dialog";

export type ReviewAction = { label: string; tone?: "primary" | "secondary" | "danger"; disabled?: boolean; run: () => Promise<void> };

export type ReviewProps = { title: string; actions: ReviewAction[]; onClose: () => void; children: React.ReactNode };

export function ReviewDialogRadix({ title, actions, onClose, children }: ReviewProps) {
  const [state, dispatch] = useReducer(confirmReducer, { pending: false, error: null });
  const [running, setRunning] = useState<string | null>(null);
  const close = useRef<HTMLButtonElement>(null);
  // Focus returns to the row's button.
  const opener = useRef<HTMLElement | null>(typeof document !== "undefined" && document.activeElement instanceof HTMLElement ? document.activeElement : null);
  useEffect(() => {
    const el = opener.current;
    close.current?.focus();
    return () => el?.focus();
  }, []);

  return (
    <AlertDialog open>
      <AlertDialogContent
        className="max-h-[85dvh] overflow-y-auto sm:max-w-2xl"
        onOpenAutoFocus={(e) => e.preventDefault()}
        onEscapeKeyDown={(e) => {
          e.preventDefault();
          if (escapeCloses(state.pending)) onClose();
        }}
      >
        <AlertDialogTitle className="text-ds-headline font-sans font-semibold">{title}</AlertDialogTitle>
        <AlertDialogDescription asChild>
          <div className="text-ds-ink text-ds-subhead mt-ds-sm flex flex-col gap-ds-md">{children}</div>
        </AlertDialogDescription>
        {state.error ? <Notice className="mt-ds-md">{state.error}</Notice> : null}
        <div className="mt-ds-xl flex flex-col-reverse gap-ds-sm sm:flex-row sm:justify-end">
          <Button ref={close} tone="secondary" disabled={state.pending} onClick={onClose}>
            Close
          </Button>
          {actions.map((a) => (
            <Button
              key={a.label}
              tone={a.tone ?? "primary"}
              disabled={a.disabled || state.pending}
              pending={state.pending && running === a.label}
              onClick={() => {
                setRunning(a.label);
                void runConfirm(a.run, dispatch);
              }}
            >
              {a.label}
            </Button>
          ))}
        </div>
      </AlertDialogContent>
    </AlertDialog>
  );
}
