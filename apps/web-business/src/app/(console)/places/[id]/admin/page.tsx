import { ArrowRightIcon, SealCheckIcon } from "@phosphor-icons/react/dist/ssr";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { placeTabHref } from "@/lib/routes";
import { getManagePlace } from "@/lib/place-view";
import { listVerifications } from "@/lib/business-api";
import { FOCUS_RING_CLASS } from "@/lib/ui-classes";
import { SectionCard } from "@/components/ui/manage";
import { VerificationQueue } from "@/components/admin/VerificationQueue";
import { LoadFailed } from "@/components/shell/Page";
import { TagBox } from "@/components/place-manage/VoucherBadge";
import { AdminCards } from "./AdminCards";

export const dynamic = "force-dynamic";
export const metadata = { title: "Admin" };

// Mesita staff only (MESITA-3103, MESITA-3104). The data is staff-only at the
// source: business-place-get adds the internal fields only for a
// super-admin, and every door these cards write through is a
// business-* EF that refuses anyone else. An owner who opens this address
// lands on Profile (MESITA-6029): a 404 here would draw the place's
// not-found page, which forgets the owner's own place in the side menu.
// Only a place the server refused 404s.
export default async function AdminPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  // Both at once (MESITA-5466). An owner's verifications call is refused by
  // the Edge Function and wasted; the page is staff-only either way.
  const [manage, queue] = await Promise.all([getManagePlace(id), listVerifications(id)]);
  if (!manage) notFound();
  if (manage.role !== "superadmin") redirect(placeTabHref(id, "profile"));
  const waiting = queue.ok ? queue.data.pending.length : 0;

  return (
    // One masonry, three columns at xl (Pato, MESITA-3159: "keep the three
    // columns"): Verification is a card among the others.
    <AdminCards>
      {/* Verification only (MESITA-3157, Pato: "a box called Verification"):
          the owner, editors and Revoke are Settings' Team. The design pass
          (MESITA-5807): the same SectionCard as the cards around it, a count
          of what waits, and a failed read as an alert. */}
      <SectionCard
        icon={<SealCheckIcon size={20} aria-hidden />}
        title="Verification"
        subtitle="Requests to run this place, and reports from the claim window. Approve or reject each."
        action={
          waiting > 0 ? <TagBox>{waiting} waiting</TagBox> : null
        }
      >
        <div className="mt-4 flex min-w-0 flex-col gap-3">
          <Link
            href={placeTabHref(id, "settings")}
            className={`inline-flex min-h-11 w-fit items-center gap-1 rounded-md text-sm font-semibold underline underline-offset-4 ${FOCUS_RING_CLASS}`}
          >
            Who runs it is in Settings
            <ArrowRightIcon size={14} aria-hidden />
          </Link>
          {queue.ok ? (
            <VerificationQueue pending={queue.data.pending} />
          ) : (
            <LoadFailed inline title="Requests didn’t load." message={queue.error} retryHref={placeTabHref(id, "admin")} />
          )}
        </div>
      </SectionCard>
    </AdminCards>
  );
}
