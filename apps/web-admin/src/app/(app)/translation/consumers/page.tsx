import { FaqCard, ConfigPageLayout } from "@/components/admin-ui";
import { PAGE_FAQS } from "@/app/(app)/page-faqs";
import { listTexts } from "../actions";
import { TranslationClient } from "../TranslationClient";

export const dynamic = "force-dynamic";
// Translate runs as server actions of this page.
export const maxDuration = 300;

export default async function TranslationConsumersPage() {
  const res = await listTexts("consumers");
  return (
    <ConfigPageLayout title="Consumers" description="What the guest app and the guest web say, in each language.">
      <TranslationClient audience="consumers" initial={res} />
      <FaqCard folded items={PAGE_FAQS.translation} />
    </ConfigPageLayout>
  );
}
