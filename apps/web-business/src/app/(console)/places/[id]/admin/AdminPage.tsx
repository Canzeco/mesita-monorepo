import { SealCheckIcon } from "@phosphor-icons/react/dist/ssr";
import { notFound, redirect } from "next/navigation";
import { adminHref, type AdminView, placeTabHref } from "@/lib/routes";
import { getManagePlace } from "@/lib/place-view";
import { flagOn, requireTab } from "@/lib/identity";
import { listVerifications } from "@/lib/api/verifications";
import { SectionCard } from "@/components/ui/manage";
import { HeaderActions } from "@/components/shell/HeaderActions";
import { ADMIN_WAITING_SLOT_ID } from "@/components/shell/place-sub-pages";
import { TeamCard } from "@/components/team/TeamCard";
import { VerificationQueue } from "@/components/admin/VerificationQueue";
import { LoadFailed } from "@/components/shell/Page";
import { TagBox } from "@/components/place-manage/VoucherBadge";
import { AdminCards } from "./AdminCards";

// Mesita staff only (MESITA-3103, MESITA-3104). The data is staff-only at the
// source: business-place-get adds the internal fields only for a
// super-admin, and every door these cards write through is a
// business-* EF that refuses anyone else. An owner who opens this address
// lands on Profile (MESITA-6029): a 404 here would draw the place's
// not-found page, which forgets the owner's own place in the side menu.
// Only a place the server refused 404s.
// FIVE SUB-PAGES (MESITA-7260), each with its address, drawn here by `view`;
// which cards each holds is AdminSection's.
export async function AdminPage({ id, view }: { id: string; view: AdminView }) {
  await requireTab("admin");
  // Both at once (MESITA-5466). An owner's verifications call is refused by
  // the Edge Function and wasted; the page is staff-only either way.
  const [manage, queue, bidsLive] = await Promise.all([getManagePlace(id), listVerifications(id), flagOn("bids")]);
  if (!manage) notFound();
  if (manage.role !== "superadmin") redirect(placeTabHref(id, "profile"));
  const waiting = queue.ok ? queue.data.pending.length : 0;

  return (
    <div className="flex flex-col gap-4 sm:gap-6">
      {/* Team, in the header's bar, wears the count of requests that wait. */}
      {waiting > 0 ? <HeaderActions slotId={ADMIN_WAITING_SLOT_ID}>({waiting})</HeaderActions> : null}
      {view !== "team" ? (
        <AdminCards view={view} bidsLive={bidsLive} />
      ) : (
        <div className="flex flex-col gap-4 pb-8 lg:gap-5 lg:pb-8">
          {/* Verification only (MESITA-3157, Pato: "a box called Verification"):
              the owner, editors and the owner's Revoke are the Team card below (MESITA-6301). The design pass
              (MESITA-5807): the same SectionCard as the cards around it, a count
              of what waits, and a failed read as an alert. */}
          <SectionCard
            icon={<SealCheckIcon size={20} aria-hidden />}
            title="Verification"
            subtitle="Requests to run this place, and reports from the claim window. Approve or reject each."
            action={waiting > 0 ? <TagBox>{waiting} waiting</TagBox> : null}
          >
            <div className="mt-4 flex min-w-0 flex-col gap-3">
              {queue.ok ? (
                <VerificationQueue pending={queue.data.pending} />
              ) : (
                <LoadFailed inline title="Requests didn’t load." message={queue.error} retryHref={adminHref(id, "team")} />
              )}
            </div>
          </SectionCard>
          {/* Who runs the place, with the staff-only Revoke on the owner
              (MESITA-6301, Pato: Revoke leaves General for Admin). */}
          <TeamCard placeId={id} revokeOwner />
        </div>
      )}
    </div>
  );
}
