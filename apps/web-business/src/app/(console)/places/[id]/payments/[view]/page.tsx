import { notFound } from "next/navigation";
import { COMMERCE_VIEWS } from "@/lib/routes";
import { CommercePage } from "../CommercePage";
import { word } from "@/i18n/word";

export const dynamic = "force-dynamic";

export const metadata = { get title() { return word("tabs.label.partner"); } };

/** One of Partner's Payments sub-pages: setup, manage, capital or qr
 *  (MESITA-7230, MESITA-8162, MESITA-8190). `google` is a page of its own, ../google. */
export default async function Page({ params }: { params: Promise<{ id: string; view: string }> }) {
  const { id, view } = await params;
  const known = COMMERCE_VIEWS.find((v) => v === view);
  if (!known) notFound();
  return <CommercePage id={id} view={known} />;
}
