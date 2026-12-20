import { ConfigPageLayout } from "@/components/admin-ui";
import { PAGE_FAQS } from "@/app/(app)/page-faqs";
import { listTexts } from "../actions";
import { TranslationClient } from "../TranslationClient";

export const dynamic = "force-dynamic";
// Translate runs as server actions of this page.
export const maxDuration = 300;

export default async function TranslationGuestPage() {
  const res = await listTexts("guest");
  return (
    <ConfigPageLayout save faqs={PAGE_FAQS.translation} title="Guest" description="What the guest web, mesita.ai, says, in each language.">
      <TranslationClient audience="guest" initial={res} />
    </ConfigPageLayout>
  );
}
