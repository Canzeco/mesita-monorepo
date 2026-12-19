import { ConfigPageLayout } from "@/components/admin-ui";
import { PAGE_FAQS } from "@/app/(app)/page-faqs";
import { listTexts } from "../actions";
import { TranslationClient } from "../TranslationClient";

export const dynamic = "force-dynamic";
// Translate runs as server actions of this page.
export const maxDuration = 300;

export default async function TranslationBusinessPage() {
  const res = await listTexts("business");
  return (
    <ConfigPageLayout save faqs={PAGE_FAQS.translation} title="Business" description="What the Business app says, in each language.">
      <TranslationClient audience="business" initial={res} />
    </ConfigPageLayout>
  );
}
