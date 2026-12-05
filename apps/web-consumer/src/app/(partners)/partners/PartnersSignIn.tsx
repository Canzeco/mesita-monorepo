"use client";

import { CoverAuthLayout } from "@/components/auth/CoverAuthLayout";
import { SignOptions } from "@/components/auth/SignOptions";
import { consumerAuthDestination } from "@/lib/auth-redirect";
import { useT } from "@/i18n/useT";
import { usePartnersLanguage } from "./partners-language";

// Signed out on partners.mesita.ai (MESITA-5772): one line on the program and
// the app's own ways in (SignOptions: Apple while on, Google, phone). A
// partner is a guest account, so it is the same sign-in; cookies are per
// host, so a partner signs in once here. Every way comes back to `/` on this
// host: Google and Apple through /auth/callback, phone through post-signin.

/** The console, the one address on this host. */
const CONSOLE = "/";

export function PartnersSignIn({ oauthFailed, appleOn }: { oauthFailed: boolean; appleOn: boolean }) {
  usePartnersLanguage();
  const t = useT();
  return (
    <CoverAuthLayout headline={t("partners.program")} title={t("partners.signTitle")} footer={t("partners.terms")}>
      <SignOptions
        redirectAfter={consumerAuthDestination(CONSOLE)}
        next={CONSOLE}
        oauthFailed={oauthFailed}
        appleOn={appleOn}
      />
    </CoverAuthLayout>
  );
}
