"use client";

import { authSignOut } from "@/app/auth/actions";
import { ROW_ACTION_CLASS } from "@/components/place-manage/SettingsRows";
import { Card } from "@/components/shell/Page";
import { ArrowsLeftRightIcon } from "@phosphor-icons/react/dist/ssr";
import { useT } from "@/i18n/useT";
import { initialsOf } from "@/lib/initials";
import { CONSUMER_URL } from "@/lib/routes";
import { cn } from "@/lib/utils";

/** One line of an Account card: 64 px, what it is on the left, at most one
 *  quiet control on the right. */
export const ACCOUNT_LINE = "flex min-h-16 items-center gap-3 px-4 py-2.5 text-sm sm:gap-4 sm:px-6";
const CARD_OF_LINES = "overflow-hidden p-0 sm:p-0";
const LINES = "divide-hairline divide-y";

/** The person by their initials: never a photo (Pato, 2026-12-18,
 *  MESITA-7453: "just use the initials. keep it boring"). */
function Initials({ of }: { of: string }) {
  return (
    <span
      aria-hidden
      className="bg-foreground text-paper grid size-11 shrink-0 place-items-center rounded-full text-[0.9375rem] font-bold"
    >
      {of}
    </span>
  );
}

// The Account page's first card (Pato, 2026-12-19, MESITA-7471, design A: "you
// first"): who is signed in, by their initials, with Sign out; then the switch to the
// guest app that was its own "Mesita" card (MESITA-6720). An account is one
// person, who owns places (MESITA-7554). The sentences come
// from the console's catalogs (MESITA-5825); the buttons stay English.
export function AccountCard({ name, email }: { name: string | null; email: string | null }) {
  const t = useT();
  const who = name ?? email ?? t("account.signedIn");
  return (
    <Card className={CARD_OF_LINES}>
      <h2 className="sr-only">{t("tabs.label.yourAccount")}</h2>
      <ul className={LINES}>
        <li className={cn(ACCOUNT_LINE, "min-h-19")}>
          <Initials of={initialsOf(name, email)} />
          <span className="min-w-0 flex-1">
            <span className="block text-base font-bold break-words">{who}</span>
            <span className="text-muted-foreground block break-all">
              {name && email ? `${email} · ` : null}
              {t("tabs.label.googleAccount")}
            </span>
          </span>
          <form action={authSignOut}>
            <button type="submit" className={ROW_ACTION_CLASS}>
              {t("tabs.label.signOut")}
            </button>
          </form>
        </li>
        <li className={ACCOUNT_LINE}>
          <span className="min-w-0 flex-1">
            <span className="block text-[0.9375rem] font-semibold">{t("tabs.label.guestApp")}</span>
            <span className="text-muted-foreground block">{t("account.guestAbout")}</span>
          </span>
          {/* The same tab: it is a switch. */}
          <a href={CONSUMER_URL} className={ROW_ACTION_CLASS}>
            <ArrowsLeftRightIcon size={16} aria-hidden />
            {t("tabs.label.openMesita")}
          </a>
        </li>
      </ul>
    </Card>
  );
}
