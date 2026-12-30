import { ConfigPageLayout } from "@/components/admin-ui";
import { PAGE_FAQS } from "@/app/(app)/page-faqs";
import { listTexts } from "../actions";
import { TranslationClient } from "../TranslationClient";

export const dynamic = "force-dynamic";
// Translate runs as server actions of this page.
export const maxDuration = 300;

export default async function TranslationConsumersPage() {
  const res = await listTexts("consumers");
  return (
    <ConfigPageLayout save faqs={PAGE_FAQS.translation} title="App" description="What Mesita App, the place page and the checkout say, in each language. Mesita Wallet shows these too.">
      <TranslationClient audience="consumers" initial={res} />
    </ConfigPageLayout>
  );
}
