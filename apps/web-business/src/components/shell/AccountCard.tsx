"use client";

import { authSignOut } from "@/app/auth/actions";
import { PlainCard, ROW_ACTION_CLASS, SettingsCard, SettingsRow } from "@/components/place-manage/SettingsRows";
import { TagBox } from "@/components/place-manage/VoucherBadge";
import { ArrowsLeftRightIcon } from "@phosphor-icons/react/dist/ssr";
import Link from "next/link";
import { useT } from "@/i18n/useT";
import { LeavePlace } from "@/components/team/LeavePlace";
import type { MyPlace } from "@/lib/api/identity";
import { placeHomeHref } from "@/lib/routes";
import { usePlaceTabFlags } from "@/lib/place-tab";
import { ROLE_LABEL, ROLE_ORDER, roleLabel } from "@/lib/roles";

// The signed-in Google account, on the Account page (MESITA-3120). An
// account is one person; places belong to an organization (MESITA-7443). Its
// sentences come from the console's catalogs (MESITA-5825); the Sign out
// button stays English in every language.
//
// Settings rows (MESITA-6781): the email with Sign out, then Language.
export function AccountCard({ email, children }: { email: string | null; children?: React.ReactNode }) {
  const t = useT();
  return (
    <SettingsCard title={t("tabs.label.yourAccount")}>
      <SettingsRow
        label={t("tabs.label.googleAccount")}
        action={
          <form action={authSignOut}>
            <button type="submit" className={ROW_ACTION_CLASS}>
              {t("tabs.label.signOut")}
            </button>
          </form>
        }
      >
        <p className="font-semibold break-all">{email ?? t("account.signedIn")}</p>
        <p className="text-muted-foreground mt-0.5 text-[0.8125rem]">{t("account.about")}</p>
      </SettingsRow>
      {children}
    </SettingsCard>
  );
}

/** The guest app (MESITA-6330), the one web-landing calls CONSUMER_URL. */
const CONSUMER_URL = "https://mesita.ai";

/** Open Mesita, the guest app (MESITA-6720, named MESITA-6837; Pato: "in that account include the
 *  button to switch to a consumer account"): the same Google account as a
 *  guest, in the same tab since it is a switch. It was a tile at the menu's
 *  foot. Product names stay English. */
export function SwitchToGuestCard() {
  const t = useT();
  return (
    <SettingsCard title="Mesita">
      <SettingsRow
        label={t("tabs.label.guestApp")}
        action={
          <a href={CONSUMER_URL} className={ROW_ACTION_CLASS}>
            <ArrowsLeftRightIcon size={16} aria-hidden />
            {t("tabs.label.openMesita")}
          </a>
        }
      >
        {t("account.guestAbout")}
      </SettingsRow>
    </SettingsCard>
  );
}

/** The places this account runs (MESITA-6720, Pato: "account page must
 *  mention which places of yours are actually yours"): one row each, Owner
 *  (yours), Editor or Viewer (on someone's team, MESITA-6944). A claim still waiting is not
 *  yours yet and shows only on Switch place. */
export function AccountPlaces({ places }: { places: MyPlace[] }) {
  const t = useT();
  const { bids } = usePlaceTabFlags();
  // Owner first, then editor, then viewer (MESITA-6944).
  const mine = places.filter((p) => p.state === "owner").sort((a, b) => ROLE_ORDER[a.role ?? "viewer"] - ROLE_ORDER[b.role ?? "viewer"]);
  return (
    <PlainCard
      title={
        <>
          {t("account.placesTitle")} <span className="text-muted-foreground ml-1 font-sans text-sm font-medium tabular-nums">{mine.length}</span>
        </>
      }
      sub={mine.some((p) => p.role === "owner") ? t("general.leaveOwnerAbout") : undefined}
    >
      {mine.length === 0 ? (
        <p className="text-muted-foreground border-hairline border-t px-4 py-4 text-sm sm:px-6">{t("account.placesNone")}</p>
      ) : (
        <table className="border-hairline w-full table-fixed border-collapse border-t text-sm">
          <thead className="bg-thead text-muted-foreground text-left text-[0.8125rem]">
            <tr>
              <th scope="col" className="px-4 py-3 font-medium sm:px-6">{t("common.label.place")}</th>
              <th scope="col" className="w-18 px-1 py-3 font-medium sm:w-1/5 sm:px-3">{t("tabs.label.role")}</th>
              <th scope="col" className="w-26 px-4 py-3 text-right font-medium sm:w-1/4 sm:px-6">{t("common.label.open")}</th>
            </tr>
          </thead>
          <tbody className="divide-hairline border-hairline divide-y border-t">
            {mine.map((p) => {
              const name = p.name ?? t("places.unnamed");
              return (
                <tr key={p.place_id}>
                  <th scope="row" className="px-4 py-3.5 text-left sm:px-6">
                    <span className="flex min-w-0 items-center gap-3">
                      {p.photo ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={p.photo} alt="" className="size-10 shrink-0 rounded-xl object-cover" />
                      ) : (
                        <span className="bg-muted size-10 shrink-0 rounded-xl" aria-hidden />
                      )}
                      <span className="line-clamp-2 min-w-0 font-semibold break-words">{name}</span>
                    </span>
                  </th>
                  <td className="px-1 py-3.5 sm:px-3">
                    <TagBox>{roleLabel(p.role) ?? ROLE_LABEL.viewer}</TagBox>
                  </td>
                  <td className="px-4 py-3.5 sm:px-6">
                    <span className="flex flex-col items-end gap-2 sm:flex-row sm:justify-end">
                    {p.role !== "owner" ? <LeavePlace placeId={p.place_id} name={name} /> : null}
                    <Link href={placeHomeHref(p.place_id, bids)} aria-label={t("tabs.label.open", { name })} className={ROW_ACTION_CLASS}>
                      {t("common.label.open")}
                    </Link>
                    </span>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
    </PlainCard>
  );
}
