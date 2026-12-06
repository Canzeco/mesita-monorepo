"use client";

import { useEffect, useState } from "react";
import { Spinner } from "@/components/shared";
import { useBrowserSupabase } from "@/lib/supabase/browser";
import { cn } from "@/lib/utils";
import {
  AUTH_ALT_BUTTON,
  AUTH_BUTTON_SIZE,
  AUTH_NEXT_COOKIE,
  AUTH_WAY_COOKIE,
} from "./auth-ui";
import { LastUsedTag } from "./last-sign-in";

// Continue with Apple or Google (MESITA-5295 Google, MESITA-5404 Apple):
// an outlined pill on the sign photo, the same size as the phone's green
// one. Both leave for the provider and come back to /auth/callback, which
// turns the code into the session. Google's account chooser opens every
// time, so a shared browser can switch accounts; Apple has no such switch.
export type OAuthWay = "apple" | "google";

const LABEL: Record<OAuthWay, string> = { apple: "Apple", google: "Google" };

export function OAuthSignInButton({
  provider,
  next,
  lastUsed = false,
}: {
  provider: OAuthWay;
  next: string | null;
  lastUsed?: boolean;
}) {
  const supabase = useBrowserSupabase();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Back from the provider out of the browser's back-forward cache: the
  // page keeps its memory, so the spinner would never stop. Unstick it.
  useEffect(() => {
    const onShow = (e: PageTransitionEvent) => {
      if (e.persisted) setPending(false);
    };
    window.addEventListener("pageshow", onShow);
    return () => window.removeEventListener("pageshow", onShow);
  }, []);

  const start = async () => {
    setPending(true);
    setError(null);
    // Both ride the round trip to /auth/callback, which reads them once:
    // where to land, and which way to mark "Last used" if the code turns
    // into a session (MESITA-6048). Secure, like every auth cookie.
    document.cookie = next
      ? `${AUTH_NEXT_COOKIE}=${encodeURIComponent(next)}; path=/; max-age=600; samesite=lax; secure`
      : `${AUTH_NEXT_COOKIE}=; path=/; max-age=0; samesite=lax; secure`;
    document.cookie = `${AUTH_WAY_COOKIE}=${provider}; path=/; max-age=600; samesite=lax; secure`;
    const { error: oauthError } = await supabase.auth.signInWithOAuth({
      provider,
      options: {
        redirectTo: `${window.location.origin}/auth/callback`,
        ...(provider === "google" ? { queryParams: { prompt: "select_account" } } : {}),
      },
    });
    // On success the browser is already on its way to the provider.
    if (oauthError) {
      setError(`${LABEL[provider]} sign-in didn't start. Try again.`);
      setPending(false);
    }
  };

  return (
    <div className="flex flex-col gap-2">
      <button
        type="button"
        onClick={() => void start()}
        disabled={pending}
        className={cn("relative", AUTH_BUTTON_SIZE, AUTH_ALT_BUTTON)}
      >
        {pending ? (
          <Spinner size="sm" className="border-white/40 border-t-white" />
        ) : provider === "apple" ? (
          <AppleGlyph />
        ) : (
          <GoogleGlyph />
        )}
        Continue with {LABEL[provider]}
        {lastUsed && <LastUsedTag />}
      </button>
      {error && (
        <p role="alert" className="text-destructive rounded-lg bg-white px-3 py-2 text-sm">
          {error}
        </p>
      )}
    </div>
  );
}

// Google's mark, inline (lucide has no brand marks).
function GoogleGlyph() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden>
      <path fill="#4285F4" d="M23.49 12.27c0-.79-.07-1.54-.19-2.27H12v4.51h6.46c-.28 1.4-1.11 2.59-2.36 3.39v2.82h3.81c2.24-2.07 3.58-5.13 3.58-8.45z" />
      <path fill="#34A853" d="M12 24c3.24 0 5.95-1.07 7.91-2.91l-3.81-2.97c-1.06.72-2.41 1.16-4.1 1.16-3.16 0-5.83-2.13-6.79-5h-4v3.06A12 12 0 0 0 12 24z" />
      <path fill="#FBBC05" d="M5.21 14.27c-.24-.72-.38-1.49-.38-2.27s.14-1.55.38-2.27V6.67h-4A12 12 0 0 0 0 12c0 1.91.46 3.73 1.21 5.33l4-3.06z" />
      <path fill="#EA4335" d="M12 4.74c1.77 0 3.36.61 4.61 1.8l3.39-3.39C17.95 1.19 15.24 0 12 0A12 12 0 0 0 1.21 6.67l4 3.06C6.17 6.87 8.84 4.74 12 4.74z" />
    </svg>
  );
}

// Apple's mark, white on the dark band (Apple's outline button style).
function AppleGlyph() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden fill="currentColor">
      <path d="M16.37 12.74c-.02-2.3 1.88-3.41 1.97-3.46-1.07-1.57-2.74-1.78-3.33-1.8-1.42-.14-2.77.83-3.49.83-.72 0-1.83-.81-3.01-.79-1.55.02-2.98.9-3.78 2.29-1.61 2.8-.41 6.94 1.16 9.21.77 1.11 1.68 2.36 2.88 2.31 1.16-.05 1.59-.75 2.99-.75 1.39 0 1.79.75 3.01.72 1.24-.02 2.03-1.13 2.79-2.25.88-1.29 1.24-2.54 1.26-2.6-.03-.01-2.42-.93-2.45-3.71zM14.08 5.98c.64-.77 1.07-1.85.95-2.92-.92.04-2.03.61-2.69 1.38-.59.68-1.11 1.77-.97 2.82 1.02.08 2.07-.52 2.71-1.28z" />
    </svg>
  );
}
