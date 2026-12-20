import Link from "next/link";
import { notFound } from "next/navigation";
import { PlusIcon } from "@phosphor-icons/react/dist/ssr";
import { LoadFailed, PageHeader } from "@/components/shell/Page";
import { PlacesBody } from "@/components/claim/PlacesBody";
import { JoinRequestsCard } from "@/components/organization/JoinRequestsCard";
import { OrganizationMark } from "@/components/organization/OrganizationMark";
import { OrganizationNameCard } from "@/components/organization/OrganizationNameCard";
import { OrganizationsList } from "@/components/organization/OrganizationsList";
import { PlaceOffersCard } from "@/components/organization/PlaceOffersCard";
import { HEAD_BUTTON } from "@/components/place-manage/SettingsRows";
import { TeamCard } from "@/components/team/TeamCard";
import { getServerT } from "@/i18n/server";
import { getOrganization } from "@/lib/api/organization";
import { getIdentityCached } from "@/lib/identity";
import { roleLabel } from "@/lib/roles";
import { type OrganizationTab, organizationHref, organizationTabHref } from "@/lib/routes";
import { ShellPlaceIn } from "@/lib/shell-place";
import { pillClass } from "@/lib/ui-classes";
import { cn } from "@/lib/utils";
import { word } from "@/i18n/word";

export const dynamic = "force-dynamic";
export const metadata = { get title() { return word("common.label.places"); } };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// One page for an organization and its places (Pato, 2026-12-20, MESITA-7545:
// "merge organization and places into one button, and the same page"; they
// were two pages behind two capsules, MESITA-7533). The header is the
// organization: its logo, its name, whose it is, how many places and people,
// the one button, Add a place, and three pills (inside it, MESITA-7546):
//   Places        the places offered to you, its places, what waits for an answer
//   Team          who asks to join, Invite and People
//   Organization  its logo and name, and where else you work
// No money: each place has its own Commerce account. The server 404s anyone
// with no seat on any of its places; only its owner and Mesita staff change
// it. It is never handed over or deleted (MESITA-7469): what moves is a place.
export default async function OrganizationPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ tab?: string | string[]; add?: string | string[]; place_create?: string | string[] }>;
}) {
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  if (!UUID.test(id)) notFound();
  const [r, identity, t] = await Promise.all([getOrganization(id), getIdentityCached(), getServerT()]);
  if (!r.ok && r.code === "not_found") notFound();
  if (!r.ok) {
    return (
      <>
        <PageHeader title={t("common.label.places")} sub={t("organization.sub")} />
        <LoadFailed title={t("organization.loadError")} message={r.error} retryHref={organizationHref(id)} />
      </>
    );
  }
  const { organization, role, places, members, requests = [] } = r.data;
  const manages = role === "owner" || role === "superadmin";
  const organizations = identity.ok ? (identity.data.organizations ?? []) : [];
  const mine = identity.ok ? identity.data.places : [];
  // Offers and requests are yours whichever organization is open; they show
  // on your own. The server reads offers with your own.
  const own = organizations.find((o) => o.owner);
  const yours = role === "owner";
  const offers = yours ? (r.data.offers ?? []) : [];
  const asked = yours ? mine.filter((p) => p.state !== "owner") : [];
  const tab: OrganizationTab = sp.tab === "team" || sp.tab === "organization" ? sp.tab : "places";
  const adding = sp.add === "1";
  const first = yours && places.length === 0;
  const roles: Record<string, string> = {};
  for (const p of mine) if (p.state === "owner" && p.role && p.role !== "owner") roles[p.place_id] = roleLabel(p.role) ?? "";
  const pills: [OrganizationTab, string, number | null, string | null][] = [
    ["places", t("common.label.places"), places.length, own?.offered && yours ? t("organization.label.offer") : null],
    ["team", t("organization.label.team"), members.length, requests.length > 0 ? t("organization.teamNews") : null],
    ["organization", t("organization.label.organization"), null, null],
  ];
  return (
    <>
      <PageHeader
        mark={<OrganizationMark name={organization.name} logo={organization.logo} className="bg-foreground text-wine size-12 text-base sm:size-16 sm:text-xl" />}
        title={organization.name}
        sub={`${yours ? t("organization.yours") : (role === "superadmin" ? t("tabs.label.mesitaStaff") : roleLabel(role))} · ${t("account.places", { count: places.length })} · ${t("organization.people", { count: members.length })}`}
        below={
          <nav aria-label={t("organization.label.sections")} className="scrollbar-none -mx-1 flex max-w-full gap-1 overflow-x-auto p-1">
            {pills.map(([key, label, count, news]) => (
              <Link key={key} href={organizationTabHref(organization.id, key)} aria-current={key === tab ? "page" : undefined} aria-label={news ? `${label}, ${news}` : undefined} className={cn(pillClass(false), key === tab ? "bg-foreground text-wine hover:bg-foreground" : "text-foreground")}>
                {label}
                {count !== null ? <span className="font-normal opacity-70">{count}</span> : null}
                {news ? <span className={cn("size-2 rounded-full", key === tab ? "bg-secondary" : "bg-foreground")} aria-hidden /> : null}
              </Link>
            ))}
          </nav>
        }
        right={
          yours && !first && !(tab === "places" && adding) ? (
            <Link href={organizationTabHref(organization.id, "places", true)} className={cn(HEAD_BUTTON, "bg-foreground text-wine hover:bg-foreground/90 self-start border-transparent lg:self-center")}>
              <PlusIcon size={16} weight="bold" aria-hidden />
              {t("tabs.label.addAPlace")}
            </Link>
          ) : null
        }
      />
      <ShellPlaceIn places={places.map((p) => ({ id: p.place_id, name: p.name, photo: p.photo }))} />
      <div className="flex w-full flex-col gap-7">
        {tab === "places" ? (
          <>
            {offers.length > 0 ? <PlaceOffersCard offers={offers} /> : null}
            <PlacesBody
              key={adding ? "add" : "list"}
              organizationId={organization.id}
              places={places}
              roles={roles}
              asked={asked}
              isSuperAdmin={identity.ok && identity.data.isSuperAdmin}
              canAdd={yours}
              canRemove={manages}
              canMove={yours}
              adding={adding}
            />
          </>
        ) : tab === "team" ? (
          <>
            {requests.length > 0 ? <JoinRequestsCard organizationId={organization.id} requests={requests} places={places.length} /> : null}
            <TeamCard key={`${organization.id}:${requests.length}:${places.length}`} organizationId={organization.id} organizationName={organization.name} canInvite={places.length > 0} />
          </>
        ) : (
          <>
            <OrganizationNameCard key={organization.id} id={organization.id} name={organization.name} logo={organization.logo ?? null} canEdit={manages} />
            {organizations.length > 1 ? <OrganizationsList organizations={organizations} places={mine} current={organization.id} /> : null}
          </>
        )}
      </div>
    </>
  );
}
