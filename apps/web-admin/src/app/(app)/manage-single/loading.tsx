import { PageSkeleton } from "@/components/admin-ui";

// While the page reads its Find settings: the band and table-shaped bones,
// the shape of the Find card's list, so the previous page does not stay
// painted after the rail tap.
export default function SinglePlaceLoading() {
  return <PageSkeleton variant="table" />;
}
