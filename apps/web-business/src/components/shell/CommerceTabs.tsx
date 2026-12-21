"use client";

// Commerce's sub-pages (MESITA-7230): the row of pills Profile and Activity
// have, below `md` the same black select. Sell (Payments until MESITA-7557)
// wears a padlock until the
// place is activated. Ending the account is no pill (MESITA-7260): it is a
// page Account links to, and Account stays lit on it. An ended account has no row: its one page is the debt
// (./CommerceEnded).

import Link from "next/link";
import { useRouter } from "next/navigation";
import { LockSimpleIcon } from "@phosphor-icons/react/dist/ssr";
import { commerceHref, type CommerceView } from "@/lib/routes";
import { PILL_ROW_CLASS, PillSelect } from "./PerformanceTabs";
import { pillClass } from "@/lib/ui-classes";
import { useT } from "@/i18n/useT";
import { word } from "@/i18n/word";

const PILLS = ["setup", "manage"] as const;
const LABEL: Record<(typeof PILLS)[number], string> = { get setup() { return word("common.label.account"); }, get manage() { return word("commerce.label.payments"); } };

export function CommerceTabs({ placeId, view: shown, locked }: { placeId: string; view: CommerceView; locked: boolean }) {
  const t = useT();
  const view = shown === "manage" ? "manage" : "setup";
  const router = useRouter();
  return (
    <div className="flex">
      <nav aria-label={t("common.label.commerce")} className={PILL_ROW_CLASS}>
        {PILLS.map((k) => (
          <Link key={k} href={commerceHref(placeId, k)} aria-current={k === view ? "page" : undefined} className={pillClass(k === view)}>
            {LABEL[k]}
            {locked && k === "manage" ? <LockSimpleIcon size={14} weight="bold" aria-label={t("commerce.label.locked")} /> : null}
          </Link>
        ))}
      </nav>
      <PillSelect
        dark
        label={t("commerce.label.commercePage")}
        className="min-w-0 flex-1 md:hidden"
        value={view}
        options={PILLS.map((k) => [k, LABEL[k]])}
        onPick={(k) => router.push(commerceHref(placeId, k))}
      />
    </div>
  );
}
