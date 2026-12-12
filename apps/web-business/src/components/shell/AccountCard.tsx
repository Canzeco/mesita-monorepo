"use client";

import { authSignOut } from "@/app/auth/actions";
import { Card, QUIET_PILL_CLASS } from "@/components/shell/Page";
import { ArrowsLeftRightIcon } from "@phosphor-icons/react/dist/ssr";
import Link from "next/link";
import { useT } from "@/i18n/useT";
import type { MyPlace } from "@/lib/business-api";
import { placeHomeHref } from "@/lib/routes";
import { usePlaceTabFlags } from "@/lib/place-tab";
import { PILL_BUTTON_CLASS } from "@/lib/ui-classes";

// The signed-in Google account, in the place's Settings (MESITA-3120). An
// account is one person; places and accounts are the only layers. Its
// sentences come from the console's catalogs (MESITA-5825); the Sign out
// button stays English in every language.
//
// The Business sweep (MESITA-5811), from the Account pass's findings: the
// card leads with the email, since the band above already says Account, and
// Sign out is the kit's quiet 44 px pill with its focus ring.
export function AccountCard({ email }: { email: string | null }) {
  const t = useT();
  return (
    <Card className="flex flex-wrap items-center justify-between gap-3">
      <div className="min-w-0">
        <p className="font-semibold break-all">{email ?? t("account.signedIn")}</p>
        <p className="text-muted-foreground text-sm">{t("account.about")}</p>
      </div>
      <form action={authSignOut}>
        <button type="submit" className={QUIET_PILL_CLASS}>
          Sign out
        </button>
      </form>
    </Card>
  );
}

/** The guest app (MESITA-6330), the one web-landing calls CONSUMER_URL. */
const CONSUMER_URL = "https://mesita.ai";

/** Switch to Mesita Guest (MESITA-6720, Pato: "in that account include the
 *  button to switch to a consumer account"): the same Google account as a
 *  guest, in the same tab since it is a switch. It was a tile at the menu's
 *  foot. Product names stay English. */
export function SwitchToGuestCard() {
  const t = useT();
  return (
    <Card className="flex flex-wrap items-center justify-between gap-3">
      <div className="min-w-0">
        <p className="font-semibold">Mesita Guest</p>
        <p className="text-muted-foreground text-sm">{t("account.guestAbout")}</p>
      </div>
      <a href={CONSUMER_URL} className={PILL_BUTTON_CLASS}>
        <ArrowsLeftRightIcon size={16} aria-hidden />
        Switch to Mesita Guest
      </a>
    </Card>
  );
}

/** The places this account runs (MESITA-6720, Pato: "account page must
 *  mention which places of yours are actually yours"): one row each, Owner
 *  (yours) or Editor (on someone's team). A claim still waiting is not
 *  yours yet and shows only on Switch place. */
export function AccountPlaces({ places }: { places: MyPlace[] }) {
  const t = useT();
  const { bids } = usePlaceTabFlags();
  const mine = places.filter((p) => p.state === "owner").sort((a, b) => (a.role === b.role ? 0 : a.role === "owner" ? -1 : 1));
  return (
    <Card className="flex flex-col gap-3">
      <p className="font-semibold">{t("account.placesTitle")}</p>
      {mine.length === 0 ? (
        <p className="text-muted-foreground text-sm">{t("account.placesNone")}</p>
      ) : (
        <ul className="divide-border -my-1 divide-y">
          {mine.map((p) => (
            <li key={p.place_id}>
              <Link href={placeHomeHref(p.place_id, bids)} className="flex items-center gap-3 py-2.5">
                {p.photo ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={p.photo} alt="" className="size-10 shrink-0 rounded-lg object-cover" />
                ) : (
                  <span className="bg-muted size-10 shrink-0 rounded-lg" aria-hidden />
                )}
                <span className="min-w-0 flex-1 truncate text-sm font-semibold">{p.name ?? t("places.unnamed")}</span>
                <span className="text-muted-foreground shrink-0 text-sm">{p.role === "owner" ? "Owner" : "Editor"}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
