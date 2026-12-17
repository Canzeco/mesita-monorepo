import { notFound } from "next/navigation";
import { COMMERCE_VIEWS } from "@/lib/routes";
import { CommercePage } from "../CommercePage";

export const dynamic = "force-dynamic";
export const metadata = { title: "Commerce" };

/** One of Commerce's sub-pages: setup, manage or terminate (MESITA-7230). */
export default async function Page({ params }: { params: Promise<{ id: string; view: string }> }) {
  const { id, view } = await params;
  const known = COMMERCE_VIEWS.find((v) => v === view);
  if (!known) notFound();
  return <CommercePage id={id} view={known} />;
}
