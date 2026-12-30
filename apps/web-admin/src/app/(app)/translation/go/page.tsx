import { ConfigPageLayout } from "@/components/admin-ui";
import { PAGE_FAQS } from "@/app/(app)/page-faqs";
import { listTexts } from "../actions";
import { TranslationClient } from "../TranslationClient";

export const dynamic = "force-dynamic";
// Translate runs as server actions of this page.
export const maxDuration = 300;

export default async function TranslationGoPage() {
  const res = await listTexts("go");
  return (
    <ConfigPageLayout save faqs={PAGE_FAQS.translation} title="Go" description="Every text of Mesita Go, go.mesita.ai, in each language.">
      <TranslationClient audience="go" initial={res} />
    </ConfigPageLayout>
  );
}
