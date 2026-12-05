"use client";

import { authSignOut } from "@/app/auth/actions";
import { Card, QUIET_PILL_CLASS } from "@/components/shell/Page";
import { useT } from "@/i18n/useT";

// The signed-in Google account, in the place's Settings (MESITA-3120). An
// account is one person; places and accounts are the only layers. Its
// sentences come from the console's catalogs (MESITA-5825); the Sign out
// button stays English in every language.
//
// The Business sweep (MESITA-5811), from the Account pass's findings: the
// card leads with the email, since the band above already says Account, and
// Sign out is the kit's quiet 44 px pill with its focus ring.
export function AccountCard({ email }: { email: string | null }) {
  const t = useT();
  return (
    <Card className="flex flex-wrap items-center justify-between gap-3">
      <div className="min-w-0">
        <p className="font-semibold break-all">{email ?? t("account.signedIn")}</p>
        <p className="text-muted-foreground text-sm">{t("account.about")}</p>
      </div>
      <form action={authSignOut}>
        <button type="submit" className={QUIET_PILL_CLASS}>
          Sign out
        </button>
      </form>
    </Card>
  );
}
