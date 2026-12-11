import { getIdentityCached } from "@/lib/identity";
import { PageHeader } from "@/components/shell/Page";
import { AccountCard, AccountPlaces, SwitchToGuestCard } from "@/components/shell/AccountCard";
import { LanguageRow } from "@/components/shell/LanguageRow";
import { ACCOUNT_COLUMN } from "./column";

export const dynamic = "force-dynamic";
export const metadata = { title: "Account" };

// The account (MESITA-3123): one person's Google sign-in. Places and accounts
// are the only layers; each place's team lives in that place's Settings.
// Nothing here is billed: Mesita never charges a place (MESITA-5423).
//
// Design pass (MESITA-5774): the cards sit in the Manage pages' centred
// column, so on a wide screen the email and Sign out stay within one glance
// instead of at the two ends of the window. A failed identity read still
// draws the card ("Signed in") so Sign out is always reachable.
export default async function AccountPage() {
  const identity = await getIdentityCached();
  return (
    <>
      <PageHeader title="Account" />
      <div className={ACCOUNT_COLUMN}>
        <AccountCard email={identity.ok ? identity.data.email : null} />
        {identity.ok ? <AccountPlaces places={identity.data.places} /> : null}
        {/* MESITA-6720: the switch that was a tile at the menu's foot. */}
        <SwitchToGuestCard />
        {/* MESITA-5825: hidden while `business_language` is off. */}
        <LanguageRow />
      </div>
    </>
  );
}
