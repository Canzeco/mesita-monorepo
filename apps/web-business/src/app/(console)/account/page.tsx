import { getIdentityCached } from "@/lib/identity";
import { PageHeader } from "@/components/shell/Page";
import { AccountCard } from "@/components/shell/AccountCard";
import { LanguageRow } from "@/components/shell/LanguageRow";

export const dynamic = "force-dynamic";
export const metadata = { title: "Account" };

// The account (MESITA-3123): one person's Google sign-in. Places and accounts
// are the only layers; each place's team lives in that place's Settings.
// Nothing here is billed: Mesita never charges a place (MESITA-5423).
export default async function AccountPage() {
  const identity = await getIdentityCached();
  return (
    <>
      <PageHeader title="Account" />
      <div className="flex flex-col gap-6 pb-8">
        <AccountCard email={identity.ok ? identity.data.email : null} />
        {/* MESITA-5825: hidden while `business_language` is off. */}
        <LanguageRow />
      </div>
    </>
  );
}
