import { ConfigPageLayout } from "@/components/admin-ui";
import { PAGE_FAQS } from "@/app/(app)/page-faqs";
import { listTexts } from "../actions";
import { TranslationClient } from "../TranslationClient";

export const dynamic = "force-dynamic";
// Translate runs as server actions of this page.
export const maxDuration = 300;

export default async function TranslationWalletPage() {
  const res = await listTexts("wallet");
  return (
    <ConfigPageLayout save faqs={PAGE_FAQS.translation} title="Wallet" description="The few sentences Mesita Wallet says its own way, in each language. It shares every other text with Mesita App: change those on App.">
      <TranslationClient audience="wallet" initial={res} />
    </ConfigPageLayout>
  );
}
