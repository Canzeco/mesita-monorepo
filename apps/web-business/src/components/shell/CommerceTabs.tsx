"use client";

// Commerce's sub-pages (MESITA-7230): the row of pills Profile and Activity
// have, below `md` the same black select. Payments wears a padlock until the
// place finishes Setup. An ended account has no row: its one page is the debt
// (./CommerceEnded).

import Link from "next/link";
import { useRouter } from "next/navigation";
import { LockSimpleIcon } from "@phosphor-icons/react/dist/ssr";
import { COMMERCE_VIEWS, commerceHref, type CommerceView } from "@/lib/routes";
import { PILL_ROW_CLASS, PillSelect, pillClass } from "./PerformanceTabs";

const LABEL: Record<CommerceView, string> = { setup: "Setup", manage: "Payments", terminate: "Terminate" };

export function CommerceTabs({ placeId, view, locked }: { placeId: string; view: CommerceView; locked: boolean }) {
  const router = useRouter();
  return (
    <div className="flex">
      <nav aria-label="Commerce" className={PILL_ROW_CLASS}>
        {COMMERCE_VIEWS.map((k) => (
          <Link key={k} href={commerceHref(placeId, k)} aria-current={k === view ? "page" : undefined} className={pillClass(k === view)}>
            {LABEL[k]}
            {locked && k === "manage" ? <LockSimpleIcon size={14} weight="bold" aria-label="Locked" /> : null}
          </Link>
        ))}
      </nav>
      <PillSelect
        dark
        label="Commerce page"
        className="min-w-0 flex-1 md:hidden"
        value={view}
        options={COMMERCE_VIEWS.map((k) => [k, LABEL[k]])}
        onPick={(k) => router.push(commerceHref(placeId, k))}
      />
    </div>
  );
}
