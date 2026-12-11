"use client";

// The hop after Google (MESITA-5769). The page itself only redirects, but it
// waits on business-identity-get first (a first sign-in creates the account
// there), so without this the owner looks at a blank page. Same mark, same
// words as the step they just took.

import { Loader2 } from "lucide-react";
import { MesitaMark } from "@/components/brand/MesitaMark";
import { AppBar } from "@/components/shell/AppBar";
import { OnboardingSteps } from "@/components/claim/OnboardingSteps";
import { PublicI18n } from "@/i18n/I18nProvider";
import { useT } from "@/i18n/useT";

// /auth/* has no console layout (MESITA-5898), so the hop brings its own
// language provider: the choice saved on this browser.
export default function SigningInPage() {
  return (
    <PublicI18n>
      <SigningIn />
    </PublicI18n>
  );
}

function SigningIn() {
  const t = useT();
  return (
    <div className="bg-background text-foreground flex min-h-dvh flex-col">
      {/* The phone app's bar (MESITA-6641), as on every page. */}
      <AppBar />
      <main className="flex flex-1 items-center justify-center px-5">
        <div role="status" className="flex w-full max-w-sm flex-col items-center gap-5 text-center">
          <MesitaMark className="h-10 w-10" />
          <div className="flex flex-col items-center gap-1">
            <p className="inline-flex items-center gap-2 text-lg font-semibold tracking-tight">
              <Loader2 className="size-4 animate-spin" aria-hidden />
              {t("signin.signingIn")}
            </p>
            <p className="text-muted-foreground text-sm">{t("signin.signingInSub")}</p>
          </div>
          <OnboardingSteps current={2} className="w-full" />
        </div>
      </main>
    </div>
  );
}
