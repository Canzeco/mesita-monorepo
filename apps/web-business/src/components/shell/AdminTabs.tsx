"use client";

// Admin's sub-pages (MESITA-7260): the row of pills Activity and Commerce
// have, below `md` the same black select. Team wears the count of requests
// that wait, since their cards are no longer on the page Admin opens on.

import Link from "next/link";
import { useRouter } from "next/navigation";
import { ADMIN_PILLS, adminHref, adminPillOf, type AdminView } from "@/lib/routes";
import { PILL_ROW_CLASS, PillSelect } from "./PerformanceTabs";
import { pillClass } from "@/lib/ui-classes";

const LABEL: Record<AdminView, string> = { scores: "Ranking", rush: "Rush", status: "States", lifecycle: "States", actions: "Actions", sources: "Sources", team: "Team", data: "Data" };

export function AdminTabs({ placeId, view, waiting }: { placeId: string; view: AdminView; waiting: number }) {
  const router = useRouter();
  const lit = adminPillOf(view);
  const label = (k: AdminView) => (k === "team" && waiting > 0 ? `${LABEL[k]} (${waiting})` : LABEL[k]);
  return (
    <div className="flex">
      <nav aria-label="Admin" className={PILL_ROW_CLASS}>
        {ADMIN_PILLS.map((k) => (
          <Link key={k} href={adminHref(placeId, k)} aria-current={k === lit ? "page" : undefined} className={pillClass(k === lit)}>
            {label(k)}
          </Link>
        ))}
      </nav>
      <PillSelect
        dark
        label="Admin page"
        className="min-w-0 flex-1 md:hidden"
        value={lit}
        options={ADMIN_PILLS.map((k) => [k, label(k)])}
        onPick={(k) => router.push(adminHref(placeId, k))}
      />
    </div>
  );
}
