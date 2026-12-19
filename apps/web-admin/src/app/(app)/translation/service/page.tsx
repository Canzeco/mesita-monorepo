import { ConfigPageLayout } from "@/components/admin-ui";
import { PAGE_FAQS } from "@/app/(app)/page-faqs";
import { listTexts } from "../actions";
import { TranslationClient } from "../TranslationClient";

export const dynamic = "force-dynamic";
// Translate runs as server actions of this page.
export const maxDuration = 300;

export default async function TranslationServicePage() {
  const res = await listTexts("service");
  return (
    <ConfigPageLayout save faqs={PAGE_FAQS.translation} title="Service" description="What the waiter page says, in each language.">
      <TranslationClient audience="service" initial={res} />
    </ConfigPageLayout>
  );
}
