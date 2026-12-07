"use client";

import { useEffect, useRef } from "react";
import { usePathname } from "next/navigation";
import { hasUnsavedEdits } from "@/lib/unsaved-edits";

// An open window runs the JS it loaded, so a shipped change "doesn't show up"
// while business.mesita.ai already serves it (MESITA-3181; the web guest
// app's watcher, MESITA-2777). The bundle bakes in its sha; /api/version reports the
// live one. A mismatch, checked when the window comes back, only marks this
// bundle stale: clicking into the window IS the focus, so reloading right then
// would eat that click. The reload waits for the next screen change or for the
// page to go hidden.
//
// Unlike a guest's app, this one holds forms. Neither reload runs over the
// editor's unsaved drafts, and the hidden one also waits while a field has
// focus or while a field you typed into still holds text (MESITA-6027: a
// half-filled claim, verification or invite form that never registered with
// unsaved-edits, left by tabbing away). That reload then waits for the next
// screen change. It can't loop: after the reload the bundle's sha matches.
// Locally the sha is "dev" and this does nothing.
const LOADED_SHA = process.env.NEXT_PUBLIC_BUILD_SHA ?? "dev";

// Fields that take typed text; a checkbox, radio or button carries no draft.
const TEXT_FIELD = "textarea, input:not([type=checkbox]):not([type=radio]):not([type=hidden]):not([type=submit]):not([type=button]):not([type=reset]):not([type=file]):not([type=range]):not([type=color])";

function fieldHasFocus(): boolean {
  const el = document.activeElement;
  return el instanceof HTMLElement && (el.matches("input, textarea, select") || el.isContentEditable);
}

// The fields the user typed into on this page. Only typed ones count: a
// field the server prefilled is not a draft, so it never holds the reload.
const typed = new Set<HTMLInputElement | HTMLTextAreaElement>();

function rememberTyped(e: Event): void {
  const el = e.target;
  if ((el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) && el.matches(TEXT_FIELD)) typed.add(el);
}

function typedDraftOnPage(): boolean {
  for (const el of typed) {
    if (!el.isConnected) typed.delete(el);
    else if (el.value.trim() !== "") return true;
  }
  return false;
}

export function DeploymentWatcher() {
  const pathname = usePathname();
  const stale = useRef(false);
  const shownPath = useRef(pathname);

  // The URL is already the new screen's, so the reload lands there.
  useEffect(() => {
    if (pathname === shownPath.current) return;
    shownPath.current = pathname;
    if (stale.current && !hasUnsavedEdits()) window.location.reload();
  }, [pathname]);

  useEffect(() => {
    if (LOADED_SHA === "dev") return;

    let checking = false;
    const checkForUpdate = async () => {
      if (checking || stale.current) return;
      checking = true;
      try {
        const res = await fetch("/api/version", { cache: "no-store" });
        if (!res.ok) return;
        const { sha } = (await res.json()) as { sha?: string };
        if (sha && sha !== "dev" && sha !== LOADED_SHA) stale.current = true;
      } catch {
        // Offline or transient: the next return to the window asks again.
      } finally {
        checking = false;
      }
    };

    const onVisibility = () => {
      if (document.visibilityState === "hidden") {
        if (stale.current && !hasUnsavedEdits() && !fieldHasFocus() && !typedDraftOnPage()) window.location.reload();
        return;
      }
      void checkForUpdate();
    };
    const onFocus = () => void checkForUpdate();
    document.addEventListener("input", rememberTyped, true);
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("focus", onFocus);
    return () => {
      document.removeEventListener("input", rememberTyped, true);
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("focus", onFocus);
      typed.clear();
    };
  }, []);

  return null;
}
