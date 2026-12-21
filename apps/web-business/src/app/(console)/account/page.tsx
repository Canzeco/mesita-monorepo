import { getIdentityCached } from "@/lib/identity";
import { getPersonCached } from "@/lib/person";
import { getServerT } from "@/i18n/server";
import { PageHeader } from "@/components/shell/Page";
import { AccountCard } from "@/components/shell/AccountCard";
import { AccountSettings } from "@/components/shell/AccountSettings";
import { ACCOUNT_COLUMN } from "./column";
import { word } from "@/i18n/word";

export const dynamic = "force-dynamic";
export const metadata = { get title() { return word("common.label.account"); } };

// The account (MESITA-3123), design A (Pato, 2026-12-19, MESITA-7471): you
// first, one card of lines (who is signed in with Sign out, the guest
// app), then Settings with Language (MESITA-7535). Your places are on Places
// (MESITA-7554: no organizations), where you also leave one.
// Nothing here is billed: Mesita never charges a place (MESITA-5423).
//
// Full width (MESITA-6781). A failed identity read still draws the first card,
// so Sign out is always reachable.
export default async function AccountPage() {
  const [identity, person, t] = await Promise.all([getIdentityCached(), getPersonCached(), getServerT()]);
  return (
    <>
      <PageHeader title={t("common.label.account")} sub={t("account.sub")} />
      <div className={ACCOUNT_COLUMN}>
        <AccountCard name={person?.name ?? null} email={person?.email ?? (identity.ok ? identity.data.email : null)} />
        {/* MESITA-5825: hidden while `business_language` is off. */}
        <AccountSettings />
      </div>
    </>
  );
}
