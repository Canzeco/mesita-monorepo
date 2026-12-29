import { notFound } from "next/navigation";
import { COMMERCE_VIEWS, PREPAID_VIEWS } from "@/lib/routes";
import { CommercePage } from "../CommercePage";
import { word } from "@/i18n/word";
import { requireTab } from "@/lib/identity";

export const dynamic = "force-dynamic";

// `manage` and `google` are the menu's Prepaid (MESITA-8091, MESITA-8112);
// `setup` is Business's.
export async function generateMetadata({ params }: { params: Promise<{ view: string }> }) {
  const { view } = await params;
  return { title: word(PREPAID_VIEWS.some((v) => v === view) ? "tabs.label.prepaid" : "common.label.commerce") };
}

/** One of Commerce's sub-pages: setup, manage or google (MESITA-7230, MESITA-7684). */
export default async function Page({ params }: { params: Promise<{ id: string; view: string }> }) {
  const { id, view } = await params;
  // MESITA-7700: with the capability off this address is a 404, like any unknown one.
  await requireTab("payments");
  const known = COMMERCE_VIEWS.find((v) => v === view);
  if (!known) notFound();
  return <CommercePage id={id} view={known} />;
}
