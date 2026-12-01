"use client";

import { useState } from "react";
import { Spinner } from "@/components/shared";
import { useBrowserSupabase } from "@/lib/supabase/browser";
import { cn } from "@/lib/utils";
import { AUTH_ALT_BUTTON, AUTH_BUTTON_SIZE, AUTH_NEXT_COOKIE } from "./auth-ui";
import { LastUsedTag, rememberSignWay } from "./last-sign-in";

// Continue with Google (MESITA-5295, Pato: "Google (ask for phone on
// onboarding, optional, verification)"). A white button on the sign photo,
// the same size as the phone's green one. Google's account chooser opens
// every time, so a shared browser can switch accounts.
//
// Continue with Google (MESITA-5334): one of the three stacked ways in,
// full width, with "Last used" when this device last came in by Google.
export function GoogleSignInButton({ next, lastUsed = false }: { next: string | null; lastUsed?: boolean }) {
  const supabase = useBrowserSupabase();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const start = async () => {
    setPending(true);
    setError(null);
    document.cookie = next
      ? `${AUTH_NEXT_COOKIE}=${encodeURIComponent(next)}; path=/; max-age=600; samesite=lax`
      : `${AUTH_NEXT_COOKIE}=; path=/; max-age=0`;
    const { error: oauthError } = await supabase.auth.signInWithOAuth({
      provider: "google",
      options: {
        redirectTo: `${window.location.origin}/auth/callback`,
        queryParams: { prompt: "select_account" },
      },
    });
    // On success the browser is already on its way to Google.
    if (oauthError) {
      setError("Google sign-in didn't start. Try again.");
      setPending(false);
      return;
    }
    rememberSignWay("google");
  };

  return (
    <div className="flex flex-col gap-2">
      <button
        type="button"
        onClick={() => void start()}
        disabled={pending}
        // An outlined pill beside Email (MESITA-5298); a full white button
        // under an "or" before.
        className={cn("relative", AUTH_BUTTON_SIZE, AUTH_ALT_BUTTON)}
      >
        {pending ? <Spinner size="sm" className="border-white/40 border-t-white" /> : <GoogleGlyph />}
        Continue with Google
        {lastUsed && <LastUsedTag />}
      </button>
      {error && <p className="text-destructive rounded-lg bg-white px-3 py-2 text-sm">{error}</p>}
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
