import Link from "next/link";
import { redirect } from "next/navigation";
import { getServerT } from "@/i18n/server";
import { PageHeader } from "@/components/shell/Page";
import { PlainCard, ROW_ACTION_CLASS } from "@/components/place-manage/SettingsRows";
import { getJoinInvite } from "@/lib/api/team";
import { flagOn, getIdentityCached } from "@/lib/identity";
import { PLACES, placeHomeHref } from "@/lib/routes";
import { ROLE_LABEL } from "@/lib/roles";
import { word } from "@/i18n/word";

export const dynamic = "force-dynamic";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const metadata = { get title() { return word("claim.label.joinATeam"); } };

// The link in a team invite email (MESITA-6944): business.mesita.ai/join/<id>.
// Signed out, the proxy parks this path and shows the Google sign-in; after
// it, post-signin comes back here. The identity read (business-identity-get)
// takes every open invite to this person's email first, so:
//   joined         → straight to the place
//   other_account  → which email the invite was for, and Sign out
//   ended          → it was cancelled, used or is past 14 days
export default async function JoinPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const t = await getServerT();
  // Takes this person's open invites (place_invite_accept) before we ask.
  await getIdentityCached();
  const r = UUID.test(id) ? await getJoinInvite(id) : null;
  if (r?.ok && r.data.state === "joined") redirect(placeHomeHref(r.data.place_id, await flagOn("bids")));

  const place = r?.ok ? (r.data.place_name ?? t("places.unnamed")) : null;
  const other = r?.ok && r.data.state === "other_account";
  return (
    <>
      <PageHeader title={place ? t("account.joinTitle", { place }) : t("account.joinEndedTitle")} />
      <PlainCard title={other ? t("account.joinOtherTitle") : t("account.joinEndedTitle")}>
        <div className="border-hairline flex flex-col gap-4 border-t px-4 py-5 text-ds-subhead sm:px-6">
          {other && r?.ok ? (
            <>
              <p>
                {t("account.joinOtherBody", { email: r.data.email ?? "", role: ROLE_LABEL[r.data.role] })}
              </p>
              <div>
                <a href="/auth/signout" className={ROW_ACTION_CLASS}>
                  {t("account.joinSwitch")}
                </a>
              </div>
            </>
          ) : (
            <>
              <p>{t("account.joinEndedBody")}</p>
              <div>
                <Link href={PLACES} className={ROW_ACTION_CLASS}>
                  {t("account.joinPlaces")}
                </Link>
              </div>
            </>
          )}
        </div>
      </PlainCard>
    </>
  );
}
