import { notFound } from "next/navigation";
import { ADMIN_VIEWS } from "@/lib/routes";
import { AdminPage } from "../AdminPage";

export const dynamic = "force-dynamic";
export const metadata = { title: "Admin" };

/** One of Admin's sub-pages (MESITA-7260). */
export default async function Page({ params }: { params: Promise<{ id: string; view: string }> }) {
  const { id, view } = await params;
  const known = ADMIN_VIEWS.find((v) => v === view);
  if (!known) notFound();
  return <AdminPage id={id} view={known} />;
}
