"use client";

import { authSignOut } from "@/app/auth/actions";
import { PlainCard, ROW_ACTION_CLASS, SettingsCard, SettingsRow } from "@/components/place-manage/SettingsRows";
import { TagBox } from "@/components/place-manage/VoucherBadge";
import { ArrowsLeftRightIcon } from "@phosphor-icons/react/dist/ssr";
import Link from "next/link";
import { useT } from "@/i18n/useT";
import { LeavePlace } from "@/components/team/LeavePlace";
import type { MyOrganization, MyPlace } from "@/lib/api/identity";
import { initialsOf } from "@/lib/initials";
import { organizationHref, placeHomeHref } from "@/lib/routes";
import { usePlaceTabFlags } from "@/lib/place-tab";
import { ROLE_LABEL, ROLE_ORDER, roleLabel, type SeatRole } from "@/lib/roles";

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

/** The organizations this account is in (Pato, 2026-12-18, MESITA-7453: "is
 *  not your places. you don't directly manage places"; it was a table of
 *  places, MESITA-6720): one row each, by its initials, with how many places
 *  it holds, your role and Open. A place in no organization yet is a row by
 *  its own name. An editor or a viewer leaves here, every place of it at once. */
export function AccountOrganizations({ places, organizations }: { places: MyPlace[]; organizations: MyOrganization[] }) {
  const t = useT();
  const { bids } = usePlaceTabFlags();
  const mine = places.filter((p) => p.state === "owner");
  const best = (held: MyPlace[]): SeatRole => held.map((p) => p.role ?? "viewer").sort((x, y) => ROLE_ORDER[x] - ROLE_ORDER[y])[0] ?? "viewer";
  const rows = [
    ...organizations.map((o) => {
      const held = mine.filter((p) => p.organization_id === o.id);
      return { id: o.id, name: o.name, href: organizationHref(o.id), held, role: o.owner ? ("owner" as SeatRole) : best(held) };
    }),
    ...mine
      .filter((p) => !organizations.some((o) => o.id === p.organization_id))
      .map((p) => ({ id: p.place_id, name: p.name ?? t("places.unnamed"), href: placeHomeHref(p.place_id, bids), held: [p], role: best([p]) })),
    // Owner first, then editor, then viewer (MESITA-6944).
  ].sort((x, y) => ROLE_ORDER[x.role] - ROLE_ORDER[y.role]);
  return (
    <PlainCard
      title={
        <>
          {t("account.organizationsTitle")} <span className="text-muted-foreground ml-1 font-sans text-sm font-medium tabular-nums">{rows.length}</span>
        </>
      }
      sub={t("account.organizationsAbout")}
    >
      {rows.length === 0 ? (
        <p className="text-muted-foreground border-hairline border-t px-4 py-4 text-sm sm:px-6">{t("account.organizationsNone")}</p>
      ) : (
        <table className="border-hairline w-full table-fixed border-collapse border-t text-sm">
          <thead className="bg-thead text-muted-foreground text-left text-[0.8125rem]">
            <tr>
              <th scope="col" className="px-4 py-2.5 font-medium sm:px-6">{t("organization.label.organization")}</th>
              <th scope="col" className="w-16 px-1 py-2.5 font-medium sm:w-1/6 sm:px-3">{t("common.label.places")}</th>
              <th scope="col" className="w-18 px-1 py-2.5 font-medium sm:w-1/6 sm:px-3">{t("tabs.label.role")}</th>
              <th scope="col" className="w-26 px-4 py-2.5 text-right font-medium sm:w-1/4 sm:px-6">{t("common.label.open")}</th>
            </tr>
          </thead>
          <tbody className="divide-hairline border-hairline divide-y border-t">
            {rows.map((r) => (
              <tr key={r.id}>
                <th scope="row" className="px-4 py-2.5 text-left sm:px-6">
                  <span className="flex min-w-0 items-center gap-3">
                    <span aria-hidden className="bg-muted text-foreground grid size-8 shrink-0 place-items-center rounded-lg text-[0.6875rem] font-bold">
                      {initialsOf(r.name, null)}
                    </span>
                    <span className="line-clamp-2 min-w-0 font-semibold break-words">{r.name}</span>
                  </span>
                </th>
                <td className="px-1 py-2.5 tabular-nums sm:px-3">{r.held.length}</td>
                <td className="px-1 py-2.5 sm:px-3">
                  <TagBox>{roleLabel(r.role) ?? ROLE_LABEL.viewer}</TagBox>
                </td>
                <td className="px-4 py-2.5 sm:px-6">
                  <span className="flex flex-col items-end gap-2 sm:flex-row sm:justify-end">
                    {r.role !== "owner" && r.held.length > 0 ? <LeavePlace placeIds={r.held.map((p) => p.place_id)} name={r.name} /> : null}
                    <Link href={r.href} aria-label={t("tabs.label.open", { name: r.name })} className={ROW_ACTION_CLASS}>
                      {t("common.label.open")}
                    </Link>
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </PlainCard>
  );
}
