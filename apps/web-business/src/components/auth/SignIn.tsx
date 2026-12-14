"use client";

// business.mesita.ai's front door: the sign-in, nothing else (MESITA-6857,
// Pato 2026-12-13: "business.mesita.ai should not have landing. its a
// direct sign page"; it was a landing with a hero, How it works and Getting
// started, MESITA-3663/5769). A client component so the page around it is
// static (MESITA-5898): the words come from the catalogs in the language
// PublicI18n reads from this browser, the sign-in error from the URL.
//
// The phone app's bar stays on top (Pato 2026-12-11, MESITA-6641). Then one
// centered column: the mark, "Mesita Business", one line, the error if any,
// the Google button, "Google accounts only".

import { Suspense } from "react";
import { useSearchParams } from "next/navigation";
import { MesitaBetaTag } from "@/components/brand/MesitaBetaTag";
import { MesitaMark } from "@/components/brand/MesitaMark";
import { AppBar } from "@/components/shell/AppBar";
import { GoogleSignInButton } from "@/components/auth/GoogleSignInButton";
import { useT } from "@/i18n/useT";
import { ERROR_BOX_CLASS } from "@/lib/ui-classes";

const ERROR_KEYS: Record<string, string> = {
  oauth_failed: "signin.errorOauthFailed",
  google_only: "signin.errorGoogleOnly",
};

/** The reason the last sign-in failed, from `?error=` (the OAuth callback,
 *  or /auth/signout for a session that is not a Google account). */
function SignInError() {
  const t = useT();
  const error = useSearchParams().get("error");
  const errorKey = error ? ERROR_KEYS[error] : null;
  if (!errorKey) return null;
  return (
    <p role="alert" className={`${ERROR_BOX_CLASS} w-full text-sm leading-relaxed`}>
      {t(errorKey)}
    </p>
  );
}

/** `display` is the Outfit class the page loads (the word "Mesita"). */
export function SignIn({ display }: { display: string }) {
  const t = useT();
  return (
    <div className="bg-background text-foreground flex min-h-dvh flex-col">
      <AppBar />
      <main className="flex flex-1 items-center justify-center px-5 py-12">
        <div className="flex w-full max-w-sm flex-col items-center gap-6 text-center">
          <MesitaMark className="h-14 w-14" />
          <div className="flex flex-col items-center gap-2">
            <h1 className={`${display} flex items-center text-[32px] leading-none font-bold tracking-[-0.03em]`}>
              Mesita Business
              <MesitaBetaTag />
            </h1>
            <p className="text-muted-foreground text-base leading-relaxed">{t("signin.line")}</p>
          </div>
          <Suspense fallback={null}>
            <SignInError />
          </Suspense>
          <GoogleSignInButton className="bg-foreground text-background h-13 w-full px-7 text-base hover:opacity-90" />
          <p className="text-muted-foreground text-xs">{t("signin.googleOnly")}</p>
        </div>
      </main>
    </div>
  );
}
