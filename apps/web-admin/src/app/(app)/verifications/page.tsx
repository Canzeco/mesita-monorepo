import { ConfigPageLayout } from "@/components/admin-ui";
import { listVerifications } from "./actions";
import { VerificationsClient } from "./VerificationsClient";
import { PAGE_FAQS } from "@/app/(app)/page-faqs";

// REVISIONS › VERIFICATIONS (MESITA-5699; Genesis M2): everyone who says they
// run a place and could not be verified automatically, from
// admin-verifications-list (MESITA-5674).
export const dynamic = "force-dynamic";

export default async function VerificationsPage() {
  const res = await listVerifications();
  return (
    <ConfigPageLayout faqs={PAGE_FAQS.verifications} title="Verifications" description="People who ask to run a place.">
      <VerificationsClient
        pending={res.ok ? res.pending : []}
        decided={res.ok ? res.decided : []}
        more={res.ok && res.more}
        loadError={res.ok ? null : `Couldn't load the verifications: ${res.error}`}
      />
    </ConfigPageLayout>
  );
}
