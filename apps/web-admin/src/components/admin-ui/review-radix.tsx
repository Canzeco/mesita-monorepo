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
        <AlertDialogTitle className="font-display text-base font-semibold">{title}</AlertDialogTitle>
        <AlertDialogDescription asChild>
          <div className="text-foreground mt-2 flex flex-col gap-3 text-sm leading-relaxed">{children}</div>
        </AlertDialogDescription>
        {state.error ? <Notice className="mt-3">{state.error}</Notice> : null}
        <div className="mt-5 flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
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
