import { getIdentityCached } from "@/lib/identity";
import { getServerT } from "@/i18n/server";
import { PageHeader } from "@/components/shell/Page";
import { AccountCard, AccountOrganizations, SwitchToGuestCard } from "@/components/shell/AccountCard";
import { LanguageRow } from "@/components/shell/LanguageRow";
import { ACCOUNT_COLUMN } from "./column";
import { word } from "@/i18n/word";

export const dynamic = "force-dynamic";
export const metadata = { get title() { return word("common.label.account"); } };

// The account (MESITA-3123): one person's Google sign-in and the
// organizations they are in (MESITA-7453). The team lives on the Organization
// page (MESITA-7443); leaving one is here.
// Nothing here is billed: Mesita never charges a place (MESITA-5423).
//
// Full width, the console's settings rows (MESITA-6781). A failed identity read still
// draws the card ("Signed in") so Sign out is always reachable.
export default async function AccountPage() {
  const [identity, t] = await Promise.all([getIdentityCached(), getServerT()]);
  return (
    <>
      <PageHeader title={t("common.label.account")} sub={t("account.sub")} />
      <div className={ACCOUNT_COLUMN}>
        <AccountCard email={identity.ok ? identity.data.email : null}>
          {/* MESITA-5825: hidden while `business_language` is off. */}
          <LanguageRow />
        </AccountCard>
        {identity.ok ? <AccountOrganizations places={identity.data.places} organizations={identity.data.organizations ?? []} /> : null}
        {/* MESITA-6720: the switch that was a tile at the menu's foot. */}
        <SwitchToGuestCard />
      </div>
    </>
  );
}
