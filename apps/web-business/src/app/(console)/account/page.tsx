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

// The account (MESITA-3123). MESITA-7562 (Pato, 2026-12-20: "guests must be
// able to change profile photo"): you, big, with your photo and name you can
// change (AccountCard), then one Settings card: Language and the guest app.
// Your places are on Places (MESITA-7554), where you also leave one.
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
        <AccountCard
          person={{
            id: person?.id ?? null,
            name: person?.name ?? null,
            email: person?.email ?? (identity.ok ? identity.data.email : null),
            photo: person?.photo ?? null,
            firstName: person?.firstName ?? null,
            lastName: person?.lastName ?? null,
          }}
        />
        <AccountSettings />
      </div>
    </>
  );
}
