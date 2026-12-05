import { PageSkeleton } from "@/components/admin-ui";

// While the tickets load: the band and table-shaped bones, so the previous
// page does not stay painted after the rail tap (MESITA-5684).
export default function ManageReservationsLoading() {
  return <PageSkeleton variant="table" />;
}
