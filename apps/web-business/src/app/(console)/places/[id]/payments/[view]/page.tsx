import { notFound } from "next/navigation";
import { COMMERCE_VIEWS } from "@/lib/routes";
import { CommercePage } from "../CommercePage";
import { word } from "@/i18n/word";
import { requireCapability } from "@/lib/identity";

export const dynamic = "force-dynamic";
export const metadata = { get title() { return word("common.label.commerce"); } };

/** One of Commerce's sub-pages: setup, manage, google or terminate (MESITA-7230, MESITA-7684). */
export default async function Page({ params }: { params: Promise<{ id: string; view: string }> }) {
  const { id, view } = await params;
  // MESITA-7700: with the capability off this address is a 404, like any unknown one.
  await requireCapability("payments");
  const known = COMMERCE_VIEWS.find((v) => v === view);
  if (!known) notFound();
  return <CommercePage id={id} view={known} />;
}
