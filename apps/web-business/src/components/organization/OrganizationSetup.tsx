"use client";

// "What is your organization called?" (MESITA-7453: organization, never
// business; full width, no centered column)
// Was "What is your business called?" (MESITA-7443, Pato 2026-12-18: "no me gusta
// que la organización se cree sola"). One step for three moments:
//   a new account         → the name, then Places
//   an owner of places    → the name, which places are in it, and who will
//                           reach all of them (nothing is saved, and nobody
//                           gains a place, until they press Continue)
//   one more place, later → which business it belongs to, with the same people
// A place left unticked is asked about next, on its own: two different
// businesses of one owner.

import { usePathname, useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { PlainCard, ROW_PAD } from "@/components/place-manage/SettingsRows";
import { LoadFailed } from "@/components/shell/Page";
import { Button } from "@/components/ui/config";
import { BONE_CLASS, INPUT_BASE } from "@/components/ui/manage";
import { useT } from "@/i18n/useT";
import { getOrganizationSetup, type OrganizationSetup as Setup, saveOrganization } from "@/lib/api/organization";
import type { InviteRole } from "@/lib/api/team";
import { attempt } from "@/lib/attempt";
import { ROLE_LABEL } from "@/lib/roles";
import { ORGANIZATIONS, organizationHref } from "@/lib/routes";
import { ERROR_BOX_CLASS } from "@/lib/ui-classes";
import { cn } from "@/lib/utils";
import { reachOf } from "./confirm-team";

const NEW = "new";
const BOX = "accent-foreground size-5 shrink-0";
const ROW = cn("border-hairline flex items-center gap-3 border-t text-sm", ROW_PAD);

export function OrganizationSetup() {
  const t = useT();
  const router = useRouter();
  const pathname = usePathname();
  const [setup, setSetup] = useState<Setup | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [typed, setTyped] = useState<string | null>(null);
  const [target, setTarget] = useState<string | null>(null);
  const [left, setLeft] = useState<readonly string[]>([]);
  const [roles, setRoles] = useState<Record<string, InviteRole | "remove">>({});
  const [agreed, setAgreed] = useState(false);

  const load = useCallback(async () => {
    const r = await attempt(getOrganizationSetup());
    if (r.ok) setSetup(r.data);
    else setError(r.error);
  }, []);
  useEffect(() => {
    let live = true;
    void attempt(getOrganizationSetup()).then((r) => {
      if (!live) return;
      if (r.ok) setSetup(r.data);
      else setError(r.error);
    });
    return () => {
      live = false;
    };
  }, []);

  if (!setup) {
    return error ? (
      <LoadFailed
        title={t("organization.loadError")}
        message={error}
        onRetry={() => {
          setError(null);
          void load();
        }}
      />
    ) : (
      <div aria-busy="true" aria-label={t("common.label.loading")} className="flex w-full flex-col gap-4">
        <div className={cn(BONE_CLASS, "h-9 w-80 max-w-full")} />
        <div className={cn(BONE_CLASS, "h-40 rounded-2xl")} />
      </div>
    );
  }

  const chosen = setup.places.filter((p) => !left.includes(p.place_id));
  const joining = setup.organizations.find((o) => o.id === (target ?? (setup.places.length > 0 ? setup.organizations[0]?.id : NEW))) ?? null;
  // One place: its own name is the likely answer, so it is already there.
  const name = typed ?? (chosen.length === 1 ? (chosen[0].name ?? "") : "");
  const all = [...chosen.map((p) => p.place_id), ...(joining?.place_ids ?? [])];
  const people = chosen.length > 0 ? reachOf(setup, all) : [];
  const roleOf = (id: string, offered: InviteRole) => roles[id] ?? offered;
  const gaining = people.some((p) => p.gains.length > 0 && roleOf(p.consumer_id, p.role) !== "remove");
  const ready = (joining !== null || name.trim().length > 0) && (setup.places.length === 0 || chosen.length > 0) && (!gaining || agreed);

  async function save() {
    if (!ready || busy) return;
    setBusy(true);
    setError(null);
    const r = await attempt(
      saveOrganization({
        organizationId: joining?.id ?? null,
        name: joining?.name ?? name.trim(),
        placeIds: chosen.map((p) => p.place_id),
        people: people.map((p) => {
          const role = roleOf(p.consumer_id, p.role);
          return { consumer_id: p.consumer_id, role: role === "remove" ? null : role };
        }),
      }),
    );
    if (!r.ok) {
      setError(r.code === "changed" ? t("organization.changed") : r.error);
      setAgreed(false);
      // Someone joined or left meanwhile: show the team as it is now.
      if (r.code === "changed") await load();
      return setBusy(false);
    }
    // The shell asked: its next render drops this step and shows the page.
    if (pathname === ORGANIZATIONS) router.push(organizationHref(r.data.organization_id));
    router.refresh();
    setBusy(false);
  }

  const many = all.length > 1;
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        void save();
      }}
      className="flex w-full flex-col gap-4 sm:gap-6"
    >
      <div>
        <h2 className="font-display text-2xl leading-tight font-semibold tracking-tight">
          {setup.organizations.length > 0 && setup.places.length > 0 
            ? setup.places.length === 1
              ? t("organization.askWhichOne", { name: setup.places[0].name ?? t("places.unnamed") })
              : t("organization.askWhich")
            : t("organization.askName")}
        </h2>
        <p className="text-muted-foreground mt-1 text-sm">
          {setup.places.length > 0 ? t("organization.askOwnerAbout") : t("organization.askNewAbout")}
        </p>
      </div>

      {setup.organizations.length > 0 && setup.places.length > 0 ? (
        <PlainCard title={t("organization.label.business")}>
          {[...setup.organizations, { id: NEW, name: t("organization.label.anotherBusiness") }].map((o) => (
            <label key={o.id} className={cn(ROW, "cursor-pointer")}>
              <input type="radio" name="organization" className={BOX} checked={(joining?.id ?? NEW) === o.id} onChange={() => setTarget(o.id)} />
              <span className="font-semibold break-words">{o.name}</span>
            </label>
          ))}
        </PlainCard>
      ) : null}

      {joining === null ? (
        <PlainCard title={t("organization.label.organization")}>
        <label className={cn(ROW, "flex-wrap gap-y-1.5")}>
          <span className="text-muted-foreground w-44 shrink-0">{t("organization.label.businessName")}</span>
          <input
            value={name}
            onChange={(e) => setTyped(e.target.value)}
            maxLength={80}
            autoComplete="organization"
            placeholder={t("organization.namePlaceholder")}
            className={cn(INPUT_BASE, "h-8 min-w-0 flex-1 basis-56 px-3 text-base sm:max-w-96 sm:text-sm")}
          />
          <span className="text-muted-foreground basis-full text-[0.8125rem]">{t("organization.nameAbout")}</span>
        </label>
        </PlainCard>
      ) : null}

      {setup.places.length > 0 ? (
        <PlainCard title={t("organization.label.placesInIt")} sub={setup.places.length > 1 ? t("organization.placesAbout") : undefined}>
          {setup.places.map((p) => (
            <label key={p.place_id} className={cn(ROW, setup.places.length > 1 && "cursor-pointer")}>
              {setup.places.length > 1 ? (
                <input
                  type="checkbox"
                  className={BOX}
                  checked={!left.includes(p.place_id)}
                  onChange={(e) => {
                    setLeft(e.target.checked ? left.filter((x) => x !== p.place_id) : [...left, p.place_id]);
                    setAgreed(false);
                  }}
                />
              ) : null}
              <span className="min-w-0 font-semibold break-words">{p.name ?? t("places.unnamed")}</span>
            </label>
          ))}
        </PlainCard>
      ) : null}

      {people.length > 0 ? (
        <PlainCard title={many ? t("organization.label.whoReachesAll") : t("general.label.team")} sub={many ? t("organization.teamAbout") : undefined}>
          {people.map((p) => {
            const role = roleOf(p.consumer_id, p.role);
            return (
              <div key={p.consumer_id} className={cn(ROW, "flex-wrap")}>
                <div className="min-w-0 flex-[1_1_14rem]">
                  <p className="font-semibold break-words">{p.label}</p>
                  <p className="text-muted-foreground">
                    {role === "remove"
                      ? t("organization.reachRemoved")
                      : p.gains.length === 0
                        ? t("organization.reachAll")
                        : t("organization.reachSome", { has: p.has.length, total: all.length, n: p.gains.length })}
                  </p>
                </div>
                <select
                  aria-label={t("general.label.sRole", { name: p.label })}
                  value={role}
                  onChange={(e) => {
                    setRoles({ ...roles, [p.consumer_id]: e.target.value as InviteRole | "remove" });
                    setAgreed(false);
                  }}
                  className={cn(INPUT_BASE, "h-8 w-32 cursor-pointer rounded-lg px-2 text-[0.8125rem] font-medium")}
                >
                  <option value="editor">{ROLE_LABEL.editor}</option>
                  <option value="viewer">{ROLE_LABEL.viewer}</option>
                  <option value="remove">{t("general.label.remove2")}</option>
                </select>
              </div>
            );
          })}
          {gaining ? (
            <label className={cn(ROW, "cursor-pointer")}>
              <input type="checkbox" className={BOX} checked={agreed} onChange={(e) => setAgreed(e.target.checked)} />
              <span>{t("organization.confirm")}</span>
            </label>
          ) : null}
        </PlainCard>
      ) : null}

      {error ? <p role="alert" className={ERROR_BOX_CLASS}>{error}</p> : null}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <Button type="submit" pending={busy} disabled={!ready || busy}>
          {t("organization.label.continue")}
        </Button>
        {setup.places.length === 0 ? <p className="text-muted-foreground text-sm">{t("organization.invitedHint")}</p> : null}
      </div>
    </form>
  );
}
