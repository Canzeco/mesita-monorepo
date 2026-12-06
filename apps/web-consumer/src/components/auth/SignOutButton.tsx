"use client";

import { useTransition } from "react";
import { LogOut } from "lucide-react";
import { authSignOut } from "@/app/auth/actions";

/**
 * Sign out, then land on `redirectTo`.
 *
 * Alone it is its own <form action>, so it works before hydration. Inside
 * another form (`insideForm`) a form of its own would nest: the server HTML
 * drops the inner <form>, the click submits the outer one and the sign-out
 * never runs (MESITA-6040). There it is a plain button that calls the action.
 */
export function SignOutButton({
  redirectTo,
  className,
  label = "Sign out",
  insideForm = false,
  onSignOut,
}: {
  redirectTo: string;
  className: string;
  label?: string;
  insideForm?: boolean;
  /** Runs right before the sign-out starts (e.g. clear a local draft). */
  onSignOut?: () => void;
}) {
  const [pending, startTransition] = useTransition();

  const content = (
    <>
      <LogOut className="h-4 w-4" />
      {label}
    </>
  );

  if (insideForm) {
    return (
      <button
        type="button"
        aria-label={label}
        title={label}
        className={className}
        disabled={pending}
        onClick={() => {
          onSignOut?.();
          startTransition(() => authSignOut(redirectTo, new FormData()));
        }}
      >
        {content}
      </button>
    );
  }

  return (
    <form
      action={authSignOut.bind(null, redirectTo)}
      onSubmit={onSignOut}
      className="contents"
    >
      <button
        type="submit"
        aria-label={label}
        title={label}
        className={className}
      >
        {content}
      </button>
    </form>
  );
}
