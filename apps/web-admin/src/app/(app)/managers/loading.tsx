import { PageSkeleton } from "@/components/admin-ui";

// While the managers load: the band and list-shaped bones, so the previous
// page does not stay painted after the rail tap (MESITA-5692).
export default function ManagersLoading() {
  return <PageSkeleton variant="table" />;
}
