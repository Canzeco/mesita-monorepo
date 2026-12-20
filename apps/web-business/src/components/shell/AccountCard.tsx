"use client";

import { authSignOut } from "@/app/auth/actions";
import { ROW_ACTION_CLASS } from "@/components/place-manage/SettingsRows";
import { Card } from "@/components/shell/Page";
import { ArrowsLeftRightIcon, CaretRightIcon } from "@phosphor-icons/react/dist/ssr";
import Link from "next/link";
import { useT } from "@/i18n/useT";
import { LeaveOrganization } from "@/components/team/LeaveOrganization";
import type { MyOrganization, MyPlace } from "@/lib/api/identity";
import { initialsOf } from "@/lib/initials";
import { CONSUMER_URL, organizationHref, placeHomeHref } from "@/lib/routes";
import { usePlaceTabFlags } from "@/lib/place-tab";
import { ROLE_LABEL, ROLE_ORDER, roleLabel, type SeatRole } from "@/lib/roles";
import { cn } from "@/lib/utils";

/** One line of an Account card: 64 px, what it is on the left, at most one
 *  quiet control on the right. */
export const ACCOUNT_LINE = "flex min-h-16 items-center gap-3 px-4 py-2.5 text-sm sm:gap-4 sm:px-6";
const CARD_OF_LINES = "overflow-hidden p-0 sm:p-0";
const LINES = "divide-hairline divide-y";

/** A person or an organization by its initials: never a photo or a logo
 *  (Pato, 2026-12-18, MESITA-7453: "just use the initials. keep it boring"). */
function Initials({ of, dark = false }: { of: string; dark?: boolean }) {
  return (
    <span
      aria-hidden
      className={cn(
        "grid shrink-0 place-items-center rounded-full font-bold",
        dark ? "bg-foreground text-paper size-11 text-[0.9375rem]" : "bg-muted text-foreground size-10 text-sm",
      )}
    >
      {of}
    </span>
  );
}

// The Account page's first card (Pato, 2026-12-19, MESITA-7471, design A: "you
// first"): who is signed in, by their initials, with Sign out; then Language
// (the page hands it in, hidden while its flag is off); then the switch to the
// guest app that was its own "Mesita" card (MESITA-6720). An account is one
// person; places belong to an organization (MESITA-7443). The sentences come
// from the console's catalogs (MESITA-5825); the buttons stay English.
export function AccountCard({ name, email, children }: { name: string | null; email: string | null; children?: React.ReactNode }) {
  const t = useT();
  const who = name ?? email ?? t("account.signedIn");
  return (
    <Card className={CARD_OF_LINES}>
      <h2 className="sr-only">{t("tabs.label.yourAccount")}</h2>
      <ul className={LINES}>
        <li className={cn(ACCOUNT_LINE, "min-h-19")}>
          <Initials of={initialsOf(name, email)} dark />
          <span className="min-w-0 flex-1">
            <span className="block text-base font-bold break-words">{who}</span>
            <span className="text-muted-foreground block break-all">
              {name && email ? `${email} · ` : null}
              {t("tabs.label.googleAccount")}
            </span>
          </span>
          <form action={authSignOut}>
            <button type="submit" className={ROW_ACTION_CLASS}>
              {t("tabs.label.signOut")}
            </button>
          </form>
        </li>
        {children}
        <li className={ACCOUNT_LINE}>
          <span className="min-w-0 flex-1">
            <span className="block text-[0.9375rem] font-semibold">{t("tabs.label.guestApp")}</span>
            <span className="text-muted-foreground block">{t("account.guestAbout")}</span>
          </span>
          {/* The same tab: it is a switch. */}
          <a href={CONSUMER_URL} className={ROW_ACTION_CLASS}>
            <ArrowsLeftRightIcon size={16} aria-hidden />
            {t("tabs.label.openMesita")}
          </a>
        </li>
      </ul>
    </Card>
  );
}

/** The organizations this account is in (Pato, 2026-12-18, MESITA-7453: "is
 *  not your places. you don't directly manage places"): one row each, by its
 *  initials, saying whether it is yours or your role in it and how many places
 *  it holds. The whole row opens its Organization page; no table (MESITA-7471).
 *  A place in no organization is a row by its own name. An editor or a viewer
 *  leaves here, every place of it at once. */
export function AccountOrganizations({ places, organizations }: { places: MyPlace[]; organizations: MyOrganization[] }) {
  const t = useT();
  const { bids } = usePlaceTabFlags();
  const mine = places.filter((p) => p.state === "owner");
  const best = (held: MyPlace[]): SeatRole => held.map((p) => p.role ?? "viewer").sort((x, y) => ROLE_ORDER[x] - ROLE_ORDER[y])[0] ?? "viewer";
  const rows = [
    ...organizations.map((o) => {
      const held = mine.filter((p) => p.organization_id === o.id);
      return { id: o.id, organizationId: o.id, name: o.name, href: organizationHref(o.id), held, role: o.owner ? ("owner" as SeatRole) : best(held) };
    }),
    ...mine
      .filter((p) => !organizations.some((o) => o.id === p.organization_id))
      .map((p) => ({ id: p.place_id, organizationId: null, name: p.name ?? t("places.unnamed"), href: placeHomeHref(p.place_id, bids), held: [p], role: best([p]) })),
    // Owner first, then editor, then viewer (MESITA-6944).
  ].sort((x, y) => ROLE_ORDER[x.role] - ROLE_ORDER[y.role]);
  return (
    <section>
      <h2 className="text-muted-foreground mb-2.5 ml-1 font-sans text-sm font-semibold">{t("account.organizationsTitle")}</h2>
      <Card className={CARD_OF_LINES}>
        {rows.length === 0 ? (
          <p className={cn(ACCOUNT_LINE, "text-muted-foreground")}>{t("account.organizationsNone")}</p>
        ) : (
          <ul className={LINES}>
            {rows.map((r) => (
              <li key={r.id} className={cn(ACCOUNT_LINE, "hover:bg-muted/50 focus-within:bg-muted/50 relative transition-colors")}>
                <Initials of={initialsOf(r.name, null)} />
                <span className="min-w-0 flex-1">
                  {/* The link covers the row; Leave sits above it. */}
                  <Link href={r.href} className="block text-[0.9375rem] font-semibold break-words outline-hidden after:absolute after:inset-0 after:content-[''] focus-visible:underline">
                    {r.name}
                  </Link>
                  <span className="text-muted-foreground block">
                    {r.role === "owner" ? t("tabs.label.yours") : (roleLabel(r.role) ?? ROLE_LABEL.viewer)} · {t("account.places", { count: r.held.length })}
                  </span>
                </span>
                {r.role !== "owner" && r.organizationId !== null && r.held.length > 0 ? (
                  <span className="relative z-10">
                    <LeaveOrganization organizationId={r.organizationId} placeIds={r.held.map((p) => p.place_id)} name={r.name} />
                  </span>
                ) : null}
                <CaretRightIcon size={18} weight="bold" aria-hidden className="text-muted-foreground shrink-0" />
              </li>
            ))}
          </ul>
        )}
      </Card>
    </section>
  );
}
