import { ADMIN_HOME } from "@/lib/routes";
import { AdminPage } from "./AdminPage";

export const dynamic = "force-dynamic";
export const metadata = { title: "Admin" };

/** Admin with no sub-page named: the menu's row and every older link open the first. */
export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  return <AdminPage id={(await params).id} view={ADMIN_HOME} />;
}
