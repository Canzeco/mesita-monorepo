import { notFound, redirect } from "next/navigation";
import { ADMIN_HOME, ADMIN_VIEWS, adminHref } from "@/lib/routes";
import { AdminPage } from "../AdminPage";

export const dynamic = "force-dynamic";
export const metadata = { title: "Admin" };

/** One of Admin's sub-pages (MESITA-7260). */
export default async function Page({ params }: { params: Promise<{ id: string; view: string }> }) {
  const { id, view } = await params;
  // Data is gone (MESITA-7689): its cards are on States and Ranking.
  if (view === "data") redirect(adminHref(id, ADMIN_HOME));
  const known = ADMIN_VIEWS.find((v) => v === view);
  if (!known) notFound();
  return <AdminPage id={id} view={known} />;
}
