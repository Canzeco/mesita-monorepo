"use client";

// business.mesita.ai's front door: the sign-in, nothing else (MESITA-6857,
// Pato 2026-12-13: "business.mesita.ai should not have landing. its a
// direct sign page"; it was a landing with a hero, How it works and Getting
// started, MESITA-3663/5769). A client component so the page around it is
// static (MESITA-5898): the words come from the catalogs in the language
// PublicI18n reads from this browser, the sign-in error from the URL.
//
// The phone app's bar stays on top (Pato 2026-12-11, MESITA-6641). Then two
// panels (Pato 2026-12-18, MESITA-7396: "image at the left, login at the
// right"): a restaurant's photo with what Mesita brings a place, and the
// sign-in. Under 1024px the photo is a short band over the sign-in.
//
// Google, then an emailed code (MESITA-7565, Pato 2026-12-20).

import { Suspense } from "react";
import Image from "next/image";
import { useSearchParams } from "next/navigation";
import { MesitaBetaTag } from "@/components/brand/MesitaBetaTag";
import { MesitaMark } from "@/components/brand/MesitaMark";
import { AppBar } from "@/components/shell/AppBar";
import { EmailCodeSignIn } from "@/components/auth/EmailCodeSignIn";
import { GoogleSignInButton } from "@/components/auth/GoogleSignInButton";
import { useT } from "@/i18n/useT";
import { ERROR_BOX_CLASS } from "@/lib/ui-classes";

const ERROR_KEYS: Record<string, string> = {
  oauth_failed: "signin.errorOauthFailed",
  google_only: "signin.errorGoogleOnly",
};

/** The reason the last sign-in failed, from `?error=` (the OAuth callback,
 *  or /auth/signout for a session the Business door refuses). */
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
      <main className="flex flex-1 flex-col lg:grid lg:grid-cols-2">
        <div className="relative h-[34dvh] min-h-52 overflow-hidden bg-[#1c1410] lg:h-auto">
          <Image src="/signin.webp" alt="" fill priority sizes="(min-width: 1024px) 90vw, 100vw" className="object-cover object-[68%_20%]" />
          <div className="absolute inset-0 bg-linear-to-t from-black/80 via-black/20 to-transparent" aria-hidden />
          <div className="absolute inset-x-0 bottom-0 flex flex-col gap-2 p-5 text-white sm:p-8 lg:gap-3 lg:p-12 xl:p-16">
            <p className="max-w-lg text-2xl leading-tight font-semibold tracking-[-0.02em] text-balance lg:text-4xl xl:text-5xl xl:leading-[1.1]">
              {t("signin.promise")}
            </p>
            <p className="max-w-md text-sm leading-relaxed text-balance text-white/85 lg:text-base">{t("signin.promiseLine")}</p>
          </div>
        </div>
        <div className="bg-card flex flex-1 flex-col px-5 py-10 sm:px-8 lg:px-12 lg:py-8">
          <div className="mx-auto flex w-full max-w-sm flex-1 flex-col justify-start gap-6 sm:justify-center">
            <MesitaMark className="h-12 w-12" />
            <div className="flex flex-col gap-2">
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
            <div className="text-muted-foreground flex items-center gap-3 text-sm" aria-hidden>
              <span className="bg-border h-px flex-1" />
              {t("signin.or")}
              <span className="bg-border h-px flex-1" />
            </div>
            <EmailCodeSignIn />
          </div>
          <nav aria-label={t("signin.label.legal")} className="text-muted-foreground mx-auto flex w-full max-w-sm gap-5 pt-8 text-sm">
            <a href="https://mesita.ai/terms" className="hover:text-foreground inline-flex min-h-11 items-center">{t("signin.label.terms")}</a>
            <a href="https://mesita.ai/privacy" className="hover:text-foreground inline-flex min-h-11 items-center">{t("signin.label.privacy")}</a>
          </nav>
        </div>
      </main>
    </div>
  );
}
