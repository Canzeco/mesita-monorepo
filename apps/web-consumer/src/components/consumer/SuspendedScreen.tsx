"use client";

// THE SUSPENDED SCREEN (MESITA-4899): over the whole app, with the one way out.

import { useEffect, useRef, useSyncExternalStore } from "react";
import { ShieldAlert } from "lucide-react";
import { MESITA_SUPPORT_EMAIL } from "@/lib/mesita-contact";
import { clearSuspended, onSuspended, readSuspended } from "@/lib/suspended";
import { Z_SUSPENDED_SCREEN } from "@/lib/z-index";
import { cn } from "@/lib/utils";
import { useBrowserSupabase } from "@/lib/supabase/browser";
import { useT } from "@/i18n/useT";

/** Marks everything outside `keep` inert, up to <body>: each ancestor's
 *  other children. Returns the undo, which clears only what it set. */
function inertOutside(keep: HTMLElement): () => void {
  const set: HTMLElement[] = [];
  let node: HTMLElement | null = keep;
  while (node && node !== document.body) {
    const parent: HTMLElement | null = node.parentElement;
    if (!parent) break;
    for (const sibling of Array.from(parent.children)) {
      if (sibling === node || !(sibling instanceof HTMLElement)) continue;
      if (sibling.inert || sibling.tagName === "SCRIPT") continue;
      sibling.inert = true;
      set.push(sibling);
    }
    node = parent;
  }
  return () => {
    for (const el of set) el.inert = false;
  };
}

export function SuspendedScreen() {
  const t = useT();
  const supabase = useBrowserSupabase();
  const on = useSyncExternalStore(onSuspended, readSuspended, () => false);
  // SIGNING OUT OR CHANGING ACCOUNT lifts it (MESITA-6105): the flag belongs
  // to the account that was answered `suspended`, not to the tab.
  useEffect(() => {
    let owner: string | null | undefined;
    const { data } = supabase.auth.onAuthStateChange((event, session) => {
      const id = session?.user?.id ?? null;
      if (event === "SIGNED_OUT" || (owner !== undefined && id !== owner)) clearSuspended();
      owner = id;
    });
    return () => data.subscription.unsubscribe();
  }, [supabase]);
  const root = useRef<HTMLDivElement>(null);
  const title = useRef<HTMLHeadingElement>(null);
  // A MODAL THAT ACTS ONE (MESITA-6058): on open the title takes focus and
  // the rest of the app goes inert, so Tab and a screen reader stay here.
  useEffect(() => {
    if (!on || !root.current) return;
    const undo = inertOutside(root.current);
    title.current?.focus();
    return undo;
  }, [on]);
  if (!on) return null;
  return (
    <div
      ref={root}
      className={cn("bg-card fixed inset-0 flex flex-col items-center justify-center gap-3 px-6 text-center", Z_SUSPENDED_SCREEN)}
      role="alertdialog"
      aria-modal
      aria-labelledby="suspended-title"
      data-suspended
    >
      <ShieldAlert className="h-12 w-12 text-red-700" aria-hidden />
      <h1 ref={title} id="suspended-title" tabIndex={-1} className="text-xl font-semibold outline-none">
        {t("me.suspended.title")}
      </h1>
      <p className="text-muted-foreground max-w-xs text-base">{t("me.suspended.line")}</p>
      <a href={`mailto:${MESITA_SUPPORT_EMAIL}`} className="bg-foreground text-background mt-2 flex min-h-12 items-center justify-center rounded-full px-6 text-base font-semibold">
        Write to us
      </a>
      <p className="text-muted-foreground text-sm">{MESITA_SUPPORT_EMAIL}</p>
    </div>
  );
}
