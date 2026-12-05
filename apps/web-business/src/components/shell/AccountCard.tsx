"use client";

import { authSignOut } from "@/app/auth/actions";
import { Card } from "@/components/shell/Page";
import { useT } from "@/i18n/useT";

// The signed-in Google account, in the place's Settings (MESITA-3120). An
// account is one person; places and accounts are the only layers. Its
// sentences come from the console's catalogs (MESITA-5825); the card's name
// and the Sign out button stay English in every language.
export function AccountCard({ email }: { email: string | null }) {
  const t = useT();
  return (
    <Card className="flex flex-col gap-3">
      <div>
        <p className="font-semibold">Account</p>
        <p className="text-muted-foreground text-sm">{t("account.about")}</p>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm">{email ?? t("account.signedIn")}</p>
        <form action={authSignOut}>
          <button type="submit" className="border-border hover:bg-muted inline-flex h-9 items-center rounded-full border px-4 text-sm font-semibold">
            Sign out
          </button>
        </form>
      </div>
    </Card>
  );
}
