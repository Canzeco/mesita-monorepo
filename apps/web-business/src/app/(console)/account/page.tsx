import { getIdentityCached } from "@/lib/identity";
import { getServerT } from "@/i18n/server";
import { PageHeader } from "@/components/shell/Page";
import { AccountCard, AccountPlaces, SwitchToGuestCard } from "@/components/shell/AccountCard";
import { LanguageRow } from "@/components/shell/LanguageRow";
import { ACCOUNT_COLUMN } from "./column";
import { word } from "@/i18n/word";

export const dynamic = "force-dynamic";
export const metadata = { get title() { return word("common.label.account"); } };

// The account (MESITA-3123): one person's Google sign-in. Places and accounts
// are the only layers; each place's team lives on that place's General page.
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
        {identity.ok ? <AccountPlaces places={identity.data.places} /> : null}
        {/* MESITA-6720: the switch that was a tile at the menu's foot. */}
        <SwitchToGuestCard />
      </div>
    </>
  );
}
