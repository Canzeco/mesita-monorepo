import { PageSkeleton } from "@/components/admin-ui";

// While the guest list loads: the band and table-shaped bones, so the previous
// page does not stay painted after the rail tap (MESITA-5689).
export default function ConsumersLoading() {
  return <PageSkeleton variant="table" />;
}
